import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from app import main, security, store


class SecurityTests(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store, "DB_PATH", Path(root)/"test.db"))
        store.init()
        self.credentials = dict(email="devices@example.org", password="example-password")
        self.uid = store.create_user(**self.credentials, verified=True)["id"]
        self.now = security.clock()
        self.client = self.sign_in()

    def sign_in(self, details=None):
        client = TestClient(main.app, headers={"user-agent":"Mozilla Macintosh Chrome/135.0 Safari/605 private-suffix"})
        client.post("/auth/login", json=details or self.credentials).raise_for_status()
        return client

    def overview(self):
        return self.client.get("/auth/security").json()

    def test_isolation_device_and_revoke(self):
        other = self.sign_in()
        details = dict(email="other@example.org",password="other-password")
        store.create_user(**details,verified=True)
        stranger = self.sign_in(details)
        devices = self.overview()["sessions"]
        self.assertEqual(len(devices), 2)
        self.assertTrue(devices[0]["current"])
        self.assertEqual(devices[1]["device"], "Chrome on macOS")
        self.assertLessEqual(devices[0]["expires"], security.clock()+security.IDLE)
        url = "/auth/sessions/" + devices[1]["id"]
        self.assertEqual(stranger.delete(url).status_code,404)
        self.assertEqual(self.client.delete(url,headers={"sec-fetch-site":"cross-site"}).status_code,403)
        self.assertEqual(other.get("/auth/me").status_code,200)
        self.assertEqual(self.client.delete(url).status_code,200)
        self.assertEqual(other.get("/auth/me").status_code,401)
        self.assertEqual(len(self.overview()["sessions"]),1)
        self.assertEqual(self.overview()["events"][0]["event"],"Remote session revoked")
        self.assertNotIn("revoked", stranger.get("/auth/security").text)

    def test_bulk_and_logout(self):
        others = [self.sign_in() for _ in range(2)]
        self.client.delete("/auth/sessions/others").raise_for_status()
        for client in others:
            self.assertEqual(client.get("/auth/me").status_code,401)
        client = self.sign_in()
        self.client.delete("/auth/sessions/all").raise_for_status()
        self.assertNotIn("folio_session",self.client.cookies)
        self.assertEqual(client.get("/auth/security").status_code,401)
        self.client = self.sign_in()
        self.client.post("/auth/logout").raise_for_status()
        self.assertEqual(self.client.get("/auth/me").status_code,401)

    def test_timeouts_and_recent_sign_in(self):
        with patch.object(security,"clock",return_value=self.now+security.RECENT+3):
            self.assertEqual(self.client.post("/auth/token").status_code,403)
            self.assertEqual(self.client.delete("/auth/sessions/all").status_code,403)
            self.assertEqual(self.client.get("/auth/security").status_code,200)
        with patch.object(security,"clock",return_value=self.now+security.IDLE+security.RECENT+4):
            self.assertEqual(self.client.get("/auth/me").status_code,401)
        self.client = self.sign_in()
        with store.connect() as db:
            db.execute("UPDATE session_details SET started=?", (security.clock()-security.ABSOLUTE,))
        self.assertEqual(self.client.get("/auth/me").status_code,401)

    def test_history_redaction_and_pagination(self):
        raw = self.client.cookies["folio_session"]
        failed = dict(self.credentials,password="do-not-record")
        self.assertEqual(TestClient(main.app).post("/auth/login",json=failed).status_code,401)
        with store.connect() as db:
            for _ in range(27):
                security.event(db,self.uid,"Signed out")
        history = self.overview()
        self.assertEqual(len(history["events"]),25)
        self.assertTrue(history["more"])
        response = self.client.get("/auth/security",params={"before":history["events"][-1]["id"]})
        self.assertIn("Password sign-in failed",response.text)
        self.assertFalse(response.json()["more"])
        for secret in (raw,store.secret_hash(raw),"private-suffix","do-not-record",self.credentials["email"]):
            self.assertNotIn(secret,response.text+str(history))
        self.assertIn("no-store",response.headers["cache-control"])

    def test_pending_factor_display_and_sensitive_operations(self):
        first = self.client.cookies["folio_session"]
        with store.connect() as db:
            from app import tenancy
            tenancy.create_organization(db, self.uid, "Company")
            db.execute("UPDATE mfa_sessions SET verified=1 WHERE digest=?", (store.secret_hash(first),))
        other = self.sign_in()
        self.assertEqual(other.get("/auth/security").status_code,403)
        devices = self.overview()["sessions"]
        self.assertIn("MFA pending", devices[1]["method"])
        self.assertLessEqual(devices[1]["expires"],security.clock()+600)
        with patch.object(security,"clock",return_value=self.now+security.RECENT+5):
            self.assertEqual(len(self.overview()["sessions"]),1)
            self.assertEqual(self.client.post("/team/invite",json={}).status_code,403)
            self.assertEqual(self.client.put("/ai/settings",json={}).status_code,403)
            self.assertEqual(self.client.post("/auth/consent",json={}).status_code,403)
