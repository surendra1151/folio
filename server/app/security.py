"""Browser session lifetime, device labels and account-private security history."""
import secrets
import time
from datetime import datetime

from fastapi import HTTPException

from . import store

IDLE = 12 * 3600
ABSOLUTE = 7 * 86400
RECENT = 15 * 60


def clock():
    return int(time.time())


def device(request):
    ua = request.headers.get("user-agent", "")[:512].lower()
    browser = next((name for key, name in (
        ("edg/", "Edge"), ("opr/", "Opera"), ("firefox/", "Firefox"), ("fxios/", "Firefox"),
        ("chrome/", "Chrome"), ("crios/", "Chrome"), ("safari/", "Safari")
    ) if key in ua), "Browser")
    system = next((name for key, name in (
        ("iphone", "iPhone"), ("ipad", "iPad"), ("android", "Android"),
        ("windows", "Windows"), ("macintosh", "macOS"), ("linux", "Linux")
    ) if key in ua), "unknown device")
    return f"{browser} on {system}"


def event(db, uid, action, label=""):
    # Use fixed event names and coarse device labels only.
    db.execute("INSERT INTO security_events VALUES(?,?,?,?,?)",
               (secrets.token_hex(16), uid, store.now(), action, label))


def attach(db, raw, uid, label, method, action):
    stamp = clock()
    db.execute("INSERT INTO session_details VALUES(?,?,?,?,?,?)",
               (store.secret_hash(raw), secrets.token_urlsafe(18), label, method, stamp, stamp))
    event(db, uid, action, label)


def expired(row, stamp):
    return (row["last_seen"] <= stamp-IDLE or row["started"] <= stamp-ABSOLUTE
            or datetime.fromisoformat(row["expires_at"]).timestamp() <= stamp)


def authenticate(raw):
    digest, stamp = store.secret_hash(raw), clock()
    with store.connect() as db:
        row = db.execute("""SELECT u.id,u.email,u.full_name AS fullName,u.username,u.verified,
            d.started,d.last_seen,d.device,s.expires_at FROM sessions s
            JOIN users u ON u.id=s.user_id JOIN session_details d ON d.digest=s.token_hash
            WHERE s.token_hash=?""", (digest,)).fetchone()
        if not row:
            return None
        if expired(row, stamp):
            if db.execute("DELETE FROM sessions WHERE token_hash=?", (digest,)).rowcount:
                event(db, row["id"], "Session expired", row["device"])
            return None
        if stamp > row["last_seen"]:
            db.execute("UPDATE session_details SET last_seen=? WHERE digest=? AND last_seen<?",
                       (stamp, digest, stamp))
        user = {k: row[k] for k in ("id", "email", "fullName", "username", "verified")}
        return user, row["started"]


def recent(request):
    if request.state.started <= clock()-RECENT:
        raise HTTPException(403, "Sign in again to confirm this change.")


def overview(uid, raw, before=None):
    digest, stamp = store.secret_hash(raw), clock()
    from .mfa import privileged
    with store.connect() as db:
        needs_factor = privileged(db, uid) or db.execute(
            "SELECT 1 FROM mfa_factors WHERE uid=?", (uid,)).fetchone()
        sessions = []
        for row in db.execute("""SELECT d.*,s.expires_at,m.verified,m.deadline FROM session_details d
                JOIN sessions s ON s.token_hash=d.digest LEFT JOIN mfa_sessions m ON m.digest=d.digest
                WHERE s.user_id=? ORDER BY d.last_seen DESC""", (uid,)):
            if expired(row, stamp):
                continue
            expires = min(row["started"]+ABSOLUTE, row["last_seen"]+IDLE,
                          int(datetime.fromisoformat(row["expires_at"]).timestamp()))
            pending = needs_factor and row["verified"] != 1
            if pending:
                if not row["deadline"] or row["deadline"] <= stamp:
                    continue
                expires = min(expires, row["deadline"])
            sessions.append(dict(id=row["public_id"], current=row["digest"] == digest,
                device=row["device"], method=row["method"] + (" · MFA pending" if pending else ""), started=row["started"],
                lastSeen=row["last_seen"], expires=expires))
        args = [uid]
        condition = ""
        if before:
            cursor = db.execute("SELECT occurred FROM security_events WHERE uid=? AND id=?", (uid,before)).fetchone()
            if not cursor:
                raise HTTPException(400, "Unknown history cursor.")
            condition = " AND (occurred,id)<(?,?)"
            args.extend([cursor[0], before])
        events = [dict(r) for r in db.execute("""SELECT id,occurred,event,device FROM security_events
            WHERE uid=?""" + condition + " ORDER BY occurred DESC,id DESC LIMIT 26", args)]
    sessions.sort(key=lambda item: not item["current"])
    return dict(sessions=sessions, events=events[:25], more=len(events)>25)


def revoke(uid, raw, target, label):
    digest = store.secret_hash(raw)
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM sessions WHERE token_hash=? AND user_id=?", (digest,uid)).fetchone():
            raise HTTPException(401, "Sign in.")
        if target == "all":
            db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            event(db, uid, "Signed out everywhere", label)
        elif target == "others":
            db.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", (uid,digest))
            event(db, uid, "Signed out other sessions", label)
        else:
            removed = db.execute("""DELETE FROM sessions WHERE user_id=? AND token_hash<>?
                AND token_hash=(SELECT digest FROM session_details WHERE public_id=?)""", (uid,digest,target))
            if not removed.rowcount:
                raise HTTPException(404, "Other session unavailable.")
            event(db, uid, "Remote session revoked", label)
