import base64
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app import github_app, github_setup


class GitHubSetupTests(TestCase):
    def test_local_registration_encrypted_and_non_overwriting(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption()).decode()
        result = dict(slug="folio-test", client_id="demo", client_secret="sample-secret", pem=pem)
        with TemporaryDirectory() as root, patch.dict(os.environ, clear=True, FOLIO_LOCAL_DEV="1",
                FOLIO_MASTER_KEY=base64.b64encode(os.urandom(32)).decode()), patch.object(
                    github_app, "LOCAL_CONFIG", Path(root)/"github-app.enc"):
            self.assertFalse(github_app.configured())
            self.assertEqual(github_setup.manifest()["default_permissions"], {"actions":"read"})
            github_setup.save(result)
            self.assertTrue(github_app.configured())
            self.assertNotIn("PRIVATE KEY", github_app.LOCAL_CONFIG.read_text())
            self.assertNotIn("sample-secret", github_app.LOCAL_CONFIG.read_text())
            self.assertEqual(github_app.credentials(), result)
            self.assertEqual(len(github_app.app_token().split(".")), 3)
            with self.assertRaises(FileExistsError):
                github_setup.save(result)
