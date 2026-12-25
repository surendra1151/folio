"""Account profile validation, login throttling and single-use email challenges."""
import ipaddress
import logging
import os
import re
import secrets
import smtplib
import ssl
import time
import unicodedata
from datetime import datetime, timezone
from email.message import EmailMessage

from fastapi import HTTPException

from . import store


def name(value):
    value = " ".join(value.split()) if isinstance(value, str) else ""
    if not 1 <= len(value) <= 100 or any(unicodedata.category(c) == "Cc" for c in value):
        raise HTTPException(400, "Enter your full name (up to 100 characters).")
    return value


def handle(value):
    value = value.strip().lower() if isinstance(value, str) else ""
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,29}", value):
        raise HTTPException(400, "Use 3–30 letters, numbers, dots, underscores or hyphens. Start with a letter or number.")
    return value


def password(value):
    if not isinstance(value, str) or not 8 <= len(value) <= 200 or len(set(value)) < 4:
        raise HTTPException(400, "Use 8–200 characters with at least 4 distinct characters.")
    return value


def client_limit(request, action, maximum, seconds=600):
    key = os.getenv("FOLIO_PROXY_KEY")
    if key:
        supplied = request.headers.get("x-folio-proxy-key", "")
        if len(key) < 32 or not secrets.compare_digest(key.encode(), supplied.encode()):
            raise HTTPException(503, "Trusted ingress required.")
        raw = request.headers.get("x-folio-client-ip", "")
        try:
            if "%" in raw:
                raise ValueError
            address = ipaddress.ip_address(raw)
        except ValueError:
            raise HTTPException(503, "Missing valid client address.") from None
        client = str(getattr(address, "ipv4_mapped", None) or address)
    else:
        client = request.client.host if request.client else "unknown"
    limit(f"client:{action}:{client}", maximum, seconds)


def limit(key, maximum, seconds):
    now = int(time.time())
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM auth_limits WHERE expires<=?", (now,))
        digest = store.secret_hash(key)
        count, expires = db.execute("""INSERT INTO auth_limits VALUES(?,1,?) ON CONFLICT(bucket)
                            DO UPDATE SET hits=auth_limits.hits+1 RETURNING hits, expires""", (digest, now+seconds)).fetchone()
    if count > maximum:
        raise HTTPException(429, "Too many attempts. Please try again later.", headers={"Retry-After": str(expires-now)})


def mail_enabled():
    if os.getenv("FOLIO_SMTP_USER") and not os.getenv("FOLIO_SMTP_PASSWORD"):
        return False
    return bool(os.getenv("FOLIO_SMTP_HOST") and os.getenv("FOLIO_MAIL_FROM"))


def needs_verification():
    return mail_enabled() or os.getenv("FOLIO_LOCAL_DEV") != "1"


def deliver(email, purpose, code):
    message = EmailMessage()
    message["From"] = os.environ["FOLIO_MAIL_FROM"]
    message["To"] = email
    if purpose == "password_changed":
        timestamp = datetime.now(timezone.utc).strftime("%d %B %Y at %H:%M UTC")
        message["Subject"] = "Your Folio password was changed"
        message.set_content(
            f"Your Folio password was reset on {timestamp}.\n\n"
            "We signed you out of all sessions and revoked your MCP tokens. "
            "If you made this change, sign in with your new password.\n\n"
            "If you didn’t make this change, secure your email account immediately. "
            "Then open Folio directly and select Forgot password to reset your password again. "
            "Never share your verification codes."
        )
    elif purpose == "existing_sso":
        message["Subject"] = "Sign in to your managed Folio account"
        message.set_content("Choose company SSO on the Folio login page. Your administrator can provide your workspace ID.")
    elif purpose in ("existing_google", "existing_password"):
        method = ("Choose Continue with Google using this email." if purpose == "existing_google"
                  else "Use your password or select Forgot password? to reset it.")
        message["Subject"] = "Sign in to your existing Folio account"
        message.set_content(f"You already have a Folio account. Open Folio and select Sign in. {method} "
                            "You can create or join a workspace after signing in. "
                            "If you did not request this, ignore this email.")
    else:
        action = "verify your email" if purpose != "reset" else "reset your password"
        message["Subject"] = f"Folio code to {action}"
        message.set_content(f"Use {code} to {action} within 10 minutes. Never share this code. If you did not request this, ignore this email.")
    host = os.environ["FOLIO_SMTP_HOST"]
    port = int(os.getenv("FOLIO_SMTP_PORT","465"))
    context = ssl.create_default_context()
    security = os.getenv("FOLIO_SMTP_SECURITY", "tls")
    if security == "tls":
        connection = smtplib.SMTP_SSL(host, port, context=context, timeout=10)
    elif security == "starttls":
        connection = smtplib.SMTP(host, port, timeout=10)
    else:
        raise ValueError("Unsupported SMTP encryption mode")
    with connection as smtp:
        if security == "starttls":
            smtp.starttls(context=context)
        if os.getenv("FOLIO_SMTP_USER"):
            smtp.login(os.environ["FOLIO_SMTP_USER"], os.environ["FOLIO_SMTP_PASSWORD"])
        smtp.send_message(message)


def notify_password_changed(email):
    try:
        deliver(email, "password_changed", None)
    except (OSError, ValueError, KeyError, RuntimeError):
        # The reset has committed. Keep addresses and SMTP details out of logs.
        logging.getLogger(__name__).error("Password change notification delivery failed")


def issue(email, purpose):
    if not mail_enabled():
        raise HTTPException(503, "Email delivery is not configured on this server.")
    limit("mail:"+email, 3, 600)
    limit("mail:total", 100, 600)
    challenge = secrets.token_urlsafe(32)
    row = store.user_by_email(email)
    if purpose == "reset" and (not row or row["password_hash"] in ("google", "sso")):
        return challenge
    # Keep the public response identical. Only the inbox receives login guidance.
    if purpose == "signup" and row:
        purpose = {"google":"existing_google", "sso":"existing_sso"}.get(row["password_hash"],"existing_password")
        code = None
    else:
        code = f"{secrets.randbelow(100_000_000):08d}"
        with store.connect() as db:
            db.execute("DELETE FROM email_codes WHERE expires<=?", (time.time(),))
            db.execute("INSERT INTO email_codes VALUES(?,?,?,?) ON CONFLICT(email,purpose) DO UPDATE SET digest=excluded.digest,expires=excluded.expires",
                       (email, purpose, store.secret_hash(challenge + code), time.time()+600))
    try:
        deliver(email,purpose,code)
    except (OSError, ValueError, KeyError):
        raise HTTPException(503, "Could not deliver email. Please try again later.", headers={"Retry-After": str(expires-now)}) from None
    return challenge


def consume(email, purpose, challenge, code):
    limit("verify:"+purpose+":"+email, 8, 600)
    with store.connect() as db:
        deleted = db.execute("""DELETE FROM email_codes WHERE email=? AND purpose=? AND digest=? AND expires>?""",
                             (email,purpose,store.secret_hash(challenge+code),time.time())).rowcount
    if not deleted:
        raise HTTPException(400, "Check the code or request a new one. Codes expire after 10 minutes.")
