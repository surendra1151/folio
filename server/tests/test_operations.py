import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from app import main, operations, store


class OperationsTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(directory) / "test.db"
        self.enterContext(patch.object(store, "DB_PATH", self.path))
        self.client = TestClient(main.app)

    def test_unavailable(self):
        self.assertEqual(self.client.get("/health").status_code, 200)
        self.assertEqual(self.client.get("/ready").status_code, 503)
        self.assertFalse(self.path.exists())
        self.path.write_bytes(b"invalid")
        response = self.client.get("/ready")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"ok": False})

    def test_restore_does_not_modify_source(self):
        store.init()
        original = self.path.read_bytes()
        self.assertEqual(self.client.get("/ready").status_code, 200)
        self.assertGreater(operations.restore_drill()["tables"], 0)
        self.assertEqual(self.path.read_bytes(), original)

    def test_orphan_fails_drill(self):
        store.init()
        with store.connect() as db:
            db.execute("PRAGMA foreign_keys=OFF")
            db.execute("INSERT INTO sessions VALUES('test','absent','expired')")
        with self.assertRaisesRegex(ValueError, "foreign keys"):
            operations.restore_drill()
