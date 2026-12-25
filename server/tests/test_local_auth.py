import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from app import identity, local_auth


class LocalAuthTests(unittest.TestCase):
    def test_password_minimum(self):
        self.assertEqual(identity.password("abcd1234"), "abcd1234")
        with self.assertRaises(HTTPException):
            identity.password("abcd123")


    @patch.dict(os.environ, {"GOOGLE_CLIENT_ID": "existing"}, clear=True)
    def test_local_settings_are_literal_and_do_not_override_environment(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / ".env.local"
            path.write_text("GOOGLE_CLIENT_ID=ignored\nGOOGLE_CLIENT_SECRET=test=$value#only\n")
            path.chmod(0o600)
            local_auth.load(path)
            self.assertEqual(os.environ["GOOGLE_CLIENT_ID"], "existing")
            self.assertEqual(os.environ["GOOGLE_CLIENT_SECRET"], "test=$value#only")
            path.chmod(0o644)
            with self.assertRaises(RuntimeError):
                local_auth.load(path)

    @patch.dict(os.environ, dict(FOLIO_SMTP_HOST="smtp.example.org", FOLIO_MAIL_FROM="test@example.org",
                                 FOLIO_SMTP_USER="test", FOLIO_SMTP_PASSWORD="dummy"), clear=True)
    @patch("app.identity.smtplib.SMTP_SSL")
    @patch("app.identity.smtplib.SMTP")
    def test_mail_encryption(self, plain, tls):
        identity.deliver("user@example.org", "signup", "12345678")
        tls.return_value.__enter__.return_value.send_message.assert_called_once()
        plain.assert_not_called()
        os.environ.update(FOLIO_SMTP_SECURITY="starttls",FOLIO_SMTP_PORT="587")
        identity.deliver("user@example.org", "reset", "12345678")
        smtp = plain.return_value.__enter__.return_value
        self.assertEqual([c[0] for c in smtp.method_calls], ["starttls","login","send_message"])
        os.environ["FOLIO_SMTP_SECURITY"] = "none"
        with self.assertRaises(ValueError):
            identity.deliver("user@example.org", "reset", "12345678")
