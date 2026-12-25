"""Read literal local auth settings for the development API only."""
import os
from pathlib import Path

CONFIG = Path(__file__).resolve().parents[1] / ".env.local"
KEYS = {
    "GITHUB_WEBHOOK_SECRET", "GITHUB_APP_SLUG", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GITHUB_PRIVATE_KEY_PATH",
    "FOLIO_WEB_ORIGIN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
    "FOLIO_SMTP_HOST", "FOLIO_SMTP_PORT", "FOLIO_SMTP_SECURITY",
    "FOLIO_SMTP_USER", "FOLIO_SMTP_PASSWORD", "FOLIO_MAIL_FROM",
}


def load(path=CONFIG):
    if not path.exists():
        return
    if path.stat().st_mode & 0o077:
        raise RuntimeError("Restrict server/.env.local permissions to 0600.")
    for index, line in enumerate(path.read_text().splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, value = line.partition("=")
        if not sep or key.strip() not in KEYS:
            raise RuntimeError(f"Unexpected auth setting at line {index} in server/.env.local")
        if value.strip():
            os.environ.setdefault(key.strip(), value.strip())


def check():
    load()
    origin = os.getenv("FOLIO_WEB_ORIGIN", "http://127.0.0.1:3847").rstrip("/")
    if origin in ("http://127.0.0.1:3847", "http://localhost:3847"):
        print("Local Google callback", origin + "/api/catalog/auth/google/callback")
    groups = {
        "Google": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
        "SMTP": ["FOLIO_SMTP_HOST", "FOLIO_MAIL_FROM", "FOLIO_SMTP_USER", "FOLIO_SMTP_PASSWORD"],
    }
    ready = True
    for title, keys in groups.items():
        missing = [k for k in keys if not os.getenv(k)]
        print(title, "missing " + ", ".join(missing) if missing else "settings present")
        ready &= not missing
    port = os.getenv("FOLIO_SMTP_PORT", "465")
    security = os.getenv("FOLIO_SMTP_SECURITY", "tls")
    if not port.isdecimal() or len(port)>5 or not 1 <= int(port) <= 65535 or security not in ("tls", "starttls"):
        print("Check SMTP port and encryption mode.")
        ready = False
    print("Configuration only. No provider contacted.")
    return 0 if ready else 1


if __name__ == "__main__":
    raise SystemExit(check())
