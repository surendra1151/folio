import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from app import administration, main, plans, plan_admin, store


class AdministrationTests(unittest.TestCase):
    def setUp(self):
        from verified_session import verified_session
        self.enterContext(patch("app.mfa.start", verified_session))
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store,"DB_PATH",Path(root)/"test.db"))
        self.enterContext(patch("app.identity.needs_verification",return_value=False))
        self.enterContext(patch.dict("os.environ", FOLIO_MASTER_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="))
        store.init()
        self.owner = self.account("owner")
        self.personal = self.owner.get("/auth/me").json()["id"]
        self.wid = self.owner.post("/team/organization",json=dict(name="First")).json()["id"]
        self.owner.headers["x-folio-workspace"] = self.wid

    def account(self, name):
        client = TestClient(main.app)
        client.post("/auth/register",json=dict(email=name+"@example.org",username=name,
                    fullName=name,password="test-only password")).raise_for_status()
        return client

    def invite(self, name, role):
        client = self.account(name)
        code = self.owner.post("/team/invite",json=dict(email=name+"@example.org",role=role)).json()
        client.post("/team/accept",json=code).raise_for_status()
        client.headers["x-folio-workspace"] = self.wid
        return client

    def cli(self, *args):
        with patch("sys.argv",["plan_admin",*args]):
            return plan_admin.main()

    def request(self):
        review = self.owner.get("/team/plan").json()
        result = self.owner.post("/team/request-plan",json=review)
        result.raise_for_status()
        return result.json()["id"]

    def test_lifecycle_and_downgrade_preserve_usage(self):
        sibling = self.owner.post("/team/workspace",json=dict(name="Sibling")).json()["id"]
        rid = self.request()
        self.assertEqual(self.cli("list")[0]["id"],rid)
        self.assertFalse(self.cli("review",rid)["stale"])
        self.assertEqual(self.owner.get("/auth/me").json()["plan"]["name"],"Team")
        self.cli("approve",rid)
        store.init()
        def plan(wid):
            return self.owner.get("/auth/me",headers={"x-folio-workspace":wid}).json()["plan"]
        self.assertEqual(plan(sibling)["name"],"Enterprise")
        self.assertEqual(plan(self.personal)["name"],"Personal")
        self.owner.post("/team/policy",json=dict(imports=True,mcp=False,externalAI=True,aiBudget=5000)).raise_for_status()
        self.invite("editor","editor")
        for _ in range(2):
            plans.reserve_ai(self.wid)
        store.create_system(self.wid,"Primary","none","css")
        with patch.dict(plans.PLANS,Team=plans.Limits(1,500,2,2)):
            preview = self.owner.get("/team/plan").json()
            self.assertEqual(preview["target"],"Team")
            affected = next(w for w in preview["workspaces"] if w["id"]==self.wid)
            self.assertEqual(len(affected["warnings"]),4)
            down = self.request()
            self.cli("approve",down)
            current = plan(self.wid)
            self.assertEqual((current["aiUsed"],current["seatsUsed"],current["systemsUsed"]),(2,2,1))
            self.assertEqual(current["aiBudget"],2)
            self.assertFalse(current["features"]["mcp"])
            self.assertEqual(plan(sibling)["name"],"Team")
            with self.assertRaises(plans.LimitReached):
                plans.reserve_ai(self.wid)
            with self.assertRaises(plans.LimitReached):
                store.create_system(self.wid,"New","none","css")
            self.assertEqual(self.owner.post("/team/invite",json=dict(email="other@example.org",role="viewer")).status_code,403)
            self.assertEqual(self.owner.get("/systems").json()[0]["name"],"Primary")
            self.cli("approve",self.request())
            self.assertEqual(plan(self.wid)["aiBudget"],5000)
            self.assertEqual(plan(self.wid)["aiUsed"],2)

    def test_only_operator_can_grant_and_requests_are_scoped(self):
        admin = self.invite("admin","admin")
        viewer = self.invite("viewer","viewer")
        for client in (admin,viewer):
            self.assertEqual(client.get("/team/plan").status_code,403)
            self.assertEqual(client.post("/team/request-plan",json={}).status_code,403)
        self.assertEqual(viewer.get("/team/audit").status_code,403)
        self.assertEqual(admin.get("/team/audit").status_code,200)
        self.assertEqual(self.owner.get("/team/plan",headers={"x-folio-workspace":self.personal}).status_code,403)
        self.assertEqual(self.owner.post("/team/request-plan",json={"target":"Enterprise"}).status_code,409)
        rid = self.request()
        self.assertEqual(self.owner.post("/team/approve",json=dict(requestId=rid)).status_code,403)
        other = self.owner.post("/team/organization",json=dict(name="Other")).json()["id"]
        headers = {"x-folio-workspace":other}
        self.assertNotIn(rid,self.owner.get("/team/audit",headers=headers).text)
        self.assertEqual(self.owner.post("/team/cancel-plan",headers=headers,json=dict(requestId=rid)).status_code,409)
        self.owner.post("/team/cancel-plan",json=dict(requestId=rid)).raise_for_status()
        with self.assertRaises(HTTPException):
            self.cli("approve",rid)
        self.cli("reject",self.request())
        self.assertEqual(self.cli("list"),[])
        self.assertEqual(self.owner.get("/auth/me").json()["plan"]["name"],"Team")

    def test_downgrade_above_limits_preserves_data_and_reserved_invitations(self):
        self.cli("approve",self.request())
        editor = self.invite("editor","editor")
        viewer = self.invite("viewer","viewer")
        guest = self.account("guest")
        invite = self.owner.post("/team/invite",json=dict(email="guest@example.org",role="viewer")).json()
        for name in ("One","Two"):
            store.create_system(self.wid,name,"none","css")
        for _ in range(3):
            plans.reserve_ai(self.wid)
        with patch.dict(plans.PLANS,Team=plans.Limits(1,500,2,2)):
            self.cli("approve",self.request())
            plan = self.owner.get("/auth/me").json()["plan"]
            self.assertEqual((plan["seatsUsed"],plan["seatsReserved"],plan["aiUsed"]),(3,1,3))
            self.assertEqual(len(viewer.get("/systems").json()),2)
            self.assertEqual(guest.post("/team/accept",json=invite).status_code,403)
            for member in (viewer, editor):
                uid = member.get("/auth/me").json()["id"]
                self.owner.post("/team/remove",json=dict(uid=uid)).raise_for_status()
            guest.post("/team/accept",json=invite).raise_for_status()
            self.assertEqual(self.owner.get("/auth/me").json()["plan"]["seatsUsed"],2)

    def test_split_ownership_blocks_plan_changes(self):
        member = self.invite("guest","admin")
        rid = self.request()
        sibling = self.owner.post("/team/workspace",json=dict(name="Private")).json()["id"]
        with store.connect() as db:
            db.execute("UPDATE workspace_members SET uid=? WHERE workspace=?",
                       (member.get("/auth/me").json()["id"],sibling))
        self.assertFalse(self.owner.get("/auth/me").json()["canManagePlan"])
        self.assertEqual(self.owner.get("/team/plan").status_code,403)
        with self.assertRaises(HTTPException):
            self.cli("approve",rid)
        self.cli("reject",rid)

    def test_stale_review_and_simultaneous_requests(self):
        review = self.owner.get("/team/plan").json()
        barrier = Barrier(2)
        def submit(_):
            barrier.wait(timeout=3)
            return self.owner.post("/team/request-plan",json=review).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(submit,range(2))),[200,409])
        rid = self.cli("list")[0]["id"]
        self.owner.post("/team/workspace",json=dict(name="New")).raise_for_status()
        self.assertTrue(self.cli("review",rid)["stale"])
        with self.assertRaises(HTTPException):
            self.cli("approve",rid)
        self.assertEqual(self.owner.get("/auth/me").json()["plan"]["name"],"Team")
        self.cli("reject",rid)

    def test_audit_is_atomic_paginated_and_omits_credentials(self):
        token = self.owner.post("/auth/token").json()["token"]
        code = self.owner.post("/team/invite",json=dict(email="guest@example.org",role="viewer")).json()["code"]
        for cap in range(21):
            self.owner.post("/team/policy",json=dict(imports=True,mcp=True,externalAI=True,aiBudget=cap)).raise_for_status()
        first = self.owner.get("/team/audit").json()
        self.assertTrue(first["more"])
        self.assertEqual(len(first["events"]),20)
        last = first["events"][-1]["id"]
        older = self.owner.get("/team/audit",params=dict(before=last)).json()
        self.assertTrue(all(row["id"] < last for row in older["events"]))
        history = str(first)+str(older)
        self.assertIn("MCP connection approved",history)
        self.assertIn("Invitation created",history)
        for private in (token,code,"guest@example.org"):
            self.assertNotIn(private,history)
        for sql in ("DELETE FROM workspace_audit","UPDATE workspace_audit SET detail='new'"):
            with self.assertRaises(sqlite3.IntegrityError), store.connect() as db:
                db.execute(sql)
        rid = self.request()
        with patch.object(administration,"audit",side_effect=RuntimeError("write failed")):
            with self.assertRaises(RuntimeError):
                self.cli("approve",rid)
        self.assertEqual(self.cli("list")[0]["id"],rid)
        self.assertEqual(self.owner.get("/auth/me").json()["plan"]["name"],"Team")
