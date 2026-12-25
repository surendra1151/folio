import base64
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pyotp
from fastapi.testclient import TestClient
from app import main, store, tenancy


class MfaTests(unittest.TestCase):
    def setUp(self):
        root = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store, "DB_PATH", Path(root)/"test.db"))
        self.enterContext(patch.dict(os.environ, FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode()))
        store.init()
        self.login = dict(email="owner@example.org", password="example-password")
        self.uid = store.create_user(**self.login, verified=True)["id"]
        self.client = TestClient(main.app)
        self.sign_in()
        self.assertEqual(self.client.get("/auth/me").status_code, 200)
        with store.connect() as db:
            self.wid = tenancy.create_organization(db, self.uid, "Test")

    def sign_in(self):
        self.assertEqual(self.client.post("/auth/login", json=self.login).status_code, 200)

    def check(self, **body):
        return self.client.post("/auth/mfa", json=body)

    def enroll(self):
        self.assertEqual(self.client.get("/auth/me").status_code, 403)
        self.assertEqual(self.client.post("/auth/token").status_code, 403)
        first = self.check().json()
        self.assertTrue(first["qr"].startswith("data:image/svg+xml"))
        self.assertEqual(self.check().json(), first)
        old = self.client.cookies["folio_session"]
        code = pyotp.TOTP(first["secret"]).now()
        response = self.check(code=code)
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(store.user_from_session(old))
        self.assertEqual(self.client.get("/auth/me").status_code, 200)
        codes = response.json()["codes"]
        with store.connect() as db:
            sealed, recovery = db.execute("SELECT sealed,recovery FROM mfa_factors").fetchone()
            self.assertNotIn(first["secret"], sealed)
            self.assertNotIn(codes[0], recovery)
        return first["secret"], code, codes

    def test_replay_and_new_sign_in(self):
        secret, used, _ = self.enroll()
        self.sign_in()
        self.assertEqual(self.check().json(), {"verify": True})
        self.assertEqual(self.check(code=used).status_code, 400)
        self.assertEqual(self.client.get("/auth/me").status_code, 403)
        with store.connect() as db:
            db.execute("UPDATE mfa_factors SET last_step=last_step-1")
        self.assertTrue(self.check(code=pyotp.TOTP(secret).now()).json()["ok"])
        self.assertEqual(self.client.get("/auth/me").status_code, 200)

    def test_replacement(self):
        secret, _, codes = self.enroll()
        self.sign_in()
        other = TestClient(main.app)
        other.post("/auth/login", json=self.login)
        replacement = self.check(code=codes[0]).json()["secret"]
        self.assertNotEqual(secret, replacement)
        self.assertEqual(other.post("/auth/mfa", json={"code": codes[0]}).status_code, 400)
        self.assertEqual(self.client.get("/auth/me").status_code, 403)
        self.assertEqual(len(self.check(code=pyotp.TOTP(replacement).now()).json()["codes"]), 8)
        self.assertEqual(other.get("/auth/me").status_code, 401)

    def test_roles_timeout_and_rate(self):
        with store.connect() as db:
            db.execute("UPDATE workspace_members SET role='editor'")
        self.assertEqual(self.client.get("/auth/me").status_code, 200)
        with store.connect() as db:
            db.execute("UPDATE workspace_members SET role='admin'")
        self.assertEqual(self.client.get("/auth/me").status_code, 403)
        self.assertEqual(self.client.post("/auth/mfa", json={}, headers={"sec-fetch-site":"cross-site"}).status_code, 403)
        for _ in range(6):
            self.assertEqual(self.check(code="bad").status_code, 400)
        self.assertEqual(self.check(code="bad").status_code, 429)
        with store.connect() as db:
            db.execute("UPDATE mfa_sessions SET deadline=0")
        self.assertEqual(self.check().status_code, 401)

    def test_identity_callbacks_require_the_same_factor(self):
        self.enroll()
        for kind, target, result in (
            ("google", "app.google_login.finish", (self.uid, None)),
            ("sso", "app.directory.finish", (store.open_session(self.uid), self.wid)),
        ):
            with self.subTest(provider=kind), patch(target, return_value=result):
                response = self.client.get(f"/auth/{kind}/callback", follow_redirects=False)
                self.assertEqual(response.status_code, 303)
                self.assertEqual(self.client.get("/auth/me").status_code, 403)
                self.assertEqual(self.check().json(), {"verify": True})

    def test_pre_upgrade_session_requires_new_sign_in(self):
        older = TestClient(main.app)
        older.cookies.set("folio_session", store.open_session(self.uid))
        self.assertEqual(older.get("/auth/me").status_code, 401)
        self.assertEqual(older.post("/auth/mfa", json={}).status_code, 401)
