import base64
import hashlib
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi.testclient import TestClient

from app import backup, kms, store, vault, watchdog
from app.main import app


class Hardening(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode())
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("FOLIO_KMS_KEY", None)

    def test_password_formats(self):
        salt = os.urandom(16)
        for prefix, rounds in [("", 200000), ("v2$", 600000)]:
            digest = hashlib.pbkdf2_hmac("sha256", b"example", salt, rounds)
            old = prefix + salt.hex() + "$" + digest.hex()
            self.assertTrue(store.verify_password("example", old))
            self.assertTrue(store.needs_rehash(old))
        new = store.hash_password("example")
        self.assertFalse(store.needs_rehash(new))
        self.assertTrue(store.verify_password("example", new))
        self.assertFalse(store.verify_password("wrong", new))

    def test_managed_rewrap(self):
        cloud = AESGCM(os.urandom(32))

        def transform(data, aad, decrypt=False):
            if decrypt:
                return cloud.decrypt(data[:12], data[12:], aad)
            nonce = os.urandom(12)
            return nonce + cloud.encrypt(nonce, data, aad)

        local = vault.seal("user", "test", "example")
        os.environ["FOLIO_KMS_KEY"] = "fixture"
        with patch.object(kms, "transform", transform):
            wrapped = vault.rewrap("user", "test", local)
            self.assertEqual(local.split(".")[-1], wrapped.split(".")[-1])
            self.assertEqual(vault.rewrap("user", "test", wrapped), wrapped)
            self.assertEqual(vault.reveal("user", "test", wrapped), "example")
            with self.assertRaises(vault.VaultError):
                vault.reveal("other", "test", wrapped)
        with self.assertRaises(vault.VaultError):
            vault.seal("user", "test", "example")

    def test_retention_and_verification(self):
        raw = b"PGDMP example"
        with tempfile.TemporaryDirectory() as folder, patch.object(backup, "dump", return_value=raw), patch.object(backup, "pg") as pg:
            root = Path(folder)
            for day in range(1, 15):
                (root / f"folio-202401{day:02d}T000000Z.pgenc").touch()
            pg.side_effect = ValueError
            with self.assertRaises(ValueError):
                backup.create(root, True)
            self.assertEqual(len(backup.archives(root)), 14)
            pg.side_effect = None
            path = backup.create(root, True)
            self.assertEqual(len(backup.archives(root)), 14)
            self.assertIsNone(backup.create(root))
            self.assertEqual(backup.verified(path), raw)
            data = path.read_bytes()
            with self.assertRaises(InvalidTag):
                backup.decrypt(data[:-1] + bytes([data[-1] ^ 1]))
            os.environ["FOLIO_MASTER_KEY"] = base64.b64encode(os.urandom(32)).decode()
            with self.assertRaises(vault.VaultError):
                backup.decrypt(data)

    def test_monitoring(self):
        client = TestClient(app)
        key = os.urandom(32).hex()
        os.environ["FOLIO_METRICS_TOKEN"] = key
        self.assertEqual(client.get("/metrics").status_code, 404)
        response = client.get("/metrics", headers={"Authorization": "Bearer " + key})
        self.assertIn("folio_uptime_seconds", response.text)
        self.assertNotIn(key, response.text)
        self.assertNotIn("/metrics", response.text)
        with patch.object(backup, "create", side_effect=OSError), patch.object(watchdog.requests, "Session", side_effect=OSError):
            self.assertEqual(watchdog.check()["alerts"], ["backup_failed", "api_unavailable"])

    def test_mcp_migration_and_rotation(self):
        from app import key_admin
        os.environ.pop("FOLIO_LOCAL_DEV", None)
        with tempfile.TemporaryDirectory() as folder, patch.object(store, "DB_PATH", Path(folder)/"test.db"):
            store.init()
            uid = store.create_user("test@folio.test", "password123")["id"]
            with patch("app.plans.require_feature"):
                token = store.issue_mcp_token(uid)
            with store.connect() as db:
                db.execute("UPDATE mcp_tokens SET token_value=?", (token,))
                self.assertEqual(key_admin.migrate_tokens(db), 1)
                self.assertEqual(key_admin.migrate_tokens(db), 0)
                self.assertTrue(db.execute("SELECT token_value FROM mcp_tokens").fetchone()[0].startswith("local."))
            with patch.dict(os.environ, FOLIO_KMS_KEY="fixture"), patch.object(kms, "transform", side_effect=lambda data, aad, **kw: data):
                self.assertEqual(key_admin.rotate(), 1)
                self.assertEqual(key_admin.rotate(True), 1)
                self.assertEqual(key_admin.rotate(True), 0)
                self.assertEqual(store.mcp_token_status(uid)["token"], token)
            store.revoke_mcp_token(uid)
            with store.connect() as db:
                self.assertIsNone(db.execute("SELECT token_value FROM mcp_tokens").fetchone()[0])
