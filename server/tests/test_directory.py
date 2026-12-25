import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
from app import main, store, directory

BASE = "/scim/v2/Users"


class DirectoryTests(unittest.TestCase):
    def setUp(self):
        from verified_session import verified_session
        self.enterContext(patch("app.mfa.start", verified_session))
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store,"DB_PATH",Path(root)/"test.db"))
        self.enterContext(patch("app.identity.needs_verification",return_value=False))
        self.cfg = dict(issuer="https://accounts.google.com",domain="example.org",client_id="client",client_secret="test")
        self.enterContext(patch.object(directory,"config",return_value=self.cfg))
        store.init()
        self.owner = TestClient(main.app)
        self.owner.post("/auth/register",json=dict(email="owner@example.org",username="owner",
            fullName="Owner",password="test-only password")).raise_for_status()
        self.wid = self.owner.post("/team/organization",json=dict(name="First")).json()["id"]
        self.owner.headers["x-folio-workspace"] = self.wid
        self.assertEqual(self.owner.post("/directory/rotate").status_code,403)
        with store.connect() as db:
            org = db.execute("SELECT org FROM workspaces WHERE id=?",(self.wid,)).fetchone()[0]
            db.execute("INSERT INTO organization_plans VALUES(?,'Enterprise')",(org,))
            db.execute("INSERT INTO company_domains VALUES(?,?,'challenge','expiry','verified')",(org,"example.org"))
        self.scim = TestClient(main.app)
        self.scim.headers["authorization"]="Bearer "+self.owner.post("/directory/rotate").json()["token"]
        self.user = dict(userName="new@example.org",displayName="Test",externalId="123")
        created = self.scim.post(BASE,json=self.user)
        self.assertEqual(created.status_code,201,created.text)
        self.path = BASE+"/"+created.json()["id"]

    def test_scope(self):
        self.assertEqual(self.scim.post(BASE,json={"userName":"owner@example.org"}).status_code,409)
        self.assertEqual(self.scim.post(BASE,json={"userName":"person@other.org"}).status_code,400)
        self.assertEqual(self.scim.get(BASE,params={"filter":'userName eq "NEW@example.org"'}).json()["totalResults"],1)
        self.assertEqual(self.scim.get(BASE,params={"count":0}).json()["Resources"],[])
        self.assertEqual(self.scim.put(self.path,json={**self.user,"displayName":"Changed"}).json()["displayName"],"Changed")
        self.assertEqual(self.scim.delete(self.path).status_code,204)
        self.assertEqual(self.scim.get(self.path).status_code,404)
        self.owner.post("/directory/rotate").raise_for_status()
        self.assertEqual(self.scim.get(BASE).status_code,401)

    def login(self, domain="example.org", sub="123"):
        client = TestClient(main.app,follow_redirects=False)
        with patch.object(directory,"discovery",return_value={"authorization_endpoint":"https://example.org/login"}):
            data=client.post("/auth/sso/start",json={"workspace":self.wid}).json()
        params=parse_qs(urlsplit(data["url"]).query)
        claims=dict(nonce=params["nonce"][0],sub=sub,hd=domain,email="new@example.org",email_verified=True)
        with patch.object(directory,"exchange",return_value=claims):
            url="/auth/sso/callback?state="+params["state"][0]+"&code=test"
            result=client.get(url)
            self.assertEqual(client.get(url).headers["location"],"/login?sso=failed")
        return client,result.headers["location"]

    def test_lifecycle(self):
        self.assertEqual(self.login(None)[1],"/login?sso=failed")
        client,location=self.login()
        self.assertEqual(location,"/onboarding#"+self.wid)
        self.assertEqual(self.login(sub="other")[1],"/login?sso=failed")
        client.headers["x-folio-workspace"]=self.wid
        self.assertEqual(client.get("/auth/me").json()["active"]["role"],"viewer")
        self.assertEqual(client.post("/directory/rotate").status_code,403)
        for active in (False,True):
            result=self.scim.patch(self.path,json={"Operations":[dict(op="Replace",path="active",value=active)]})
            self.assertEqual(result.json()["active"],active)
            self.assertEqual(client.get("/auth/me").status_code,401)
            self.assertEqual(self.login()[1].startswith("/onboarding"),active)

    def test_signed_exchange(self):
        import time
        import jwt
        from cryptography.hazmat.primitives.asymmetric import rsa
        from unittest.mock import Mock
        key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        public=jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key(),as_dict=True)
        keys=Mock()
        keys.json.return_value={"keys":[dict(public,kid="local",use="sig",alg="RS256")]}
        endpoints={"token_endpoint":"https://example.org/token","jwks_uri":"https://example.org/keys"}
        with patch.object(directory,"discovery",return_value=endpoints), patch.object(directory.requests,"get",return_value=keys), patch.object(directory.requests,"post") as post:
            for aud in ("client","other"):
                payload=dict(sub="123",iat=int(time.time()),exp=int(time.time())+90,
                             nonce="test",aud=aud,iss=self.cfg["issuer"])
                post.return_value.json.return_value={"id_token":jwt.encode(payload,key,algorithm="RS256",headers={"kid":"local"})}
                if aud=="client":
                    self.assertEqual(directory.exchange(self.cfg,"code","verifier")["sub"],"123")
                else:
                    with self.assertRaises(ValueError):
                        directory.exchange(self.cfg,"code","verifier")

    def test_group_reconciliation(self):
        from app.google_directory import reconcile
        self.cfg["group_id"]="group"
        roster=[dict(type="USER",email="member@example.org",status="ACTIVE",id="1")]
        self.assertEqual(reconcile(self.wid,"group",roster)["creates"],1)
        self.assertEqual(reconcile(self.wid,"group",roster,True)["creates"],1)
        self.assertEqual(reconcile(self.wid,"group",roster,True)["creates"],0)
        self.assertEqual(reconcile(self.wid,"group",[],True)["deactivations"],1)
        self.assertEqual(reconcile(self.wid,"group",roster,True)["reactivations"],1)
        self.assertTrue(self.scim.get(self.path).json()["active"])

    def test_sibling_isolation(self):
        sibling = self.owner.post("/team/workspace",json={"name":"Sibling"}).json()["id"]
        self.owner.headers["x-folio-workspace"]=sibling
        token=self.owner.post("/directory/rotate").json()["token"]
        other=TestClient(main.app,headers={"authorization":"Bearer "+token})
        self.assertEqual(other.get(BASE).json()["totalResults"],0)
        self.assertEqual(other.get(self.path).status_code,404)
        self.assertEqual(other.delete(self.path).status_code,404)
        self.assertTrue(self.scim.get(self.path).json()["active"])
        self.owner.post("/directory/revoke").raise_for_status()
        self.assertEqual(other.get(BASE).status_code,401)
