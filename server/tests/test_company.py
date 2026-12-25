import base64
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from urllib.parse import urlsplit

from fastapi.testclient import TestClient
from app import administration, main, plans, store, vault


class CompanyTests(unittest.TestCase):
    def setUp(self):
        from verified_session import verified_session
        self.enterContext(patch("app.mfa.start", verified_session))
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store,"DB_PATH",Path(root)/"test.db"))
        self.enterContext(patch("app.identity.needs_verification",return_value=False))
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

    def save(self, action, **data):
        response = self.owner.post("/company/"+action, json=data)
        response.raise_for_status()
        return response.json()

    def test_reference_check_scope(self):
        system = store.create_system(self.wid, "Library", "shadcn", "Tailwind")
        path = "/systems/" + system["id"] + "/reference-check"
        self.assertEqual(self.owner.get(path).json(), {"checkedReferences": 0, "issues": []})
        self.assertEqual(self.invite("viewer", "viewer").get(path).status_code, 403)
        self.assertEqual(self.invite("admin", "admin").get(path).status_code, 200)
        sibling = self.owner.post("/team/workspace", json=dict(name="Sibling")).json()["id"]
        self.assertEqual(self.owner.get(path, headers={"x-folio-workspace": sibling}).status_code, 404)
        self.assertEqual(self.owner.get(path, headers={"x-folio-workspace": self.personal}).status_code, 403)

    def test_reference_check_regions(self):
        from app.registry.governance import check_references
        records = [
            dict(kind="component", id="a", name="Card"),
            dict(kind="page", id="p", contract=dict(regions=[
                dict(componentId="a", component="Card"),
                dict(componentId="a", component="Card"),
                dict(componentId="foreign", component="Card"),
                dict(component="Card"),
                dict(componentId="a", component="OldCard"),
            ])),
            dict(kind="page", id="legacy", contract=None),
        ]
        result = check_references(records)
        self.assertEqual(result["checkedReferences"], 5)
        self.assertEqual(result["issues"], [
            dict(pageId="p", regionIndex=2, reason="missing_component"),
            dict(pageId="p", regionIndex=3, reason="unlinked"),
            dict(pageId="p", regionIndex=4, reason="name_mismatch"),
            dict(pageId="legacy", reason="missing_regions"),
        ])

    def test_github_source_lifecycle(self):
        import hashlib
        import hmac
        import io
        import json
        import zipfile
        from urllib.parse import parse_qs
        from app import github_app as gh
        self.enterContext(patch.dict(os.environ, GITHUB_CLIENT_ID="demo", GITHUB_CLIENT_SECRET="test-only",
                                     GITHUB_WEBHOOK_SECRET="test-only"))
        self.enterContext(patch.object(gh, "configured", return_value=True))
        self.enterContext(patch.object(gh, "app_token", return_value="fake-app"))
        exchange = self.enterContext(patch.object(gh.requests, "post"))
        exchange.return_value.json.return_value = {"access_token":"fake-user"}
        editor = self.invite("contributor", "editor")
        other = self.owner.post("/team/workspace", json={"name":"Other"}).json()["id"]
        headers = {"x-folio-workspace":other}
        body = {"repo":"team/app","branch":"main"}
        self.assertEqual(editor.post("/github/connect", json=body).status_code, 403)
        def begin():
            url = self.owner.post("/github/connect", json=body).json()["url"]
            params = parse_qs(urlsplit(url).query)
            self.assertIn("code_challenge", params)
            return "/github/callback?code=test&state=" + params["state"][0]
        api = self.enterContext(patch.object(gh, "api"))
        info = {"full_name":"team/app", "permissions":{"admin":False}, "id":42}
        api.return_value = info
        self.assertEqual(self.owner.get(begin(), follow_redirects=False).headers["location"], "/sources?github=failed")
        info["permissions"]["admin"] = True
        api.side_effect = [info, {"id":7}]
        url = begin()
        self.assertEqual(editor.get(url, follow_redirects=False).headers["location"], "/sources?github=failed")
        self.assertEqual(self.owner.get(url, follow_redirects=False).headers["location"], "/sources?github=connected")
        self.assertEqual(self.owner.get(url, follow_redirects=False).headers["location"], "/sources?github=failed")
        self.assertFalse(self.owner.get("/github",headers=headers).json()["sources"])
        sid = self.owner.get("/github").json()["sources"][0]["id"]
        path = "/github/" + sid
        self.assertEqual(self.owner.post(path + "/sync",headers=headers).status_code,404)
        self.assertEqual(editor.post(path + "/sync").status_code,403)
        self.assertEqual(editor.delete(path).status_code,403)
        self.assertEqual(self.owner.get(path+"/inventory").status_code,409)
        run = dict(id=21, repository={"id":42}, event="push",head_sha="a"*40,
                   head_branch="main",path=".github/workflows/folio.yml",conclusion="success")
        def remote(endpoint, token, payload=None, params=None):
            if endpoint == "/app/installations/7/access_tokens":
                self.assertEqual(payload, {"repository_ids":[42],"permissions":{"actions":"read"}})
                return {"token":"fake-installation"}
            if endpoint.endswith("folio.yml/runs"):
                self.assertEqual(params["branch"], "main")
                return {"workflow_runs":[run]}
            self.assertTrue(endpoint.endswith("/21/artifacts"))
            return {"artifacts":[{"id":9,"name":"folio-reports","expired":False}]}
        api.side_effect = remote
        archive = io.BytesIO()
        with zipfile.ZipFile(archive,"w") as z:
            z.writestr("inventory.json",json.dumps(dict(schemaVersion=1,sourceFiles=1,components=[],systems=[],warnings=[],unresolved=[])))
            z.writestr("report.json", json.dumps(dict(repository="team/app",revision="a"*40,files=1,warnings=0,
                comparison=False, rules=[{"from":"old","legacy":"Card","to":"new","replacement":"Panel"}], findings=[])))
        self.enterContext(patch.object(gh, "download", return_value=archive))
        with self.assertRaises(ValueError):
            gh.read_artifact(archive, "different/repo")
        raw = json.dumps(dict(action="completed",workflow_run=run,installation={"id":7},repository={"id":42})).encode()
        signature = "sha256=" + hmac.new(b"test-only",raw,hashlib.sha256).hexdigest()
        webhook = {"x-github-event":"workflow_run","x-hub-signature-256":signature}
        self.assertEqual(self.owner.post("/github/webhook",content=raw+b" ",headers=webhook).status_code,403)
        self.assertEqual(self.owner.post("/github/webhook",content=raw,headers=webhook).status_code,202)
        self.assertEqual(gh.deliveries(raw,signature,"workflow_run"),[])
        self.assertEqual(self.owner.post(path+"/sync").json(), {"imported":0})
        self.assertEqual(len(self.owner.get("/automation").json()["runs"]),1)
        self.assertEqual(self.owner.get("/automation").json()["runs"][0]["githubRun"],21)
        self.assertEqual(editor.get(path+"/inventory").status_code,200)
        self.assertEqual(self.owner.get(path+"/inventory",headers=headers).status_code,404)
        api.side_effect = gh.requests.RequestException("provider unavailable")
        self.assertEqual(self.owner.post(path+"/sync").status_code,502)
        self.owner.delete(path).raise_for_status()
        self.assertEqual(self.owner.get(path+"/inventory").status_code,404)

    def test_migration_report_scope_and_validation(self):
        viewer = self.invite("reportviewer", "viewer")
        editor = self.invite("reporteditor", "editor")
        rule = {"from": "@legacy/ui", "legacy": "Button", "to": "@current/ui", "replacement": "Action"}
        issue = dict(file="src/App.tsx", line=2, rule=0, patched=True, added=True)
        data = dict(repository="team/app", revision="local", comparison=True, warnings=0,
                    files=3, rules=[rule], findings=[issue])
        path = "/automation"
        self.assertEqual(viewer.post(path, json=data).status_code, 403)
        self.assertEqual(editor.post(path, json=dict(data, findings=[dict(issue, rule=1)])).status_code, 400)
        self.assertEqual(editor.post(path, json=dict(data, code="extra")).status_code, 400)
        result = editor.post(path, json=data)
        result.raise_for_status()
        run = result.json()["runs"][0]
        self.assertEqual((run["total"], run["added"], run["patched"]), (1, 1, 1))
        detail = path + "/" + str(run["id"])
        self.assertEqual(viewer.get(detail).json(), [issue])
        self.assertFalse(viewer.get(path).json()["canImport"])
        sibling = self.owner.post("/team/workspace", json={"name":"Other"}).json()["id"]
        headers = {"x-folio-workspace":sibling}
        self.assertEqual(self.owner.get(path, headers=headers).json()["runs"], [])
        self.assertEqual(self.owner.get(detail, headers=headers).status_code, 404)

    def test_release_lifecycle(self):
        admin = self.invite("reviewer", "admin")
        viewer = self.invite("reader", "viewer")
        editor = self.invite("maker", "editor")
        target = self.owner.post("/team/workspace", json={"name": "Target"}).json()["id"]
        headers = {"x-folio-workspace": target}
        system = store.create_system(self.wid, "Ocean", "shadcn", "css")["id"]
        card = store.save_record(self.wid, system, "component", "Card", "First")
        store.save_record(self.wid, system, "page", "Dashboard", "Page", {
            "regions": [{"name": "Main", "component": "Card", "componentId": card["id"]}]})
        def act(client, action, key, **data):
            return client.post("/governance", json=dict(action=action, id=key, **data))
        self.assertEqual(act(viewer, "submit", system).status_code, 403)
        first = act(self.owner, "submit", system).json()["releases"][0]
        rid = first["id"]
        path = "/governance/" + rid
        self.assertEqual(first["state"], "pending")
        self.assertEqual(act(self.owner, "approve", rid).status_code, 403)
        self.assertEqual(act(editor, "approve", rid).status_code, 403)
        self.assertEqual(act(admin, "publish", rid, targets=[target]).status_code, 409)
        act(admin, "approve", rid).raise_for_status()
        store.save_record(self.wid, system, "component", "Card", "Changed", record_id=card["id"])
        second = act(editor, "submit", system).json()["releases"][0]
        self.assertEqual(second["version"], 2)
        act(admin, "reject", second["id"], note="Review spacing").raise_for_status()
        self.assertEqual(act(admin, "approve", second["id"]).status_code, 409)
        other = self.account("outside").post("/team/organization", json={"name":"Other"}).json()["id"]
        self.assertEqual(act(admin, "publish", rid, targets=[target, other]).status_code, 400)
        self.assertEqual(self.owner.get(path, headers=headers).status_code, 404)
        act(self.owner, "publish", rid, targets=[target]).raise_for_status()
        received = self.owner.get("/governance", headers=headers).json()
        self.assertEqual([r["id"] for r in received["shared"]], [rid])
        self.assertEqual(received["releases"], [])
        self.assertEqual(self.owner.get("/systems/"+system, headers=headers).status_code, 404)
        data = self.owner.get(path, headers=headers).json()
        self.assertNotIn(card["id"], str(data))
        records = {r["name"]:r for r in data["records"]}
        self.assertEqual(records["Card"]["description"], "First")
        self.assertEqual(records["Dashboard"]["contract"]["regions"][0]["componentId"], records["Card"]["id"])
        act(admin, "revoke", rid).raise_for_status()
        self.assertEqual(self.owner.get(path, headers=headers).status_code, 404)
        self.assertEqual(self.owner.get("/governance", headers=headers).json()["shared"], [])

    def test_blocked_release(self):
        system = store.create_system(self.wid, "Pale", "shadcn", "css", {"ink":"#ffffff"})
        store.save_record(self.wid, system["id"], "page", "Page", "Incomplete")
        release = self.owner.post("/governance", json={"action":"submit", "id":system["id"]}).json()["releases"][0]
        self.assertEqual(release["state"], "blocked")
        self.assertIn("contrast", str(release["findings"]))
        self.assertIn("missing regions", str(release["findings"]))
        admin = self.invite("reviewer", "admin")
        self.assertEqual(admin.post("/governance", json={"action":"approve","id":release["id"]}).status_code, 409)

    def test_brand_and_scope(self):
        admin = self.invite("admin", "admin")
        self.assertEqual(admin.get("/company").status_code, 403)
        self.assertEqual(admin.post("/company/budget", json={"budget":0}).status_code, 403)
        self.assertEqual(self.owner.get("/company",headers={"x-folio-workspace":self.personal}).status_code,403)
        logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
        saved = self.save("brand", name="Studio", accent="#ABCDEF", logo=logo)
        self.assertEqual(saved["members"], 2)
        active = admin.get("/auth/me").json()["active"]
        self.assertEqual((active["organization"],active["accent"],active["logo"]),("Studio","#ABCDEF",logo))
        self.assertEqual(self.owner.post("/company/brand", json=dict(name="Bad",accent="#123456",logo="bad")).status_code,400)
        self.assertEqual(self.owner.get("/company").json()["name"],"Studio")

    def test_domain_and_admission(self):
        member = self.account("newmember")
        code = self.owner.post("/team/invite",json=dict(email="newmember@example.org",role="editor")).json()
        domain = dict(domain="Example.org")
        policy = dict(domainsOnly=True,googleOnly=True)
        self.assertEqual(self.owner.post("/company/identity",json=policy).status_code,409)
        value = self.save("domain",**domain)["domains"][0]["challenge"]
        with patch("app.company.read_txt",return_value=[b"wrong"]):
            self.assertEqual(self.owner.post("/company/verify",json=domain).status_code,409)
        with patch("app.company.read_txt",return_value=[value.encode()]):
            self.assertTrue(self.save("verify",**domain)["domains"][0]["verified"])
        self.save("identity",**policy)
        self.assertEqual(self.owner.post("/company/remove-domain",json=domain).status_code,409)
        self.assertEqual(self.owner.post("/team/invite",json=dict(email="other@sub.example.org",role="editor")).status_code,400)
        uid = member.get("/auth/me").json()["id"]
        with store.connect() as db:
            db.execute("UPDATE users SET verified=0 WHERE id=?",(uid,))
        self.assertEqual(member.post("/team/accept",json=code).status_code,400)
        with store.connect() as db:
            db.execute("UPDATE users SET verified=1 WHERE id=?",(uid,))
        self.assertEqual(member.post("/team/accept",json=code).status_code,400)
        with store.connect() as db:
            db.execute("INSERT INTO identities VALUES('google-test',?)",(uid,))
        member.post("/team/accept",json=code).raise_for_status()

    def test_domain_expiry_and_exclusivity(self):
        domain = dict(domain="example.org")
        self.save("domain",**domain)
        with store.connect() as db:
            db.execute("UPDATE company_domains SET expires='2000'")
        with patch("app.company.read_txt") as lookup:
            self.assertEqual(self.owner.post("/company/verify",json=domain).status_code,409)
            lookup.assert_not_called()
        for i in range(2):
            value = self.save("domain",**domain)["domains"][0]["challenge"]
            with patch("app.company.read_txt",return_value=[value.encode()]):
                self.assertEqual(self.owner.post("/company/verify",json=domain).status_code,409 if i else 200)
            if not i:
                other = self.owner.post("/team/organization",json=dict(name="Other")).json()["id"]
                self.owner.headers["x-folio-workspace"] = other

    def test_shared_provider_and_budget(self):
        self.enterContext(patch.dict(os.environ,FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode()))
        sibling = self.owner.post("/team/workspace",json=dict(name="Sibling")).json()["id"]
        key = "synthetic-company-secret"
        saved = self.save("provider",provider="openai",model="demo",key=key)
        self.assertNotIn(key, str(saved))
        with store.connect() as db:
            self.assertNotIn(key, db.execute("SELECT sealed FROM company_provider").fetchone()[0])
        self.save("budget",budget=1)
        token = self.owner.post("/auth/token",json={"scopes":["generate"]}).json()["token"]
        body = dict(kind="system", brief="Create an accessible library")
        msg = dict(jsonrpc="2.0",id=1,method="tools/call",params=dict(name="design",arguments=body))
        with patch("app.ai.resolve_provider",side_effect=AssertionError), patch(
                "app.ai._call_llm_with_retry",return_value={"name":"Demo"}) as provider:
            self.assertFalse(self.owner.post("/mcp",headers={"Authorization":"Bearer "+token},json=msg).json()["result"].get("isError"))
            self.assertIn(key,str(provider.call_args))
            self.assertEqual(self.owner.post("/design",json=body,headers={"x-folio-workspace":sibling}).status_code,403)
            self.assertEqual(provider.call_count,1)
        self.assertNotIn(key,self.owner.post("/audit/export",json=dict(scope="company")).text)
        self.assertIsNone(self.save("remove-provider")["provider"])
        self.save("budget",budget=None)
        self.assertIsNone(plans.provider_for_generation(sibling,self.personal,lambda _:None))
        self.assertEqual(self.owner.get("/company").json()["used"],1)

    def test_pasted_provider_key(self):
        self.enterContext(patch.dict(os.environ,FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode()))
        data = dict(provider="gemini", model="gemini-3.5-flash-lite")
        key = "dummy-key-for-test"
        result = self.save("provider", **data, key=" \ufeff\t"+key+"\u200b\n")
        self.assertNotIn(key, str(result))
        for invalid in [None, "        ", "short", "dummy key", "dummy\u200bkey", "x"*4097]:
            response = self.owner.post("/company/provider", json=dict(data,key=invalid))
            self.assertEqual(response.status_code,400)
        self.assertEqual(plans.provider_for_generation(self.wid,self.personal,lambda _:None),
                         ("gemini",data["model"],key))

    def test_company_provider_key_recovery(self):
        original = base64.b64encode(os.urandom(32)).decode()
        wrong = base64.b64encode(os.urandom(32)).decode()
        def resolve():
            return plans.provider_for_generation(
                self.wid, self.personal, lambda _: self.fail("Unexpected personal fallback")
            )

        with patch.dict(os.environ, FOLIO_MASTER_KEY=original):
            self.save("provider", provider="gemini", model="demo", key="dummy-key-for-test")
            self.save("budget", budget=1)
            with patch.dict(os.environ, FOLIO_MASTER_KEY=wrong):
                with self.assertRaises(vault.VaultError):
                    store.init()
                with self.assertRaises(vault.VaultError):
                    resolve()
            store.init()
            self.assertEqual(resolve(), ("gemini", "demo", "dummy-key-for-test"))

    def test_atomic_company_budget(self):
        sibling = self.owner.post("/team/workspace",json=dict(name="Sibling")).json()["id"]
        self.save("budget",budget=1)
        barrier = Barrier(2)
        def spend(wid):
            barrier.wait()
            try:
                plans.reserve_ai(wid)
                return True
            except plans.AIBudgetReached:
                return False
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sum(pool.map(spend,[self.wid,sibling])),1)
        plans.reserve_ai(self.personal)
        self.assertEqual(self.owner.get("/company").json()["used"],1)

    def test_export_pagination_and_roles(self):
        admin = self.invite("admin","admin")
        editor = self.invite("editor","editor")
        sibling = self.owner.post("/team/workspace",json=dict(name="Sibling")).json()["id"]
        with store.connect() as db:
            for i in range(505):
                administration.audit(db,sibling,"operator:internal","Sample",str(i))
            administration.audit(db,self.personal,self.personal,"Private","Hidden")
        self.assertEqual(admin.post("/audit/export",json=dict(scope="company")).status_code,403)
        self.assertEqual(editor.post("/audit/export",json=dict(scope="workspace")).status_code,403)
        rows = admin.post("/audit/export",json=dict(scope="workspace")).json()["events"]
        self.assertEqual({r["workspace"] for r in rows},{self.wid})
        first = self.owner.post("/audit/export",json=dict(scope="company")).json()
        self.assertTrue(first["more"])
        second = self.owner.post("/audit/export",json=dict(scope="company",before=first["events"][-1]["id"])).json()
        rows = first["events"] + second["events"]
        self.assertEqual(len({r["id"] for r in rows}),len(rows))
        self.assertEqual({r["workspace"] for r in rows},{self.wid,sibling})
        self.assertNotIn("operator:internal",str(rows))
