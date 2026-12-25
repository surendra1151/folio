import base64
import hashlib
import os
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs

from fastapi.testclient import TestClient
from app import main, oauth, store


class OAuthTests(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store, "DB_PATH", Path(root)/"test.db"))
        self.enterContext(patch.dict(os.environ, FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode()))
        store.init()
        self.uid = store.create_user("owner@example.org", "example-password", verified=True)["id"]
        self.web = TestClient(main.app)
        self.web.cookies.set("folio_session", store.open_session(self.uid))
        self.client = TestClient(main.app, follow_redirects=False)
        uri = "http://127.0.0.1:51234/callback"
        response = self.client.post("/oauth/register", json=dict(client_name="Local IDE", redirect_uris=[uri]))
        self.assertEqual(response.status_code, 201)
        self.verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(self.verifier.encode()).digest()).decode().rstrip("=")
        self.params = dict(client_id=response.json()["client_id"], resource=oauth.RESOURCE, redirect_uri=uri,
                           state="xyz", response_type="code", code_challenge=challenge, code_challenge_method="S256")

    def begin(self):
        res = self.client.get("/oauth/authorize", params=self.params)
        self.assertEqual(res.status_code, 303)
        self.ticket = urlsplit(res.headers["location"]).fragment
        return self.decision().json()

    def decision(self, **args):
        return self.web.post("/auth/consent", json=dict(ticket=self.ticket, workspace=self.uid, **args))

    def approve(self, scopes):
        response = self.decision(allow=True, scopes=scopes)
        values = parse_qs(urlsplit(response.json()["location"]).query)
        self.assertEqual(values["state"], ["xyz"])
        self.fields = {k:self.params[k] for k in ("client_id","resource","redirect_uri")}
        self.fields.update(grant_type="authorization_code", code_verifier=self.verifier, code=values["code"][0])

    def exchange(self, **overrides):
        return self.client.post("/oauth/token", data={**self.fields, **overrides})

    def rpc(self, token, name=None):
        return self.client.post("/mcp", headers={"Authorization":"Bearer "+token},
            json=dict(id=1,jsonrpc="2.0",method="tools/call" if name else "tools/list",params={"name":name}))

    def test_read_only_and_revoke(self):
        self.assertIn("resource_metadata", self.rpc("").headers["www-authenticate"])
        self.assertEqual(self.client.get("/.well-known/oauth-protected-resource/mcp").json()["resource"],oauth.RESOURCE)
        self.assertEqual(self.begin()["scopes"], ["catalog:read"])
        self.assertEqual(self.decision(allow=True, scopes=["generate"]).status_code,400)
        self.approve(["catalog:read"])
        self.assertEqual(self.decision(allow=True).status_code,400)
        self.assertEqual(self.exchange(code_verifier="a"*50).status_code,400)
        self.assertEqual(self.exchange(resource="https://example.org").status_code,400)
        self.assertEqual(self.exchange(redirect_uri="http://localhost:1/").status_code,400)
        result = self.exchange()
        self.assertEqual(result.status_code,200)
        token = result.json()["access_token"]
        self.assertEqual(self.exchange().status_code,400)
        tools = self.rpc(token).json()["result"]["tools"]
        self.assertEqual(len(tools),5)
        for name in ("design","save_record","delete_system"):
            self.assertTrue(self.rpc(token,name).json()["result"]["isError"])
        listing = self.web.get("/auth/token")
        self.assertNotIn(token,listing.text)
        item = listing.json()["items"][0]
        self.assertTrue(item["last_used"])
        self.assertEqual(self.web.delete("/auth/token/"+item["id"]).status_code,200)
        self.assertEqual(self.rpc(token).status_code,401)

    def test_selection_and_expiry(self):
        self.params["scope"] = "catalog:read draft:write generate"
        self.begin()
        self.approve(["catalog:read","draft:write"])
        token = self.exchange().json()["access_token"]
        names = {t["name"] for t in self.rpc(token).json()["result"]["tools"]}
        self.assertIn("save_record", names)
        self.assertNotIn("design", names)
        self.assertNotIn("delete_record", names)
        with patch.object(oauth, "now", return_value=oauth.now()+3601):
            self.assertEqual(self.rpc(token).status_code,401)

    def test_denial_and_binding(self):
        for bad in (dict(code_challenge_method="plain"),dict(resource="other"),dict(redirect_uri="http://localhost:5555/")):
            self.assertEqual(self.client.get("/oauth/authorize", params={**self.params,**bad}).status_code,400)
        self.begin()
        self.client.cookies.set("folio_session", store.open_session(self.uid))
        self.assertEqual(self.client.post("/auth/consent", json=dict(ticket=self.ticket,allow=True,workspace=self.uid)).status_code,400)
        self.assertIn("access_denied",self.decision(allow=False).json()["location"])

    def test_legacy_transition(self):
        raw = store.issue_mcp_token(self.uid)
        url = "/mcp/t/"+raw
        self.assertNotIn(raw,self.web.get("/auth/token").text)
        self.assertEqual(self.client.post(url,json=dict(method="ping",id=1)).status_code,200)
        self.web.delete("/auth/token")
        self.assertEqual(self.client.post(url,json={}).status_code,401)

    def test_client_revocation_and_generation_only(self):
        self.params["scope"] = "generate"
        self.begin()
        self.approve(["generate"])
        token = self.exchange().json()["access_token"]
        self.assertEqual([t["name"] for t in self.rpc(token).json()["result"]["tools"]], ["design"])
        self.assertTrue(self.rpc(token, "list_systems").json()["result"]["isError"])
        self.client.post("/oauth/revoke", data=dict(token=token,client_id=self.params["client_id"]))
        self.assertEqual(self.rpc(token).status_code, 401)

    def test_registration_policy_and_consent_timeout(self):
        registration = self.client.post("/oauth/register", json={"redirect_uris":["http://example.org/callback"]})
        self.assertEqual(registration.status_code,400)
        self.begin()
        with patch.object(oauth,"now", return_value=oauth.now()+601):
            self.assertEqual(self.decision(allow=True).status_code,400)

    def test_connection_management_is_owner_only(self):
        issued = self.web.post("/auth/token",json={"label":"Test tool"})
        other = store.create_user("guest@example.org","other-password",verified=True)["id"]
        self.client.cookies.set("folio_session",store.open_session(other))
        self.assertFalse(self.client.get("/auth/token").json()["items"])
        item = self.web.get("/auth/token").json()["items"][0]
        self.assertEqual(self.client.delete("/auth/token/"+item["id"]).status_code,404)
        self.assertEqual(self.rpc(issued.json()["token"]).status_code,200)
