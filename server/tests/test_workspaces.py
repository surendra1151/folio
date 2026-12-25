import base64
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
from app import main, store, vault, google_login, ai, plans


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        from verified_session import verified_session
        self.enterContext(patch("app.mfa.start", verified_session))
        local = patch("app.identity.needs_verification", return_value=False)
        local.start()
        self.addCleanup(local.stop)
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        for override in (patch.object(store, "DB_PATH", Path(root.name)/"test.db"),
                         patch.dict(os.environ, FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode(),
                                    GOOGLE_CLIENT_ID="test", GOOGLE_CLIENT_SECRET="test",
                                    FOLIO_WEB_ORIGIN="http://127.0.0.1:3847")):
            override.start()
            self.addCleanup(override.stop)
        store.init()
        self.owner = self.register("owner")
        self.member = self.register("member")
        self.uid = self.member.get("/auth/me").json()["id"]

    def register(self, name):
        client = TestClient(main.app)
        r = client.post("/auth/register", json=dict(fullName=name.title(),username=name,email=name+"@example.org",password="example-password"))
        self.assertEqual(r.status_code,200)
        return client

    def join(self, role):
        wid = self.owner.post("/team/organization", json=dict(name="Org")).json()["id"]
        self.owner.headers["x-folio-workspace"] = wid
        self.assertEqual(self.member.get("/systems", headers={"x-folio-workspace":wid}).status_code,403)
        invite = self.owner.post("/team/invite", json=dict(email="member@example.org",role=role)).json()
        self.assertEqual(self.owner.post("/team/accept",json=invite).status_code,400)
        self.assertEqual(self.member.post("/team/accept",json=invite).status_code,200)
        self.assertEqual(self.member.post("/team/accept",json=invite).status_code,400)
        self.member.headers["x-folio-workspace"] = wid
        return wid

    def test_owner_policy_rest_and_live_mcp(self):
        self.join("admin")
        token = self.member.post("/auth/token",json={"scopes":["catalog:read"]}).json()["token"]
        settings = dict(imports=False, mcp=False, externalAI=False, aiBudget=1)
        self.assertEqual(self.member.post("/team/policy",json=settings).status_code,403)
        for cap in (-1, True, 2001, "20"):
            self.assertEqual(self.owner.post("/team/policy",json=dict(settings,aiBudget=cap)).status_code,400)
        self.owner.post("/team/policy",json=settings).raise_for_status()
        store.init()
        self.assertFalse(self.member.get("/auth/me").json()["plan"]["features"]["mcp"])
        self.assertEqual(self.member.post("/auth/token").status_code,403)
        ping = dict(jsonrpc="2.0",id=1,method="ping")
        self.assertEqual(self.member.post("/mcp",headers={"Authorization":"Bearer "+token},json=ping).status_code,403)
        batch = dict(name="Demo",components=[],candidate=dict(name="Demo",root=".",tokens=[],evidence=[]))
        self.assertEqual(self.member.post("/sources/import",json=batch).status_code,403)
        self.assertEqual(self.owner.get("/systems").json(),[])
        self.owner.post("/team/policy",json=dict(settings,mcp=True)).raise_for_status()
        self.assertEqual(self.member.post("/mcp",headers={"Authorization":"Bearer "+token},json=ping).status_code,200)
        with patch("app.ai.resolve_provider",return_value=("openai","demo","fake")), patch("app.ai._call_llm_with_retry") as provider:
            self.assertEqual(self.member.post("/design",json={"brief":"Make a button"}).status_code,403)
            provider.assert_not_called()

    def test_shared_monthly_ai_budget(self):
        wid = self.join("editor")
        settings = dict(imports=True,mcp=True,externalAI=True,aiBudget=1)
        self.owner.post("/team/policy",json=settings).raise_for_status()
        token = self.member.post("/auth/token",json={"scopes":["generate"]}).json()["token"]
        body = dict(kind="system", brief="Create an accessible library")
        msg = dict(jsonrpc="2.0",id=1,method="tools/call",params=dict(name="design",arguments=body))
        with patch("app.ai.resolve_provider",return_value=("openai","demo","fake")), patch(
                "app.ai._call_llm_with_retry",return_value={"name":"Demo"}) as provider:
            self.assertFalse(self.member.post("/mcp",headers={"Authorization":"Bearer "+token},json=msg).json()["result"].get("isError"))
            self.assertEqual(self.owner.post("/design",json=body).status_code,403)
            self.assertTrue(self.member.post("/mcp",headers={"Authorization":"Bearer "+token},json=msg).json()["result"]["isError"])
            self.assertEqual(self.owner.post("/design",json=dict(body,useBuiltin=True)).status_code,200)
            self.assertEqual(provider.call_count,1)
            self.assertEqual(self.owner.get("/auth/me").json()["plan"]["aiUsed"],1)
            personal = self.member.get("/auth/me",headers={"x-folio-workspace":self.uid}).json()
            self.assertEqual(personal["plan"]["aiUsed"],0)
            self.assertEqual(self.member.post("/design",headers={"x-folio-workspace":self.uid},json=body).status_code,200)
            self.assertEqual(provider.call_count,2)
        with patch("app.store.now",return_value="2099-04-01T00:00:01+00:00"):
            plans.reserve_ai(wid)
            with store.connect() as db:
                self.assertEqual(plans.describe(db,wid)["aiUsed"],1)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM workspace_ai_usage WHERE workspace=?", (wid,)).fetchone()[0],2)

    def test_failed_external_generation_counts_but_local_generation_is_free(self):
        self.join("editor")
        settings = dict(imports=True,mcp=True,externalAI=True,aiBudget=1)
        self.owner.post("/team/policy",json=settings).raise_for_status()
        body = dict(kind="system", brief="Create a system", strictProvider=True)
        with patch("app.ai.resolve_provider", return_value=None):
            self.member.post("/design",json=body).raise_for_status()
        self.assertEqual(self.owner.get("/auth/me").json()["plan"]["aiUsed"],0)
        with patch("app.ai.resolve_provider",return_value=("openai","test","fake")), patch(
                "app.ai._call_llm_with_retry",side_effect=TimeoutError) as provider:
            self.assertEqual(self.member.post("/design",json=body).status_code,502)
            self.assertEqual(self.owner.get("/auth/me").json()["plan"]["aiUsed"],1)
            self.owner.post("/team/policy",json=dict(settings,aiBudget=0)).raise_for_status()
            blocked = self.member.post("/design",json=body)
            self.assertEqual(blocked.status_code,403)
            self.assertTrue(blocked.json()["canFallback"])
            self.assertEqual(provider.call_count,1)
        self.owner.post("/team/policy",json=dict(settings,aiBudget=None)).raise_for_status()
        plan = self.owner.get("/auth/me").json()["plan"]
        self.assertEqual(plan["aiUsed"],1)
        self.assertEqual(plan["aiBudget"],plan["aiLimit"])

    def test_concurrent_invitations_for_last_seat(self):
        self.join("admin")
        barrier = Barrier(2)
        def invite(pair):
            client, email = pair
            barrier.wait(timeout=3)
            return client.post("/team/invite",json=dict(email=email,role="viewer")).status_code
        with patch.dict(plans.PLANS, Team=plans.Limits(100,500,3,2000)), ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = pool.map(invite, [(self.member,"one@example.org"),(self.owner,"two@example.org")])
            self.assertEqual(sorted(outcomes), [200,403])
            self.assertEqual(self.owner.get("/auth/me").json()["plan"]["seatsReserved"],1)

    def test_last_ai_request_is_atomic(self):
        wid = self.join("editor")
        self.owner.post("/team/policy",json=dict(imports=True,mcp=True,externalAI=True,aiBudget=1)).raise_for_status()
        barrier = Barrier(2)
        def reserve(_):
            barrier.wait(timeout=3)
            try:
                plans.reserve_ai(wid)
                return True
            except plans.AIBudgetReached:
                return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(reserve, range(2))),1)

    def test_reserved_seats_and_invite_roles(self):
        wid = self.join("admin")
        with patch.dict(plans.PLANS, Team=plans.Limits(100,500,3,2000)):
            invite = dict(email="guest@example.org",role="admin")
            self.owner.post("/team/invite",json=invite).raise_for_status()
            self.assertEqual(self.member.post("/team/invite",json=dict(invite,role="editor")).status_code,403)
            self.assertEqual(self.member.post("/team/cancel-invite",json=invite).status_code,403)
            self.assertEqual(self.member.get("/auth/me").json()["plan"]["seatsReserved"],1)
            other = dict(email="extra@example.org",role="editor")
            self.assertEqual(self.owner.post("/team/invite",json=other).status_code,403)
            self.owner.post("/team/cancel-invite",json=invite).raise_for_status()
            self.member.post("/team/invite",json=other).raise_for_status()
            with store.connect() as db:
                db.execute("UPDATE workspace_invites SET expires='2000' WHERE workspace=?", (wid,))
            code = self.owner.post("/team/invite",json=invite).json()
            guest = self.register("guest")
            self.assertEqual(guest.post("/team/accept",json=code).status_code,200)
            profile = self.owner.get("/auth/me").json()
            self.assertEqual(profile["plan"]["seatsUsed"],3)
            self.assertEqual(profile["plan"]["seatsReserved"],0)
            self.assertEqual(self.owner.post("/team/invite",json=other).status_code,403)
            self.owner.post("/team/remove",json={"uid":self.uid}).raise_for_status()
            self.owner.post("/team/invite",json=other).raise_for_status()

    def test_permissions_rest_mcp_and_removal(self):
        self.join("editor")
        body = dict(name="UI",library="none",styling="css")
        sid = self.member.post("/systems",json=body).json()["id"]
        self.assertEqual(self.member.delete("/systems/"+sid).status_code,403)
        self.assertEqual(self.member.post("/team/workspace",json=dict(name="New")).status_code,403)
        token = self.member.post("/auth/token",json={"scopes":["draft:write"]}).json()["token"]
        msg = dict(jsonrpc="2.0",id=1,method="tools/call",params=dict(name="save_system",arguments=body))
        self.assertEqual(self.owner.post("/team/role",json=dict(uid=self.uid,role="viewer")).status_code,200)
        self.assertEqual(self.member.get("/systems").json()[0]["id"],sid)
        self.assertEqual(self.member.post("/systems",json=body).status_code,403)
        self.assertTrue(self.member.post("/mcp",headers={"Authorization":"Bearer "+token},json=msg).json()["result"]["isError"])
        other = self.owner.post("/team/workspace",json=dict(name="Other")).json()["id"]
        self.assertEqual(self.member.get("/systems",headers={"x-folio-workspace":other}).status_code,403)
        self.assertEqual(self.owner.post("/team/remove",json=dict(uid=self.uid)).status_code,200)
        self.assertEqual(self.member.get("/systems").status_code,403)
        self.assertEqual(self.member.post("/mcp",headers={"Authorization":"Bearer "+token},json=msg).status_code,401)

    def test_admin_invites_roles_and_removal(self):
        wid = self.join("admin")
        guest = self.register("guest")
        guest_id = guest.get("/auth/me").json()["id"]
        owner_id = self.owner.get("/auth/me").json()["id"]
        admin = self.member
        self.assertEqual(admin.post("/team/workspace", json={"name":"Sibling"}).status_code, 403)
        self.assertEqual(admin.post("/team/remove", json={"uid":owner_id}).status_code, 403)
        self.assertEqual(admin.post("/team/invite", json={"email":"invalid@host","role":"viewer"}).status_code, 400)
        invite = {"email":"guest@example.org", "role":"viewer"}
        self.assertEqual(admin.post("/team/invite", json=dict(invite, role="admin")).status_code, 403)
        old = admin.post("/team/invite", json=invite).json()
        current = admin.post("/team/invite", json=invite).json()
        self.assertEqual(guest.post("/team/accept", json=old).status_code, 400)
        self.assertEqual(guest.post("/team/accept", json=current).json()["id"], wid)
        guest.headers["x-folio-workspace"] = wid
        self.assertEqual(admin.post("/team/role", json=dict(uid=guest_id, role="admin")).status_code, 403)
        self.assertEqual(admin.post("/team/role", json=dict(uid=guest_id, role="editor")).status_code, 200)
        system = guest.post("/systems", json=dict(name="Example",library="none",styling="css")).json()
        self.assertEqual(admin.delete("/systems/"+system["id"]).status_code, 200)
        self.assertEqual(admin.post("/team/remove",json={"uid":guest_id}).status_code, 200)
        pending = admin.post("/team/invite", json=invite).json()
        self.assertIn("code", pending)
        self.assertEqual(self.owner.post("/team/remove",json={"uid":self.uid}).status_code, 200)
        self.assertEqual(guest.post("/team/accept",json=pending).status_code, 400)
        self.assertEqual(admin.get("/auth/me").json()["active"]["id"], self.uid)

    def test_discovery_switching_and_workspace_boundaries(self):
        wid = self.join("editor")
        file = "src/Panel.tsx"
        batch = dict(name="Atlas", components=[dict(id=file+"#Panel",name="Panel",
                     file=file,line=1,exports=[dict(file=file,name="Panel")],uses=2)])
        imported = self.member.post("/sources/import",json=batch)
        self.assertEqual(imported.status_code,200,imported.text)
        sid = imported.json()["systemId"]
        sibling = self.owner.post("/team/workspace",json={"name":"Sibling"}).json()["id"]
        personal = self.owner.get("/auth/me").json()["id"]
        for target in (sibling,personal):
            headers = {"x-folio-workspace":target}
            self.assertEqual(self.owner.get("/systems/"+sid, headers=headers).status_code,404)
            self.assertNotIn(sid,self.owner.get("/workspace",headers=headers).text)
            self.assertEqual(self.owner.get("/workspace/search?q=Panel",headers=headers).json(),[])
            self.assertEqual(self.owner.post("/sources/import",headers=headers,
                             json=dict(systemId=sid,components=batch["components"])).status_code,409)
        self.assertIn(sid,self.owner.get("/workspace/search?q=Panel").text)
        self.assertEqual(self.owner.post("/team/role",json=dict(uid=self.uid,role="viewer")).status_code,200)
        self.assertEqual(self.member.post("/sources/import",json=batch).status_code,403)
        self.assertEqual(self.member.get("/systems/"+sid).json()["records"][0]["name"],"Panel")

    def test_company_signup(self):
        client = TestClient(main.app)
        data = dict(fullName="Company Owner",username="company",email="company@example.org", password="example-password", company=" ", workspace="Product")
        self.assertEqual(client.post("/auth/register", json=data).status_code, 400)
        data["company"] = "Acme"
        wid = client.post("/auth/register", json=data).json()["workspaceId"]
        profile = client.get("/auth/me", headers={"x-folio-workspace":wid}).json()
        self.assertEqual(len(profile["workspaces"]), 2)
        self.assertEqual(profile["active"]["role"], "owner")
        self.assertEqual(profile["active"]["name"], "Product")
        self.assertEqual(profile["active"]["organization"], "Acme")

    def test_generation_actor(self):
        self.join("editor")
        with patch.object(ai,"generate",return_value=ai.builtin_generate("component","Make a primary button","",None,None)) as generate:
            self.member.post("/design",json=dict(brief="Make a Button",kind="component"))
            self.assertEqual(generate.call_args.kwargs["user_id"],self.uid)

    def test_provider_boundary(self):
        self.join("editor")
        data = dict(provider="openai",model="test",apiKey="test-credential")
        result = self.member.put("/ai/settings",json=data)
        self.assertEqual(result.status_code,200)
        self.assertNotIn(data["apiKey"],result.text)
        self.assertNotIn("apiKey",store.get_ai_settings(self.uid))
        self.assertEqual(self.member.put("/ai/settings",json=dict(provider="gemini")).status_code,400)
        self.assertEqual(self.member.put("/ai/settings",json=dict(provider="openai",model="changed")).status_code,200)
        self.assertIsNone(store.get_ai_settings(self.owner.get("/auth/me").json()["id"]))
        self.assertEqual(ai.resolve_provider(self.uid),("openai","changed","test-credential"))

    def test_legacy_migration(self):
        with store.connect() as db:
            db.execute("DROP TABLE registry_receipts")
            db.execute("DROP TABLE systems")
            db.execute("""CREATE TABLE systems(id TEXT PRIMARY KEY, owner_id TEXT REFERENCES users(id),
                name TEXT,library TEXT,styling TEXT,tokens TEXT,created_at TEXT,updated_at TEXT)""")
            db.execute("INSERT INTO systems VALUES('s',?,'UI','none','css','{}','a','b')",(self.uid,))
            db.execute("INSERT INTO records VALUES('r','s','component','Button','','{}','a','b',NULL)")
            db.execute("ALTER TABLE ai_settings DROP COLUMN hint")
            db.execute("ALTER TABLE ai_settings DROP COLUMN version")
            db.execute("INSERT INTO ai_settings VALUES(?,'openai','model','legacy-value','a')",(self.uid,))
        store.init()
        store.init()
        self.assertEqual(store.get_record("r",self.uid)["name"],"Button")
        self.assertEqual(store.get_ai_settings(self.uid,decrypt=True)["apiKey"],"legacy-value")
        with store.connect() as db:
            value = db.execute("SELECT api_key FROM ai_settings").fetchone()[0]
            self.assertNotIn("legacy-value",value)
            with self.assertRaises(vault.VaultError):
                vault.reveal(self.uid,"gemini",value)
            with self.assertRaises(vault.VaultError):
                vault.reveal("other","openai",value)
        with patch.dict(os.environ,FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode()):
            with self.assertRaises(vault.VaultError):
                store.init()

    @patch.object(google_login.id_token,"verify_oauth2_token")
    @patch.object(google_login.requests,"post")
    def test_google(self,exchange,verify):
        exchange.return_value.json.return_value = {"id_token":"example"}
        client = TestClient(main.app,follow_redirects=False)

        def callback(email, nonce=True, setup=None):
            params = parse_qs(urlsplit(client.post("/auth/google/start",json=setup).json()["url"]).query)
            self.assertEqual(params["code_challenge_method"],["S256"])
            verify.return_value = dict(email=email,email_verified=True,sub="google-id",
                                       nonce=params["nonce"][0] if nonce else "incorrect")
            query = dict(state=params["state"][0],code="test")
            path = "/auth/google/callback"
            result = client.get(path,params=query)
            self.assertEqual(client.get(path,params=query).headers["location"],"/login?google=failed")
            return result.headers["location"]

        self.assertEqual(callback("member@example.org"),"/login?google=failed")
        self.assertEqual(callback("new@example.org",False),"/login?google=failed")
        self.assertEqual(callback("new@example.org"),"/onboarding")
        self.assertEqual(client.get("/auth/me").json()["email"],"new@example.org")

        destination = callback("new@example.org", setup={"company":"Sample", "workspace":"Design"})
        wid = destination.split("#")[1]
        self.assertEqual(client.get("/auth/me",headers={"x-folio-workspace":wid}).json()["active"]["name"],"Design")
        self.assertEqual(callback("new@example.org", setup={"code":"bogus"}),"/register?google=invite")

    def test_independent_roles_and_token_revocation(self):
        first = self.join("viewer")
        second = self.owner.post("/team/workspace", json={"name":"Finance"}).json()["id"]
        team = {"x-folio-workspace":second}
        self.assertNotIn(second, [s["id"] for s in self.member.get("/auth/me").json()["workspaces"]])
        self.assertEqual(self.member.post("/auth/token",headers=team).status_code,403)
        self.assertEqual(self.member.get("/workspace",headers=team).status_code,403)
        invite = self.owner.post("/team/invite",headers=team,
                                 json=dict(email="member@example.org", role="editor")).json()
        self.assertEqual(self.member.post("/team/accept",json=invite).json()["id"],second)
        body = dict(name="Finance UI",library="none",styling="css")
        sid = self.member.post("/systems",headers=team,json=body).json()["id"]
        self.assertEqual(self.member.get("/systems/"+sid).status_code,404)
        self.assertEqual(self.member.post("/systems",json=body).status_code,403)
        self.assertEqual(self.member.get("/auth/me").json()["active"]["id"],first)
        first_token = self.member.post("/auth/token",json={"scopes":["catalog:read"]}).json()["token"]
        second_token = self.member.post("/auth/token",json={"scopes":["catalog:read"]},headers=team).json()["token"]
        msg = dict(jsonrpc="2.0",id=1,method="tools/call",params=dict(name="list_systems"))
        self.assertNotIn(sid, self.member.post("/mcp",headers={**team,"Authorization":"Bearer "+first_token},json=msg).text)
        self.assertIn(sid, self.member.post("/mcp",headers={"Authorization":"Bearer "+second_token},json=msg).text)
        self.owner.post("/team/remove",json=dict(uid=self.uid))
        self.assertEqual(self.member.post("/mcp",headers={"Authorization":"Bearer "+first_token},json=msg).status_code,401)
        self.assertIn(sid, self.member.post("/mcp",headers={"Authorization":"Bearer "+second_token},json=msg).text)
        self.assertEqual(self.member.get("/systems",headers=team).json()[0]["id"],sid)
        store.init()
        self.assertEqual(self.member.get("/systems").status_code,403)

    def test_migrate_legacy_grants_once(self):
        wid = self.join("viewer")
        with store.connect() as db:
            db.execute("""CREATE TABLE memberships AS SELECT w.org,m.uid,m.role
                          FROM workspace_members m JOIN workspaces w ON w.id=m.workspace""")
            db.execute("DELETE FROM workspace_members")
            db.execute("CREATE TABLE invites(digest TEXT)")
        store.init()
        self.assertEqual(self.member.get("/auth/me").json()["active"]["role"],"viewer")
        self.assertEqual(self.owner.get("/auth/me").json()["active"]["id"],wid)
        self.assertEqual(self.owner.post("/team/remove",json=dict(uid=self.uid)).status_code,200)
        store.init()
        self.assertEqual(self.member.get("/systems").status_code,403)

    def test_signup_with_invitation_is_atomic(self):
        wid = self.join("editor")
        invite = self.owner.post("/team/invite",json={"email":"guest@example.org","role":"viewer"}).json()
        client = TestClient(main.app)
        body = dict(fullName="Guest",username="guest",email="guest@example.org",password="example-password")
        self.assertEqual(client.post("/auth/register",json={**body,"code":"expired"}).status_code,400)
        self.assertIsNone(store.user_by_email(body["email"]))
        response = client.post("/auth/register",json={**body,**invite})
        self.assertEqual(response.json()["workspaceId"],wid)
        self.assertEqual(client.get("/auth/me",headers={"x-folio-workspace":wid}).json()["active"]["role"],"viewer")

    def test_profile_and_username_login(self):
        result = self.member.patch("/auth/profile", json=dict(fullName="Zoë   Singh", username="ZOe.S"))
        self.assertEqual(result.json()["fullName"],"Zoë Singh")
        self.assertEqual(result.json()["username"],"zoe.s")
        self.assertEqual(self.owner.patch("/auth/profile",json=dict(fullName="Another",username="Zoe.S")).status_code,409)
        self.member.post("/auth/logout")
        self.assertEqual(self.member.post("/auth/login",json=dict(email="@ZOE.S",password="example-password")).status_code,200)
        self.assertEqual(self.member.get("/auth/me").json()["id"], self.uid)

    @patch("app.identity.deliver")
    @patch("app.identity.mail_enabled",return_value=True)
    @patch("app.identity.needs_verification",return_value=True)
    def test_verification_and_recovery(self, _verify, _enabled, deliver):
        client = TestClient(main.app)
        fields = dict(email="verified@example.org",fullName="Test User",username="example.user",
                      password="first long password", company="Sample")
        pending = client.post("/auth/register",json=fields)
        self.assertEqual(pending.status_code,202)
        self.assertIsNone(store.user_by_email(fields["email"]))
        pin = deliver.call_args.args[2]
        self.assertNotIn(pin,pending.text)
        fields.update(pending.json())
        self.assertEqual(client.post("/auth/register",json=dict(**fields,pin="incorrect")).status_code,400)
        fields["pin"] = pin
        self.assertEqual(client.post("/auth/register",json=fields).status_code,200)
        profile = client.get("/auth/me").json()
        self.assertEqual(profile["verified"],1)
        for key in ("fullName", "username"):
            self.assertEqual(profile[key], fields[key])
        self.assertEqual(client.post("/auth/register",json=fields).status_code,400)
        token = client.post("/auth/token",json={"scopes":["catalog:read"]}).json()["token"]
        other = TestClient(main.app)
        reset = dict(email=fields["email"])
        reset.update(other.post("/auth/recover",json=reset).json())
        reset.update(pin=deliver.call_args.args[2],password="second long password")
        deliver.reset_mock()
        deliver.side_effect = OSError("SMTP unavailable")
        with self.assertLogs("app.identity", level="ERROR"):
            self.assertEqual(other.post("/auth/recover",json=reset).status_code,200)
        deliver.assert_called_once_with(fields["email"], "password_changed", None)
        self.assertEqual(other.post("/auth/recover",json=reset).status_code,400)
        self.assertEqual(client.get("/auth/me").status_code,401)
        self.assertEqual(client.post("/mcp",headers={"Authorization":"Bearer "+token},json={}).status_code,401)
        self.assertEqual(other.post("/auth/login",json=reset).status_code,200)

        restored = other.get("/auth/me").json()
        for key in ("fullName", "username"):
            self.assertEqual(restored[key], fields[key])

    def test_legacy_profile_survives_restart_and_login(self):
        with store.connect() as db:
            db.execute("UPDATE users SET full_name='', username='user-' || id WHERE id=?", (self.uid,))
        details = dict(fullName="Example Name", username="example.name")
        self.assertEqual(self.member.patch("/auth/profile", json=details).status_code, 200)
        store.init()
        fresh = TestClient(main.app)
        login = fresh.post("/auth/login", json=dict(email=details["username"], password="example-password"))
        self.assertEqual(login.status_code, 200)
        profile = fresh.get("/auth/me").json()
        for key, value in details.items():
            self.assertEqual(profile[key], value)

    def test_invalid_registration(self):
        data = dict(fullName="A",username="user1",email="sample@example.org",password="a secure passphrase")
        for changes in ({"username":"no spaces"},{"password":"short"},{"fullName":"   "},{"email":"two@a.com,b@c.com"}):
            self.assertEqual(TestClient(main.app).post("/auth/register",json={**data,**changes}).status_code,400)

    @patch("app.identity.deliver")
    @patch("app.identity.mail_enabled",return_value=True)
    @patch("app.identity.needs_verification",return_value=True)
    def test_signup_conflict_guidance(self, _verify, _enabled, deliver):
        client = TestClient(main.app)
        fields = dict(email="new@example.org",fullName="Test",username="OWNER",password="first long password")
        result = client.post("/auth/register",json=fields)
        self.assertEqual(result.json()["field"],"username")
        deliver.assert_not_called()
        fields.update(username="new.name",email="member@example.org")
        for google in (False, True):
            if google:
                with store.connect() as db:
                    db.execute("UPDATE users SET password_hash='google' WHERE id=?", (self.uid,))
            pending = client.post("/auth/register",json=fields)
            self.assertEqual(pending.status_code,202)
            self.assertEqual(set(pending.json()), {"challenge"})
            self.assertEqual(deliver.call_args.args[1], "existing_google" if google else "existing_password")
            self.assertIsNone(deliver.call_args.args[2])
            with store.connect() as db:
                self.assertEqual(db.execute("SELECT count(*) FROM email_codes WHERE purpose='signup'").fetchone()[0],0)
            self.assertEqual(client.get("/auth/me").status_code,401)

    def test_username_lookup_and_final_uniqueness(self):
        client = TestClient(main.app)
        for value, expected in [("Owner", False), ("new.user", True)]:
            response = client.post("/auth/username", json={"username":value})
            self.assertEqual(response.json(), {"available":expected})
        self.assertEqual(client.post("/auth/username",json={"username":"x"}).status_code,400)
        self.assertEqual(client.post("/auth/username",json={"username":"abc"},
                                     headers={"sec-fetch-site":"cross-site"}).status_code,403)
        fields = dict(email="new@example.org",fullName="Test",username="new.user",password="first long password")
        self.assertEqual(client.post("/auth/register",json=fields).status_code,200)
        self.assertFalse(client.post("/auth/username",json={"username":"NEW.USER"}).json()["available"])
        fields.update(email="another@example.org",username="NEW.USER")
        self.assertEqual(client.post("/auth/register",json=fields).status_code,409)

    def test_username_limit(self):
        client = TestClient(main.app)
        for _ in range(120):
            self.assertEqual(client.post("/auth/username",json={"username":"alex"}).status_code,200)
        self.assertEqual(client.post("/auth/username",json={"username":"alex"}).status_code,429)
