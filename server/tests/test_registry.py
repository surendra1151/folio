import json
import pathlib
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main, mcp, store
from app.registry import service


def page():
    return {
        "kind": "page", "name": "Orders", "description": "Manage orders",
        "contract": {"regions": [{"name": "Header", "component": "Toolbar"}]},
        "components": [{"name": "Toolbar", "contract": {"code": "first"}}],
    }


NEW = {"name": "Shop", "library": "shadcn", "styling": "tailwind"}


class RegistryTests(unittest.TestCase):
    def setUp(self):
        local = patch("app.identity.needs_verification", return_value=False)
        local.start()
        self.addCleanup(local.stop)
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store, "DB_PATH", pathlib.Path(tmp) / "test.db"))
        store.init()
        self.client = TestClient(main.app)
        self.owner = self.client.post("/auth/register", json={
            "fullName": "Registry", "username": "registry", "email": "registry@folio.test", "password": "example-password",
        }).json()["id"]

    def test_plan_limit_across_write_paths_and_replay(self):
        plan = self.client.get("/auth/me").json()["plan"]
        self.assertEqual(plan["name"], "Personal")
        for n in range(plan["systemLimit"] - 1):
            store.create_system(self.owner, f"Kit {n}", "none", "css")
        save = dict(page(), newSystem=NEW, requestId="last")
        first = self.client.post("/registry/artifacts", json=save)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(self.client.post("/registry/artifacts",json=save).json(), first.json())
        more = dict(NEW, name="Extra")
        for path, body in (("/systems",more), ("/registry/artifacts",dict(page(),newSystem=more)),
                           ("/sources/import",dict(name="Extra",components=[],candidate=dict(
                               name="Kit", root=".", tokens=[], evidence=["Package"])))):
            response = self.client.post(path,json=body)
            self.assertEqual(response.status_code,403,response.text)
            self.assertEqual(response.json()["code"], "plan_limit")
        self.assertTrue(mcp.call_tool("save_system",more,self.owner)["isError"])
        self.assertFalse(mcp.call_tool("save_system",NEW,self.owner).get("isError"))
        self.assertEqual(self.client.get("/auth/me").json()["plan"]["systemsUsed"],plan["systemLimit"])
        sid = first.json()["record"]["systemId"]
        self.client.delete("/systems/"+sid).raise_for_status()
        self.client.post("/systems",json=more).raise_for_status()

    def test_concurrent_final_slot(self):
        from app import plans
        with patch.dict(plans.PLANS, Personal=plans.Limits(1, 25)):
            barrier = threading.Barrier(2)
            def create(name):
                barrier.wait(timeout=5)
                try:
                    store.create_system(self.owner, name, "none", "css")
                    return True
                except plans.LimitReached:
                    return False
            with ThreadPoolExecutor(max_workers=2) as pool:
                self.assertEqual(sum(pool.map(create, ["Blue", "Green"])), 1)
            self.assertEqual(len(store.list_systems(self.owner)),1)

    def test_rest_mcp_parity_and_reuse(self):
        sid = self.client.post("/systems", json=NEW).json()["id"]
        command = dict(page(), systemId=sid, requestId="one")
        first = self.client.post("/registry/artifacts", json=command).json()
        replay = mcp.call_tool("save_record", command, self.owner)
        self.assertEqual(json.loads(replay["content"][0]["text"]), first)
        changed = dict(command, requestId="two", components=[{"name": "Toolbar", "contract": {"code": "replace"}}])
        other = mcp.call_tool("save_record", changed, self.owner)
        self.assertEqual(json.loads(other["content"][0]["text"])["components"], first["components"])
        self.assertEqual(len(store.list_records(sid, self.owner)), 2)

    def test_missing_and_invalid_children_are_atomic(self):
        sid = self.client.post("/systems", json=NEW).json()["id"]
        for children in ([], [{}], [{"name": "Toolbar"}, {"name": "toolbar"}]):
            body = dict(page(), components=children, systemId=sid)
            response = self.client.post("/registry/artifacts", json=body)
            self.assertEqual(response.status_code, 400)
            result = mcp.call_tool("save_record", body, self.owner)
            self.assertTrue(result["isError"])
            self.assertEqual(json.loads(result["content"][0]["text"])["error"], response.json()["detail"])
        self.assertEqual(store.list_records(sid, self.owner), [])

    def test_new_system_rolls_back_with_child_after_failed_parent(self):
        body = dict(page(), newSystem=NEW, requestId="save")
        with patch.object(store, "new_id", side_effect=["shop", "same", "same"]):
            with self.assertRaises(sqlite3.IntegrityError):
                self.client.post("/registry/artifacts", json=body)
        self.assertEqual(store.list_systems(self.owner), [])
        self.assertEqual(self.client.post("/registry/artifacts", json=body).status_code, 200)

    def test_concurrent_new_system_retries_and_key_conflict(self):
        body = dict(page(), newSystem=NEW, requestId="same")
        command = service.parse_save(body)
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda _: service.save(self.owner, command), range(4)))
        self.assertTrue(all(item == results[0] for item in results))
        self.assertEqual(len(store.list_systems(self.owner)), 1)
        self.assertEqual(len(store.list_all_records(self.owner)), 2)
        response = self.client.post("/registry/artifacts", json=dict(body, name="Another"))
        self.assertEqual(response.status_code, 409)

    def test_account_system_and_revision_scope(self):
        saved = self.client.post("/registry/artifacts", json=dict(page(), newSystem=NEW)).json()["record"]
        sid = saved["systemId"]
        other = store.create_user("other@folio.test", "password123")["id"]
        self.assertTrue(mcp.call_tool("save_record", dict(page(), systemId=sid), other)["isError"])
        second = self.client.post("/systems", json=NEW).json()["id"]
        response = self.client.post("/registry/artifacts", json=dict(page(), systemId=second, recordId=saved["id"]))
        self.assertEqual(response.status_code, 404)
        self.assertEqual(store.list_records(second, self.owner), [])
        edit = {"expectedUpdatedAt": saved["updatedAt"], "name": "Updated"}
        url = "/records/" + saved["id"]
        self.assertEqual(self.client.patch(url, json=edit).status_code, 200)
        self.assertEqual(self.client.patch(url, json=edit).status_code, 409)

    def test_slow_generation_yields_to_catalog_read(self):
        started, release = threading.Event(), threading.Event()

        def slow(*args, **kwargs):
            started.set()
            return {"released": release.wait(timeout=4)}

        with self.client, patch("app.orchestrator.run", side_effect=slow), ThreadPoolExecutor() as pool:
            request = pool.submit(self.client.post, "/design", json={"brief": "Design a toolbar"})
            try:
                self.assertTrue(started.wait(timeout=2))
                self.assertEqual(self.client.get("/systems").status_code, 200)
            finally:
                release.set()
            self.assertTrue(request.result().json()["released"])

    def test_reuse_preflight_identity_and_rename(self):
        from app.registry.queries import page_components
        sid = self.client.post("/systems",json=NEW).json()["id"]
        body = dict(systemId=sid, brief="Use the existing FinancialSummaryCard from my library", kind="page")
        with patch("app.ai.generate") as generator:
            self.assertEqual(self.client.post("/design",json=body).status_code,400)
            generator.assert_not_called()
        component = dict(systemId=sid,kind="component",name="FinancialSummaryCard",
                         description="Revenue",contract={"code":"Original"},createOnly=True)
        saved = self.client.post("/registry/artifacts", json=component).json()["record"]
        self.assertEqual(self.client.post("/registry/artifacts", json=dict(component,name="financial-summary-card")).status_code,409)
        check = self.client.post("/design/reuse",json=body).json()
        self.assertEqual(check["required"][0]["id"], saved["id"])
        self.assertEqual(self.client.post("/design/reuse",json=dict(body,brief="A financial summary card")).json()["matches"][0]["id"], saved["id"])
        region = dict(name="Revenue",component="FinancialSummaryCard")
        result = dict(page(),contract={"regions":[region]},components=[dict(name="FinancialSummaryCard",contract={"code":"copy"})])
        with patch("app.orchestrator.run",return_value=result):
            generated = self.client.post("/design",json=body).json()
        self.assertEqual(generated["components"],[])
        self.assertEqual(generated["contract"]["regions"][0]["componentId"],saved["id"])
        generated["systemId"] = sid
        record = self.client.post("/registry/artifacts",json=generated).json()["record"]
        with store.connect() as db:
            db.execute("UPDATE records SET name='RevenueCard' WHERE id=?", (saved["id"],))
        linked = page_components(self.owner, record)
        self.assertEqual(linked[0]["name"], "RevenueCard")
        self.assertEqual(linked[0]["contract"]["code"],"Original")
        other = self.client.post("/systems",json=dict(NEW,name="Other")).json()["id"]
        self.assertEqual(self.client.post("/registry/artifacts",json=dict(generated,systemId=other)).status_code,409)

    def test_reuse_report_and_missing_rollback(self):
        sid = self.client.post("/systems",json=NEW).json()["id"]
        regions = [dict(name=n,component=n) for n in ("Toolbar","Chart")]
        report = self.client.post("/design/reuse",json=dict(systemId=sid,regions=regions,children=["Toolbar"])).json()
        self.assertEqual([e["state"] for e in report["entries"]],["new","missing"])
        self.assertEqual(self.client.post("/registry/artifacts",json=dict(page(),systemId=sid,contract=dict(regions=regions))).status_code,400)
        self.assertEqual(store.list_records(sid,self.owner),[])

    def test_studio_requires_import_and_jsx_for_library_reuse(self):
        sid = self.client.post("/systems",json=NEW).json()["id"]
        self.client.post("/registry/artifacts",json=dict(systemId=sid,kind="component",name="Toolbar",description="Shared")).raise_for_status()
        body = dict(page(),systemId=sid,createOnly=True)
        for code in ["<div/>","function Toolbar() {}\n<Toolbar/>","import {Toolbar} from './toolbar'"]:
            body["contract"]["code"] = code
            self.assertEqual(self.client.post("/registry/artifacts",json=body).status_code,409)
        body["contract"]["code"] = "import { Toolbar } from './toolbar'; export function Orders(){return <Toolbar/>}"
        self.client.post("/registry/artifacts",json=body).raise_for_status()
