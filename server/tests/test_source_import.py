import pathlib
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main, store


def component(name):
    file = f"src/{name}.tsx"
    return {"id": f"{file}#{name}", "name": name, "file": file, "line": 1,
            "exports": [{"file": file, "name": name}], "uses": 3}


class SourceImportTests(unittest.TestCase):
    def setUp(self):
        from verified_session import verified_session
        self.enterContext(patch("app.mfa.start", verified_session))
        local = patch("app.identity.needs_verification", return_value=False)
        local.start()
        self.addCleanup(local.stop)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(store, "DB_PATH", pathlib.Path(tmp.name) / "test.db"))
        store.init()
        self.client = TestClient(main.app)
        self.client.post("/auth/register", json={"fullName": "Sources", "username": "sources", "email": "sources@folio.test", "password": "example-password"}).raise_for_status()
        self.batch = {
            "name": "Core",
            "candidate": {"name": "@team/ui", "root": ".", "tokens": ["--accent"], "evidence": ["UI package name"]},
            "components": [component("Button"), component("Card")],
        }

    def test_import_plan_is_organization_scoped(self):
        batch = dict(self.batch,components=[component(f"Card{i}") for i in range(26)])
        rejected = self.client.post("/sources/import",json=batch)
        self.assertEqual(rejected.status_code,403)
        self.assertEqual(self.client.get("/systems").json(),[])
        wid = self.client.post("/team/organization",json={"name":"Demo","plan":"Enterprise"}).json()["id"]
        team = {"x-folio-workspace":wid}
        profile = self.client.get("/auth/me",headers=team).json()
        self.assertEqual(profile["plan"]["name"],"Team")
        self.client.post("/sources/import",headers=team,json=batch).raise_for_status()
        sibling = self.client.post("/team/workspace",headers=team,json={"name":"Design"}).json()["id"]
        with store.connect() as db:
            db.execute("INSERT INTO organization_plans VALUES(?,?)",(profile["active"]["org"],"Enterprise"))
        store.init()
        for workspace, used in ((wid,1),(sibling,0)):
            plan = self.client.get("/auth/me",headers={"x-folio-workspace":workspace}).json()["plan"]
            self.assertEqual(plan["name"],"Enterprise")
            self.assertIsNone(plan["systemLimit"])
            self.assertEqual(plan["systemsUsed"],used)
        self.assertEqual(self.client.get("/auth/me").json()["plan"]["name"],"Personal")

    def test_import_and_repeat_without_overwriting(self):
        first = self.client.post("/sources/import", json=self.batch).json()
        sid = first["systemId"]
        self.assertEqual(first["added"], ["Button", "Card"])
        initial = self.client.get("/systems/" + sid).json()
        self.assertEqual(initial["source"]["tokens"], ["--accent"])
        self.assertEqual(initial["records"][0]["source"]["uses"], 3)
        again = self.client.post("/sources/import", json={"systemId": sid, "components": [
            {**component("button"), "uses": 99}, component("Input")]}).json()
        self.assertEqual(again["added"], ["Input"])
        self.assertEqual(again["skipped"], ["button"])
        records = self.client.get("/systems/" + sid).json()["records"]
        self.assertEqual(len(records), 3)
        self.assertEqual(next(r for r in records if r["name"] == "Button")["source"]["uses"], 3)
        self.assertEqual(self.client.post("/sources/import", json=self.batch).status_code, 409)

    def test_system_only_and_owner_boundary(self):
        sid = self.client.post("/sources/import", json={**self.batch, "components": []}).json()["systemId"]
        other = TestClient(main.app)
        payload = {"systemId": sid, "components": [component("Badge")]}
        self.assertEqual(other.post("/sources/import", json=payload).status_code, 401)
        other.post("/auth/register", json={"fullName": "Other", "username": "other", "email": "other@folio.test", "password": "example-password"}).raise_for_status()
        self.assertEqual(other.post("/sources/import", json=payload).status_code, 409)
        self.assertEqual(self.client.get("/systems/" + sid).json()["records"], [])

    def test_reject_invalid_selection_before_writing(self):
        for entries in [[component("Input"), component("input")], [{**component("Card"), "code": "extra"}]]:
            self.assertEqual(self.client.post("/sources/import", json={**self.batch, "components": entries}).status_code, 400)
        self.assertEqual(self.client.get("/systems").json(), [])

    def test_workspace_summary_and_search_respect_account_and_omit_contracts(self):
        sid = self.client.post("/sources/import", json=self.batch).json()["systemId"]
        self.client.post(f"/systems/{sid}/records", json={
            "name": "Button gallery", "kind": "page", "description": "A sample gallery",
            "contract": {"code": "source example"},
        }).raise_for_status()
        summary = self.client.get("/workspace").json()
        self.assertEqual(summary["counts"], {"systems": 1, "components": 2, "imported": 2, "pages": 1})
        self.assertEqual(len(summary["recent"]), 4)
        self.assertEqual([r["uses"] for r in summary["usage"]], [3, 3])
        matches = self.client.get("/workspace/search?q=BUTTON").json()
        self.assertEqual({r["name"] for r in matches}, {"Button", "Button gallery"})
        for row in matches + summary["recent"]:
            self.assertNotIn("contract", row)
            self.assertNotIn("source", row)
        other = TestClient(main.app)
        self.assertEqual(other.get("/workspace").status_code, 401)
        other.post("/auth/register", json={"fullName": "Second", "username": "second", "email": "second@folio.test", "password": "example-password"}).raise_for_status()
        self.assertEqual(other.get("/workspace/search?q=Button").json(), [])
        empty = other.get("/workspace").json()
        self.assertFalse(any(empty["counts"].values()))
        self.assertEqual(empty["usage"], [])
        self.assertEqual(empty["recent"], [])

    def test_rollback_on_second_insert_failure(self):
        with patch.object(store, "new_id", side_effect=["system", "record", "record"]):
            with self.assertRaises(sqlite3.IntegrityError):
                self.client.post("/sources/import", json=self.batch)
        self.assertEqual(self.client.get("/systems").json(), [])

    def test_enrich_reference_once_and_map_tokens(self):
        self.batch["candidate"]["values"] = {"--primary": "#123456", "canvas": "#11141b", "--radius": "2rem"}
        sid = self.client.post("/sources/import", json=self.batch).json()["systemId"]
        item = dict(component("Button"), snapshot={"code":"export function Button() {}", "previewHtml":"<button>Go</button>"})
        payload = {"systemId":sid, "components":[item]}
        self.assertEqual(self.client.post("/sources/import", json=payload).json()["added"], ["Button"])
        item["snapshot"]["code"] = "replace"
        self.assertEqual(self.client.post("/sources/import", json=payload).json()["skipped"], ["Button"])
        system = self.client.get("/systems/" + sid).json()
        self.assertEqual(system["tokens"]["accent"], "#123456")
        self.assertEqual(system["tokens"]["radius"], "2rem")
        record = next(r for r in system["records"] if r["name"] == "Button")
        self.assertEqual(record["contract"]["previewHtml"], "<button>Go</button>")
        self.assertTrue(record["contract"]["code"].startswith("export"))
    def test_usage_examples(self):
        self.batch["candidate"]["values"] = {"font":"system-ui, sans-serif"}
        examples = [{"file":"app.tsx","line":4,"props":{"children":"Confirmed"}}]
        self.batch["components"][0]["snapshot"] = {"code":"export function Button() {}", "examples":examples}
        sid = self.client.post("/sources/import", json=self.batch).json()["systemId"]
        system = self.client.get("/systems/" + sid).json()
        self.assertEqual(system["tokens"]["font"], "system-ui, sans-serif")
        record = next(r for r in system["records"] if r["name"] == "Button")
        self.assertEqual(record["source"]["examples"], examples)
        self.assertNotIn("examples", record["contract"])
