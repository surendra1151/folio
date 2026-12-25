"""Workspace-bound OIDC authorization code flow and managed directory identities."""
import base64
import hashlib
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import requests
from fastapi import HTTPException

from . import administration, company, google_login, security, store


def config(wid):
    path = Path(os.getenv("FOLIO_SSO_FILE") or Path(__file__).resolve().parents[1] / "data/sso.json")
    if not path.is_file() or path.stat().st_mode & 0o077:
        return None
    entry = json.loads(path.read_text()).get(wid)
    if entry and entry.get("issuer") == "https://accounts.google.com":
        entry.update(client_id=os.getenv("GOOGLE_CLIENT_ID"),client_secret=os.getenv("GOOGLE_CLIENT_SECRET"))
    if not entry or not all(entry.get(k) for k in ("issuer", "domain", "client_id", "client_secret")):
        return None
    issuer = urlsplit(entry["issuer"])
    if issuer.scheme != "https" or not issuer.hostname or issuer.username or issuer.query or issuer.fragment:
        return None
    return entry


def enabled(db, wid):
    cfg = config(wid)
    if not cfg or not db.execute("""SELECT 1 FROM workspaces w
        JOIN company_domains d ON d.org=w.org JOIN organization_plans p ON p.org=w.org
        WHERE w.id=? AND d.domain=? AND d.verified IS NOT NULL AND p.plan='Enterprise'""",
        (wid, cfg["domain"])).fetchone():
        raise HTTPException(403, "Configure an Enterprise workspace with a verified SSO domain.")
    return cfg


def settings(uid, wid, action):
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if action != "status" else "BEGIN")
        company.authorize(db, uid, wid)
        token = None
        if action == "rotate":
            enabled(db, wid)
            token = secrets.token_urlsafe(48)
            db.execute("""INSERT INTO directory_tokens VALUES(?,?,?) ON CONFLICT(workspace)
                DO UPDATE SET digest=excluded.digest,created=excluded.created""",
                (wid, store.secret_hash(token), store.now()))
        elif action == "revoke":
            db.execute("DELETE FROM directory_tokens WHERE workspace=?", (wid,))
        elif action != "status":
            raise HTTPException(400, "Unknown directory action.")
        if action != "status":
            administration.audit(db, wid, uid, "SCIM token " + action + "d", "Workspace directory")
        try:
            cfg = enabled(db, wid)
        except HTTPException:
            cfg = None
        row = db.execute("SELECT created FROM directory_tokens WHERE workspace=?", (wid,)).fetchone()
        return dict(workspace=wid, domain=cfg["domain"] if cfg else None, token=token,
                    created=row[0] if row else None, base=google_login.origin()+"/api/catalog/scim/v2",
                    callback=callback())


def callback():
    return google_login.origin() + "/api/catalog/auth/sso/callback"


def discovery(cfg):
    response = requests.get(cfg["issuer"].rstrip("/") + "/.well-known/openid-configuration",
                            timeout=8, allow_redirects=False)
    response.raise_for_status()
    data = response.json()
    if data["issuer"] != cfg["issuer"] or any(urlsplit(data[key]).scheme != "https"
            for key in ("authorization_endpoint", "token_endpoint", "jwks_uri")):
        raise ValueError
    return data


def start(wid):
    with store.connect() as db:
        cfg = enabled(db, wid)
    provider = discovery(cfg)
    state, browser, nonce, verifier = [secrets.token_urlsafe(48) for _ in range(4)]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    expiry = (datetime.now(timezone.utc)+timedelta(minutes=5)).isoformat()
    with store.connect() as db:
        db.execute("DELETE FROM directory_states WHERE expires<=?", (store.now(),))
        db.execute("INSERT INTO directory_states VALUES(?,?,?,?,?,?,?)",
                   (store.secret_hash(state), store.secret_hash(browser), wid, cfg["issuer"], nonce, verifier, expiry))
    return browser, provider["authorization_endpoint"] + "?" + urlencode(dict(
        client_id=cfg["client_id"], redirect_uri=callback(), response_type="code", scope="openid email profile",
        state=state, nonce=nonce, code_challenge=challenge, code_challenge_method="S256"))


def exchange(cfg, code, verifier):
    import jwt
    provider = discovery(cfg)
    response = requests.post(provider["token_endpoint"], data=dict(code=code, redirect_uri=callback(),
        grant_type="authorization_code", code_verifier=verifier),
        auth=(cfg["client_id"], cfg["client_secret"]), timeout=8, allow_redirects=False)
    response.raise_for_status()
    token = response.json()["id_token"]
    keys = requests.get(provider["jwks_uri"], timeout=8, allow_redirects=False)
    keys.raise_for_status()
    try:
        kid = jwt.get_unverified_header(token)["kid"]
        key = jwt.PyJWKSet.from_dict(keys.json())[kid]
        if key.key_type != "RSA" or key.public_key_use not in (None, "sig"):
            raise ValueError
        return jwt.decode(token, key.key, algorithms=["RS256"], issuer=cfg["issuer"],
                          audience=cfg["client_id"], options={"require":["exp","iat","sub","nonce"],"strict_aud":True})
    except jwt.PyJWTError as error:
        raise ValueError from error


def finish(state, browser, code, label="Unknown browser"):
    with store.connect() as db:
        row = db.execute("""DELETE FROM directory_states WHERE state=? AND browser=? AND expires>?
            RETURNING workspace,issuer,nonce,verifier""", (store.secret_hash(state), store.secret_hash(browser),
                                                         store.now())).fetchone()
    if not row or not code:
        raise ValueError
    wid = row["workspace"]
    with store.connect() as db:
        cfg = enabled(db, wid)
    if row["issuer"] != cfg["issuer"] or not browser:
        raise ValueError
    claims = exchange(cfg, code, row["verifier"])
    email = claims["email"].strip().lower()
    if (claims["nonce"] != row["nonce"] or claims.get("email_verified") is not True
            or not claims["sub"] or claims.get("azp", cfg["client_id"]) != cfg["client_id"]
            or (cfg["issuer"] == "https://accounts.google.com" and claims.get("hd") != cfg["domain"])
            or email.rsplit("@",1)[-1] != cfg["domain"]):
        raise ValueError
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if enabled(db, wid) != cfg:
            raise ValueError
        user = db.execute("""SELECT d.uid,d.subject FROM directory_users d JOIN users u ON d.uid=u.id
            JOIN workspace_members m ON m.workspace=d.workspace AND m.uid=d.uid
            WHERE d.workspace=? AND d.active=1 AND d.issuer=? AND u.email=? AND u.password_hash='sso'""",
            (wid, cfg["issuer"], email)).fetchone()
        if not user or user["subject"] not in (None, claims["sub"]):
            raise ValueError
        uid = user["uid"]
        db.execute("UPDATE directory_users SET subject=? WHERE uid=?", (claims["sub"],uid))
        raw = secrets.token_urlsafe(32)
        db.execute("INSERT INTO sessions VALUES(?,?,?)", (store.secret_hash(raw),uid,
                   (datetime.now(timezone.utc)+timedelta(hours=8)).isoformat()))
        security.attach(db, raw, uid, label, "SSO", "SSO accepted")
        administration.audit(db,wid,uid,"SSO sign-in","OpenID Connect")
        return raw, wid
