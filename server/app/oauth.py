"""Workspace grants for public MCP clients. Authorization code flow via OAuthLib."""
import json
import os
import re
import secrets
import time
from types import SimpleNamespace
from urllib.parse import parse_qsl, urlencode, urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from oauthlib.common import Request as OAuthRequest, add_params_to_uri
from oauthlib.oauth2 import AuthorizationCodeGrant, BearerToken, RequestValidator, OAuth2Error

from . import administration, google_login, identity, plans, security, store, tenancy

router = APIRouter()
PUBLIC = os.getenv("FOLIO_MCP_URL", "http://127.0.0.1:3848").rstrip("/")
RESOURCE = PUBLIC + "/mcp"
SCOPES = ("catalog:read", "draft:write", "generate")
PRIVATE = {"Cache-Control": "no-store", "Pragma": "no-cache", "Referrer-Policy": "no-referrer"}
LIFETIME = 3600


def now():
    return int(time.time())


def nonce():
    return secrets.token_urlsafe(32)


def error(kind="invalid_request"):
    return JSONResponse({"error": kind}, status_code=400, headers=PRIVATE)


def allowed_uri(uri):
    if not isinstance(uri, str) or len(uri) > 1024 or not re.fullmatch(r"[a-zA-Z0-9./:_~-]+", uri):
        return False
    try:
        parsed = urlsplit(uri)
        if parsed.scheme == "https":
            return uri in os.getenv("FOLIO_MCP_REDIRECTS", "").split(",") and bool(parsed.hostname)
        return (parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost")
                and parsed.port and parsed.netloc == f"{parsed.hostname}:{parsed.port}")
    except ValueError:
        return False


@router.get("/.well-known/oauth-protected-resource/mcp")
@router.get("/.well-known/oauth-protected-resource")
def resource():
    return dict(resource=RESOURCE, authorization_servers=[PUBLIC], scopes_supported=SCOPES,
                bearer_methods_supported=["header"])


@router.get("/.well-known/oauth-authorization-server")
def metadata():
    return dict(issuer=PUBLIC, authorization_endpoint=PUBLIC+"/oauth/authorize",
                token_endpoint=PUBLIC+"/oauth/token", registration_endpoint=PUBLIC+"/oauth/register",
                revocation_endpoint=PUBLIC+"/oauth/revoke", response_types_supported=["code"],
                grant_types_supported=["authorization_code"], token_endpoint_auth_methods_supported=["none"],
                revocation_endpoint_auth_methods_supported=["none"], code_challenge_methods_supported=["S256"],
                scopes_supported=SCOPES)


@router.post("/oauth/register")
def register(request: Request, body: dict):
    identity.client_limit(request, "mcp-register", 30)
    uris = body.get("redirect_uris")
    label = body.get("client_name", "MCP client")
    if not isinstance(uris, list) or not 1 <= len(uris) <= 8 or not all(map(allowed_uri, uris)):
        return error("invalid_redirect_uri")
    if (not isinstance(label, str) or not re.fullmatch(r"[\w .()+-]{1,80}", label) or not label.strip()
            or body.get("token_endpoint_auth_method", "none") != "none"):
        return error("invalid_client_metadata")
    cid = nonce()
    with store.connect() as db:
        db.execute("INSERT INTO oauth_clients VALUES(?,?,?,?)", (cid, label, json.dumps(uris), now()))
    return JSONResponse(dict(client_id=cid, client_name=label, redirect_uris=uris,
                        grant_types=["authorization_code"], response_types=["code"],
                        token_endpoint_auth_method="none"), status_code=201, headers=PRIVATE)


