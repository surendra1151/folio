import os
import unittest
from unittest.mock import patch

from app import readiness


class HostedTests(unittest.TestCase):
    env = dict(FOLIO_ENV="staging", FOLIO_WEB_ORIGIN="https://app.example.org",
               FOLIO_MCP_URL="https://api.example.org", FOLIO_LEGACY_MCP="0",
               FOLIO_PROXY_KEY="x"*40, FOLIO_METRICS_TOKEN="y"*40,
               FOLIO_POSTGRES_DSN="host=db.example.org sslmode=verify-full",
               FOLIO_KMS_KEY="projects/demo/locations/global/keyRings/folio/cryptoKeys/test")

    def test_config_blocks_before_network(self):
        for key, bad in dict(FOLIO_ENV="prod", FOLIO_WEB_ORIGIN="http://app.example.org",
                             FOLIO_MCP_URL="https://user@host/path", FOLIO_LOCAL_DEV="1",
                             FOLIO_PROXY_KEY="short", FOLIO_METRICS_TOKEN="x"*40,
                             FOLIO_LEGACY_MCP="1", FOLIO_POSTGRES_DSN="invalid-secret",
                             FOLIO_KMS_KEY="local").items():
            with self.subTest(key=key), patch.dict(os.environ,{**self.env,key:bad},clear=True), \
                    patch.object(readiness,"database") as probe:
                with self.assertRaises(RuntimeError) as error:
                    readiness.enforce()
                self.assertNotIn("invalid-secret",str(error.exception))
                probe.assert_not_called()

    def test_dependency_failures(self):
        with patch.dict(os.environ,self.env,clear=True), patch.object(readiness,"database",return_value=True) as db, \
                patch.object(readiness.kms,"transform",side_effect=lambda data,*a,**kw:data) as key:
            readiness.enforce()
            self.assertEqual(key.call_count,2)
            key.side_effect = RuntimeError("private details")
            db.return_value = False
            with self.assertRaisesRegex(RuntimeError,"database_and_permissions, key_roundtrip"):
                readiness.enforce()
