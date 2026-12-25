import base64
import hashlib
import json
import os
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit

import requests
from fastapi import HTTPException
from google.auth.transport.requests import Request
from google.oauth2 import id_token

from . import store, tenancy


def origin():
    return os.getenv("FOLIO_WEB_ORIGIN", "http://127.0.0.1:3847").rstrip("/")


def config():
    client = os.getenv("GOOGLE_CLIENT_ID")
    secret = os.getenv("GOOGLE_CLIENT_SECRET")
    url = urlsplit(origin())
    if not client or not secret or (url.scheme != "https" and url.hostname not in ("localhost","127.0.0.1")):
        raise HTTPException(503, "Google sign-in is not configured for this server.")
    return client, secret, origin() + "/api/catalog/auth/google/callback"


def start(setup=None):
    client, _, redirect = config()
    state, browser, nonce, verifier = [secrets.token_urlsafe(48) for _ in range(4)]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    expiry = (datetime.now(timezone.utc)+timedelta(minutes=5)).isoformat()
    with store.connect() as db:
        db.execute("DELETE FROM challenges WHERE expires<=?", (store.now(),))
        db.execute("INSERT INTO challenges VALUES(?,?,?,?,?,?)",
                   (store.secret_hash(state),store.secret_hash(browser),nonce,verifier,expiry,json.dumps(setup)))
    return browser, "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(dict(
        client_id=client, redirect_uri=redirect, response_type="code", scope="openid email profile",
        state=state, nonce=nonce, code_challenge=challenge, code_challenge_method="S256"))


def finish(state, browser, code):
    client, secret, redirect = config()
    with store.connect() as db:
        row = db.execute("""DELETE FROM challenges WHERE state=? AND browser=? AND expires>?
                            RETURNING verifier,nonce,setup""",
                         (store.secret_hash(state),store.secret_hash(browser),store.now())).fetchone()
    if not row or not code:
        raise ValueError
    response = requests.post("https://oauth2.googleapis.com/token", timeout=10, allow_redirects=False,
                             data=dict(code=code, client_id=client, client_secret=secret,
                                       code_verifier=row['verifier'], redirect_uri=redirect,
                                       grant_type="authorization_code"))
    response.raise_for_status()
    claims = id_token.verify_oauth2_token(response.json()['id_token'], Request(), client)
    if (claims.get("nonce") != row['nonce'] or claims.get("email_verified") is not True
            or not claims.get('sub') or not claims.get('email') or claims.get('azp',client) != client):
        raise ValueError
    email = claims['email'].lower()
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        known = db.execute("SELECT uid,email FROM identities JOIN users ON uid=id WHERE subject=?",
                           (claims['sub'],)).fetchone()
        if known:
            if known["email"] != email:
                raise ValueError
            uid = known["uid"]
        else:
            if db.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                raise ValueError
            uid = store.new_id()
            db.execute("""INSERT INTO users(id,email,password_hash,created_at,full_name,username,verified)
                         VALUES(?,?,'google',?,?,?,1)""",
                       (uid,email,store.now(),str(claims.get("name") or "").strip()[:100],"user-"+uid))
            db.execute("INSERT INTO identities VALUES(?,?)",(claims['sub'],uid))
            db.execute("INSERT INTO workspaces VALUES(?,'Personal',NULL,?)",(uid,uid))
        setup = json.loads(row["setup"] or "null")
        destination = tenancy.apply_setup(db, uid, email, setup) if setup is not None else None
        return uid, destination
