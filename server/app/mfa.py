"""Second factor for interactive company administrators."""
import base64
import io
import json
import re
import secrets
import time
from datetime import datetime, timezone

import pyotp
import qrcode
from qrcode.image.svg import SvgPathImage
from fastapi import HTTPException

from . import identity, security, store, vault


def privileged(db, uid):
    return bool(db.execute("""SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace
        WHERE m.uid=? AND w.org IS NOT NULL AND m.role IN ('owner','admin')""", (uid,)).fetchone())


def start(raw):
    with store.connect() as db:
        db.execute("INSERT INTO mfa_sessions(digest,deadline) VALUES(?,?)",
                   (store.secret_hash(raw), int(time.time()) + 600))


def require(uid, raw):
    with store.connect() as db:
        if not privileged(db, uid) and not db.execute("SELECT 1 FROM mfa_factors WHERE uid=?", (uid,)).fetchone():
            return
        state = db.execute("SELECT verified,deadline FROM mfa_sessions WHERE digest=?",
                           (store.secret_hash(raw),)).fetchone()
        if state and state[0] == 1:
            return
        if not state or state[1] <= time.time():
            raise HTTPException(401, "Sign in.")
        raise HTTPException(403, "MFA required.")


def setup(uid, email, sealed):
    secret = vault.reveal(uid, "totp", sealed)
    uri = pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name="Folio")
    image = io.BytesIO()
    qrcode.make(uri, image_factory=SvgPathImage).save(image)
    return {"secret": secret, "qr": "data:image/svg+xml;base64," + base64.b64encode(image.getvalue()).decode()}


def challenge(user, raw, code):
    uid, digest = user["id"], store.secret_hash(raw)
    if code is not None:
        identity.limit("mfa:" + uid, 6, 300)
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        state = db.execute("""SELECT verified,deadline,pending,expires_at,device,method FROM mfa_sessions
            JOIN sessions ON token_hash=mfa_sessions.digest JOIN session_details d ON d.digest=token_hash WHERE mfa_sessions.digest=? AND user_id=? AND expires_at>?""",
            (digest, uid, store.now())).fetchone()
        now = int(time.time())
        if state and state[0] == 1:
            return {"ok": True}, None, None
        if not state or state[1] <= now:
            raise HTTPException(401, "Sign in.")
        factor = db.execute("SELECT sealed,last_step,recovery FROM mfa_factors WHERE uid=?", (uid,)).fetchone()
        enrolling = not factor or state[0] == 2
        if not factor and not privileged(db, uid):
            raise HTTPException(403, "Enrollment unavailable.")
        sealed = state[2] if enrolling else factor[0]
        if code is None:
            if not enrolling:
                return {"verify": True}, None, None
            if not sealed:
                sealed = vault.seal(uid, "totp", pyotp.random_base32())
                db.execute("UPDATE mfa_sessions SET pending=? WHERE digest=?", (sealed, digest))
            return setup(uid, user["email"], sealed), None, None

        if not enrolling and len(code) == 20:
            hashes = json.loads(factor[2])
            match = store.secret_hash(code.lower())
            if match not in hashes:
                raise HTTPException(400, "Invalid recovery code.")
            hashes.remove(match)
            security.event(db, uid, "Recovery code used", state[4])
            db.execute("UPDATE mfa_factors SET recovery=? WHERE uid=?", (json.dumps(hashes), uid))
            sealed = vault.seal(uid, "totp", pyotp.random_base32())
            db.execute("UPDATE mfa_sessions SET pending=?,verified=2 WHERE digest=?", (sealed, digest))
            return setup(uid, user["email"], sealed), None, None

        if not sealed or not re.fullmatch("[0-9]{6}", code):
            raise HTTPException(400, "Enter a six-digit code.")
        otp = pyotp.TOTP(vault.reveal(uid, "totp", sealed))
        step = next((n for n in (now//30, now//30-1, now//30+1)
                     if secrets.compare_digest(otp.at(n*30), code)), None)
        if step is None or (not enrolling and step <= factor[1]):
            raise HTTPException(400, "Invalid or already used code. Try the next code.")
        result = {"ok": True}
        if enrolling:
            codes = [secrets.token_hex(10) for _ in range(8)]
            db.execute("""INSERT INTO mfa_factors VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET
                sealed=excluded.sealed,last_step=excluded.last_step,recovery=excluded.recovery""",
                (uid, sealed, step, json.dumps([store.secret_hash(c) for c in codes])))
            db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            result["codes"] = codes
        else:
            db.execute("UPDATE mfa_factors SET last_step=? WHERE uid=?", (step, uid))
            db.execute("DELETE FROM sessions WHERE token_hash=?", (digest,))
        new = secrets.token_urlsafe(32)
        expires = min(datetime.fromisoformat(state[3]).timestamp(), now + 28800)
        db.execute("INSERT INTO sessions VALUES(?,?,?)", (store.secret_hash(new), uid,
                   datetime.fromtimestamp(expires, timezone.utc).isoformat()))
        action = "Authenticator verified"
        if enrolling:
            action = "Authenticator replaced" if factor else "Authenticator enrolled"
        security.attach(db, new, uid, state[4], state[5] + " + MFA", action)
        db.execute("INSERT INTO mfa_sessions(digest,deadline,verified) VALUES(?,?,1)",
                   (store.secret_hash(new), int(expires)))
        db.execute("DELETE FROM auth_limits WHERE bucket=?", (store.secret_hash("mfa:"+uid),))
        return result, new, int(expires-now)
