import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main, mcp, skills, store


class McpAndStoreTests(unittest.TestCase):
    def setUp(self):
        local = patch("app.identity.needs_verification", return_value=False)
        local.start()
        self.addCleanup(local.stop)
        env = patch.dict("os.environ", FOLIO_MASTER_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
        env.start()
        self.addCleanup(env.stop)
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = store.DB_PATH
        store.DB_PATH = pathlib.Path(self._tmp.name) / "test.db"
        store.init()
        self.client = TestClient(main.app)

    def tearDown(self):
        store.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_ranked_reuse_across_catalog(self):
        owner = store.create_user("owner@folio.test", "password123")["id"]
        system = store.create_system(owner, "Studio", "shadcn", "css")
        sid = system["id"]
        card = store.save_record(owner, sid, "component", "ProjectCard", "Project summary",
                                 {"code": "export function ProjectCard() { return null }"})
        for i in range(15):
            store.save_record(owner, sid, "component", f"Badge {i}", "Displays status")
        store.save_record(owner, sid, "page", "Overview", "Project cards")
        other = store.create_system(owner, "Other", "shadcn", "css")
        store.save_record(owner, other["id"], "component", "Project Cards", "Unrelated system")

        def search(user=owner, **options):
            args = {"systemId": sid, "query": "project cards", **options}
            result = mcp.call_tool("search_records", args, user)
            return json.loads(result["content"][0]["text"])

        self.assertEqual([r["name"] for r in search()], ["ProjectCard", "Overview"])
        match = search(kind="component")[0]
        self.assertEqual(match["id"], card["id"])
        response = mcp.call_tool("get_record", {"recordId": match["id"]}, owner)
        saved = json.loads(response["content"][0]["text"])["record"]
        self.assertEqual(saved["contract"]["code"], card["contract"]["code"])
        self.assertEqual(len(search(kind="component")), 1)
        self.assertEqual(search("different-owner"), [])
        self.assertEqual(search(query="calendar"), [])
        self.assertEqual(len(search(query="badge")), 12)
        self.assertIn("error", search(query=" "))
        context = skills.build_mcp_context(owner, system, "page", "Build a page with project cards")
        self.assertEqual(context["existingRecords"][0]["id"], card["id"])
        self.assertTrue(context["existingRecords"][0]["hasCode"])

    def test_auth_system_record_code_and_mcp_lookup(self):
        reg = self.client.post("/auth/register", json={"fullName": "Ada", "username": "ada", "email": "ada@folio.test", "password": "example-password"})
        self.assertEqual(reg.status_code, 200)

        sys_res = self.client.post("/systems", json={"name": "Northwind", "library": "shadcn", "styling": "tailwind"})
        self.assertEqual(sys_res.status_code, 200)
        system_id = sys_res.json()["id"]

        # Create component with reference code & styles
        designed = self.client.post(
            "/design",
            json={"brief": "Custom dropdown for invoice status. Options of Draft, Open, Paid, and Void."},
        ).json()
        contract = {
            **designed["contract"],
            "code": "export function InvoiceDropdown() { return null }",
            "styles": ".dropdown { border-radius: 10px; }",
        }
        rec_res = self.client.post(
            f"/systems/{system_id}/records",
            json={
                "kind": "component",
                "name": "Invoice status",
                "description": designed["description"],
                "contract": contract,
            },
        )
        self.assertEqual(rec_res.status_code, 200)
        record_id = rec_res.json()["id"]
        self.assertEqual(rec_res.json()["contract"]["code"], contract["code"])

        # Save a login page with child components via MCP
        tok_res = self.client.post("/auth/token", json={"scopes":["catalog:read","draft:write"]})
        token = tok_res.json()["token"]

        # Unauthenticated /mcp is refused
        refused = self.client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        self.assertEqual(refused.status_code, 401)

        page_design = self.client.post(
            "/design",
            json={"brief": "Login page with an email field, a password field, and a sign in button."},
        ).json()

        save_page = self.client.post(
            "/mcp", headers={"Authorization": "Bearer "+token},
            json={
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "save_record",
                    "arguments": {
                        "systemId": system_id,
                        "kind": "page",
                        "name": page_design["name"],
                        "description": page_design["description"],
                        "contract": page_design["contract"],
                        "components": page_design["components"],
                    },
                },
            },
        )
        self.assertEqual(save_page.status_code, 200)
        saved_payload = json.loads(save_page.json()["result"]["content"][0]["text"])
        self.assertEqual(saved_payload["record"]["name"], "Login page")
        self.assertEqual(len(saved_payload["components"]), 3)

        # Updating description without passing contract preserves existing contract & code
        update_desc = self.client.post(
            "/mcp", headers={"Authorization": "Bearer "+token},
            json={
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "save_record",
                    "arguments": {
                        "systemId": system_id,
                        "recordId": record_id,
                        "kind": "component",
                        "name": "Invoice status",
                        "description": "Updated invoice dropdown description.",
                    },
                },
            },
        )
        updated_rec = json.loads(update_desc.json()["result"]["content"][0]["text"])
        self.assertEqual(updated_rec["contract"]["code"], contract["code"])

        # get_record by name + systemName resolves page and its referenced components
        by_name = self.client.post(
            "/mcp", headers={"Authorization": "Bearer "+token},
            json={
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "get_record",
                    "arguments": {"name": "Login page", "systemName": "Northwind"},
                },
            },
        )
        page_bundle = json.loads(by_name.json()["result"]["content"][0]["text"])
        self.assertEqual(page_bundle["record"]["name"], "Login page")
        self.assertEqual([c["name"] for c in page_bundle["components"]], ["Email field", "Password field", "Sign in button"])

        # Missing record returns isError=True
        missing = self.client.post(
            "/mcp", headers={"Authorization": "Bearer "+token},
            json={
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {"name": "get_record", "arguments": {"name": "DoesNotExist"}},
            },
        )
        self.assertTrue(missing.json()["result"].get("isError"))

        # Built-in AI generates a design system with tokens and a component with code + previewHtml
        gen_sys = self.client.post(
            "/design",
            json={"kind": "system", "brief": "Dark obsidian developer UI with indigo accents"},
        )
        self.assertEqual(gen_sys.status_code, 200)
        self.assertEqual(gen_sys.json()["kind"], "system")
        self.assertEqual(gen_sys.json()["tokens"]["canvas"], "#0b0d12")
        self.assertEqual(gen_sys.json()["source"], "builtin")

        gen_comp = self.client.post(
            "/design",
            json={"kind": "component", "brief": "Navigation bar with Home, Pricing, Docs, and Sign in.", "systemId": system_id},
        )
        self.assertEqual(gen_comp.status_code, 200)
        self.assertIn("export function", gen_comp.json()["contract"]["code"])
        self.assertIn("<!doctype html>", gen_comp.json()["contract"]["previewHtml"])

        # Cross-system /records endpoint and MCP list_records without systemId both return saved records
        all_recs = self.client.get("/records")
        self.assertEqual(all_recs.status_code, 200)
        self.assertGreaterEqual(len(all_recs.json()), 4)

        mcp_all = self.client.post(
            "/mcp", headers={"Authorization": "Bearer "+token},
            json={"jsonrpc": "2.0", "id": 6, "method": "tools/call", "params": {"name": "list_records", "arguments": {"query": "Invoice"}}},
        )
        mcp_items = json.loads(mcp_all.json()["result"]["content"][0]["text"])
        self.assertEqual(len(mcp_items), 1)
        self.assertEqual(mcp_items[0]["name"], "Invoice status")

    def test_ai_models_endpoint_returns_fallbacks_and_live_models(self):
        self.client.post("/auth/register", json={"fullName": "Models", "username": "models", "email": "models@folio.test", "password": "example-password"})

        # Without a key, returns curated frontier defaults
        fb = self.client.post("/ai/models", json={"provider": "anthropic"})
        self.assertEqual(fb.status_code, 200)
        self.assertEqual(fb.json()["source"], "fallback")
        self.assertTrue(any("claude" in m["id"] for m in fb.json()["models"]))

        # With a key, calls list_live_models and returns live source
        with patch("app.ai.list_live_models", return_value=[{"id": "gpt-5", "label": "gpt-5"}, {"id": "gpt-4.1", "label": "gpt-4.1"}]):
            live = self.client.post("/ai/models", json={"provider": "openai", "apiKey": "sk-test-1234567890"})
        self.assertEqual(live.status_code, 200)
        self.assertEqual(live.json()["source"], "live")
        self.assertEqual([m["id"] for m in live.json()["models"]], ["gpt-5", "gpt-4.1"])

        # Saving, reading, and clearing AI settings
        saved = self.client.put("/ai/settings", json={"provider": "openai", "model": "gpt-4.1", "apiKey": "sk-test-9999"})
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["keyHint"], "...9999")
        self.assertEqual(saved.json()["source"], "account")

        read = self.client.get("/ai/settings")
        self.assertEqual(read.status_code, 200)
        self.assertTrue(read.json()["configured"])
        self.assertEqual(read.json()["model"], "gpt-4.1")

        # Saving an API key with whitespace is rejected cleanly
        bad_key = self.client.put("/ai/settings", json={"provider": "gemini", "model": "gemini-2.5-flash", "apiKey": "not a valid key"})
        self.assertEqual(bad_key.status_code, 400)

        # Even if a malformed key exists in DB, /design falls back smoothly instead of 500
        store.save_ai_settings(
            self.client.get("/auth/me").json()["id"],
            "gemini",
            "gemini-2.5-flash",
            "The catalog could not complete that.",
        )
        fallback_design = self.client.post(
            "/design",
            json={"kind": "component", "brief": "Quiet billing card for an overdue invoice."},
        )
        self.assertEqual(fallback_design.status_code, 200)
        self.assertEqual(fallback_design.json()["source"], "builtin")

        cleared = self.client.delete("/ai/settings")
        self.assertEqual(cleared.status_code, 200)
        self.assertFalse(cleared.json()["configured"])


if __name__ == "__main__":
    unittest.main()