def grant(db, uid, wid, label, scopes, *, client=None, redirect=None, challenge=None, code=None):
    space = tenancy.resolve(db, uid, wid)
    plans.require_feature(db, wid, "mcp")
    if space["role"] == "viewer" and set(scopes) - {SCOPES[0]}:
        raise HTTPException(403, "Viewers can only read the catalog.")
    token = None if code else nonce()
    gid = nonce()
    db.execute("""INSERT INTO oauth_grants
        (id,uid,workspace,client,label,scopes,audience,redirect,challenge,code_hash,access_hash,created,expires)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (gid, uid, wid, client, label, " ".join(scopes), RESOURCE, redirect, challenge,
         store.secret_hash(code) if code else None, store.secret_hash(token) if token else None,
         now(), now() + (90 if code else LIFETIME)))
    security.event(db, uid, "MCP access approved · " + " ".join(scopes))
    administration.audit(db, wid, uid, "MCP connection approved", label + " · " + " ".join(scopes))
    return token


class Validator(RequestValidator):
    def __init__(self, db, uid=None, workspace=None):
        self.db, self.uid, self.workspace = db, uid, workspace

    def validate_client_id(self, client_id, request):
        row = self.db.execute("SELECT label,redirects FROM oauth_clients WHERE id=?", (client_id,)).fetchone()
        if row:
            request.client = SimpleNamespace(client_id=client_id, label=row[0], redirects=json.loads(row[1]))
        return bool(row)

    authenticate_client_id = validate_client_id

    def client_authentication_required(self, request):
        return False

    def validate_redirect_uri(self, client_id, redirect_uri, request):
        return allowed_uri(redirect_uri) and redirect_uri in request.client.redirects

    def validate_response_type(self, client_id, response_type, client, request):
        return response_type == "code"

    def is_pkce_required(self, client_id, request):
        return True

    def validate_scopes(self, client_id, scopes, client, request):
        return bool(scopes) and set(scopes) <= set(SCOPES)

    def save_authorization_code(self, client_id, code, request):
        grant(self.db, self.uid, self.workspace, request.client.label, request.scopes,
              client=client_id, redirect=request.redirect_uri, challenge=request.code_challenge, code=code["code"])

    def validate_grant_type(self, client_id, grant_type, client, request):
        return grant_type == "authorization_code"

    def validate_code(self, client_id, code, client, request):
        row = self.db.execute("""SELECT * FROM oauth_grants WHERE client=? AND code_hash=?
            AND audience=? AND expires>?""", (client_id, store.secret_hash(code), RESOURCE, now())).fetchone()
        if not row:
            return False
        self.row = row
        request.user, request.scopes = row["uid"], row["scopes"].split()
        return True

    def get_code_challenge(self, code, request):
        return self.row["challenge"]

    def get_code_challenge_method(self, code, request):
        return "S256"

    def confirm_redirect_uri(self, client_id, code, redirect_uri, client, request):
        return self.row["redirect"] == redirect_uri and allowed_uri(redirect_uri)

    def save_bearer_token(self, token, request):
        row = self.row
        tenancy.resolve(self.db, row["uid"], row["workspace"])
        plans.require_feature(self.db, row["workspace"], "mcp")
        changed = self.db.execute("""UPDATE oauth_grants SET code_hash=NULL,challenge=NULL,access_hash=?,expires=?
            WHERE id=? AND code_hash=?""", (store.secret_hash(token["access_token"]), now()+LIFETIME,
                                            row["id"], row["code_hash"])).rowcount
        if changed != 1:
            raise HTTPException(400, "Code no longer available.")

    def invalidate_authorization_code(self, client_id, code, request):
        # Consumed atomically by save_bearer_token.
        pass


def authorization(params):
    return OAuthRequest(PUBLIC+"/oauth/authorize?"+urlencode(params))


@router.get("/oauth/authorize")
def authorize(request: Request):
    identity.client_limit(request, "mcp-authorize", 60)
    p = dict(request.query_params)
    if (len(p) != len(request.query_params.multi_items()) or len(request.url.query) > 4096
            or p.get("resource") != RESOURCE or p.get("response_type") != "code"
            or not p.get("client_id") or not p.get("redirect_uri")
            or p.get("code_challenge_method") != "S256"
            or not re.fullmatch(r"[A-Za-z0-9_-]{43}", p.get("code_challenge", ""))):
        return error()
    p = {k: v for k, v in p.items() if k in ("client_id","redirect_uri","response_type","code_challenge",
                                               "code_challenge_method","state","resource","scope")}
    p["scope"] = p.get("scope") or SCOPES[0]
    if not p["scope"].split() or set(p["scope"].split()) - set(SCOPES):
        return error("invalid_scope")
    ticket = nonce()
    with store.connect() as db:
        try:
            AuthorizationCodeGrant(Validator(db)).validate_authorization_request(authorization(p))
        except OAuth2Error as exc:
            return error(exc.error)
        db.execute("DELETE FROM oauth_requests WHERE expires<=?", (now(),))
        db.execute("DELETE FROM oauth_grants WHERE expires<=?", (now(),))
        db.execute("INSERT INTO oauth_requests(digest,params,expires) VALUES(?,?,?)",
                   (store.secret_hash(ticket), json.dumps(p), now()+600))
    return RedirectResponse(google_login.origin()+"/connect#"+ticket, 303, headers=PRIVATE)


def consent(uid, raw, body):
    ticket = store.secret_hash(str(body.get("ticket", "")))
    browser = store.secret_hash(raw)
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT params,browser FROM oauth_requests WHERE digest=? AND expires>?",
                         (ticket, now())).fetchone()
        if not row or (row[1] and row[1] != browser):
            raise HTTPException(400, "Start a new connection in your MCP client.")
        params = json.loads(row[0])
        if "allow" not in body:
            db.execute("UPDATE oauth_requests SET browser=? WHERE digest=?", (browser, ticket))
            label = db.execute("SELECT label FROM oauth_clients WHERE id=?", (params["client_id"],)).fetchone()[0]
            return dict(label=label, redirect=params["redirect_uri"], scopes=params["scope"].split(),
                        workspaces=[dict(id=w["id"], name=w["name"], company=w["organization"], role=w["role"])
                                    for w in tenancy.spaces(db, uid)])
        if row[1] != browser:
            raise HTTPException(403, "Review access first.")
        db.execute("DELETE FROM oauth_requests WHERE digest=?", (ticket,))
        if body["allow"] is not True:
            return dict(location=add_params_to_uri(params["redirect_uri"],
                        [("error", "access_denied"), ("state", params.get("state", ""))]))
        scopes = checked_scopes(body, params["scope"].split())
        wid = body.get("workspace")
        if not isinstance(wid, str) or not wid:
            raise HTTPException(400, "Choose a workspace.")
        validator = Validator(db, uid, wid)
        auth = authorization(params)
        auth.scopes = scopes
        headers, _, _ = AuthorizationCodeGrant(validator).create_authorization_response(auth, None)
        return dict(location=headers["Location"])


def checked_scopes(body, allowed=SCOPES):
    scopes = body.get("scopes", [SCOPES[0]])
    if (not isinstance(scopes, list) or not scopes or not all(isinstance(s, str) for s in scopes)
            or not set(scopes) <= set(allowed)):
        raise HTTPException(400, "Choose only requested permissions.")
    return sorted(set(scopes))


async def form(request):
    if request.headers.get("content-type","").split(";")[0] != "application/x-www-form-urlencoded":
        return {}
    try:
        pairs = parse_qsl((await request.body()).decode(), keep_blank_values=True, max_num_fields=16)
    except ValueError:
        return {}
    return dict(pairs) if len(dict(pairs)) == len(pairs) else {}


@router.post("/oauth/token")
async def exchange(request: Request):
    p = await form(request)
    if (p.get("resource") != RESOURCE or p.get("grant_type") != "authorization_code"
            or not p.get("redirect_uri") or not p.get("client_id") or not p.get("code")
            or not re.fullmatch(r"[A-Za-z0-9._~-]{43,128}", p.get("code_verifier",""))):
        return error()
    fields = {k:p[k] for k in ("grant_type","client_id","code","code_verifier","redirect_uri","resource")}
    req = OAuthRequest(PUBLIC+"/oauth/token", "POST", body=urlencode(fields),
                       headers={"Content-Type":"application/x-www-form-urlencoded"})
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        validator = Validator(db)
        handler = BearerToken(validator, token_generator=lambda _: nonce(), expires_in=LIFETIME)
        headers, body, status = AuthorizationCodeGrant(validator, refresh_token=False).create_token_response(req, handler)
        return Response(body, status, headers={**headers, **PRIVATE}, media_type="application/json")


def revoke(db, row):
    db.execute("DELETE FROM oauth_grants WHERE id=?", (row["id"],))
    security.event(db, row["uid"], "MCP access revoked")
    administration.audit(db, row["workspace"], row["uid"], "MCP connection revoked", row["label"])


@router.post("/oauth/revoke")
async def revoke_token(request: Request):
    p = await form(request)
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM oauth_grants WHERE client=? AND access_hash=?",
                         (p.get("client_id"), store.secret_hash(p.get("token","")))).fetchone()
        if row:
            revoke(db, row)
    return Response(status_code=200, headers=PRIVATE)


def bearer(header):
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    with store.connect() as db:
        row = db.execute("""UPDATE oauth_grants SET last_used=? WHERE access_hash=? AND expires>?
            AND audience=? RETURNING uid,workspace,scopes""", (now(), store.secret_hash(token), now(), RESOURCE)).fetchone()
        if row:
            return dict(id=row[0], workspace=row[1], scopes=row[2].split())
