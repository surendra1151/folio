import os
import re
import sqlite3
from contextlib import asynccontextmanager

from fastapi.responses import RedirectResponse
from google.auth.exceptions import GoogleAuthError
from requests import RequestException
from . import administration, company, mfa, monitoring, security, oauth, google_login, plans, tenancy, vault, identity

from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from . import ai, design, generation, mcp, orchestrator, source_import, store, workspace
from .registry import service as registry

@asynccontextmanager
async def lifespan(app):
    from . import readiness
    readiness.enforce()
    if os.getenv("FOLIO_LOCAL_DEV") == "1":
        from . import local_auth
        local_auth.load()
    store.init()
    import asyncio
    from . import github_app
    poller = asyncio.create_task(github_app.poll_forever()) if github_app.polling_enabled() else None
    try:
        yield
    finally:
        if poller:
            poller.cancel()
            await asyncio.gather(poller, return_exceptions=True)


app = FastAPI(title="Folio catalog", lifespan=lifespan)
app.include_router(oauth.router)
app.add_middleware(monitoring.Observe)
app.get("/metrics",include_in_schema=False)(monitoring.metrics)


@app.exception_handler(plans.LimitReached)
async def plan_limit(request, exc):
    return JSONResponse({"detail": str(exc), "code": "plan_limit",
                         "canFallback": isinstance(exc, plans.AIBudgetReached)}, status_code=403)


@app.exception_handler(vault.VaultError)
async def unavailable(request, exc):
    return JSONResponse({"detail":"Key storage unavailable. Check the server encryption configuration."},503)


LIBRARIES = store.LIBRARIES
STYLING = store.STYLING
SESSION_COOKIE = "folio_session"


def refuse_cross_site(request: Request) -> None:
    site = request.headers.get("sec-fetch-site")
    if site and site not in ("same-origin", "none"):
        raise HTTPException(status_code=403, detail="Cross-site request refused.")


def require_text(value: object, field: str, limit: int) -> str:
    if not isinstance(value, str):
        raise HTTPException(status_code=400, detail=f"{field} is required.")
    text = value.strip()
    if not text:
        raise HTTPException(status_code=400, detail=f"{field} is required.")
    if len(text) > limit:
        raise HTTPException(status_code=400, detail=f"{field} is too long.")
    return text


def primary_user(request: Request) -> dict:
    raw = request.cookies.get(SESSION_COOKIE)
    session = security.authenticate(raw) if raw else None
    if not session:
        raise HTTPException(status_code=401, detail="Sign in.")
    user, request.state.started = session
    return user


def current_user(request: Request) -> dict:
    user = primary_user(request)
    mfa.require(user["id"], request.cookies[SESSION_COOKIE])
    if request.method not in ("GET", "HEAD") and request.scope["route"].path in {
        "/auth/profile", "/auth/token", "/auth/token/{grant_id}", "/auth/consent",
        "/auth/sessions/{target}", "/company/{action}", "/directory/{action}", "/team/{action}",
        "/audit/export", "/ai/settings", "/github/connect", "/github/{sid}", "/governance",
    }:
        security.recent(request)
    return user


@app.post("/auth/mfa")
def verify_mfa(request: Request, body: dict):
    refuse_cross_site(request)
    user = primary_user(request)
    code = require_text(body["code"], "Code", 32) if "code" in body else None
    try:
        result, raw, age = mfa.challenge(user, request.cookies[SESSION_COOKIE], code)
    except HTTPException as exc:
        if code and exc.status_code == 400:
            with store.connect() as db:
                security.event(db, user["id"], "Authenticator verification failed", security.device(request))
        raise
    response = session_response(result, raw, age, verified=True) if raw else JSONResponse(result)
    response.headers["Cache-Control"] = "private, no-store"
    return response


def session_response(user: dict, raw: str, max_age=security.ABSOLUTE, *, verified=False) -> JSONResponse:
    if not verified:
        mfa.start(raw)
    response = JSONResponse(user) if user else RedirectResponse("/onboarding",303)
    response.set_cookie(
        SESSION_COOKIE,
        raw,
        secure=google_login.origin().startswith("https://"),
        httponly=True,
        samesite="lax",
        path="/",
        max_age=max_age,
    )
    return response


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/ready")
def readiness():
    from .operations import ready
    ok = ready()
    return JSONResponse({"ok": ok}, status_code=200 if ok else 503,
                        headers={"Cache-Control": "no-store"})


def signup_destination(body):
    if "company" in body and "code" in body:
        raise HTTPException(400, "Choose one workspace destination.")
    if "company" in body:
        return dict(company=require_text(body["company"], "Company name", 80),
                    workspace=require_text(body.get("workspace", "Main"), "Workspace name", 80))
    if "code" in body:
        return dict(digest=store.secret_hash(require_text(body["code"], "Invitation code", 80)))
    return {}


def account_email(body):
    email = require_text(body.get("email"), "Email", 120).lower()
    if not re.fullmatch(r"[a-z0-9._+%'-]+@[a-z0-9-]+(?:[.][a-z0-9-]+)+",email):
        raise HTTPException(400, "Enter a valid email address.")
    return email


def confirm_email(body, email, purpose):
    if not body.get("challenge"):
        challenge = identity.issue(email, purpose)
        return JSONResponse({"challenge":challenge}, status_code=202)
    identity.consume(email, purpose, require_text(body["challenge"], "Challenge", 80),
                     require_text(body.get("pin"), "Email code", 8))


def username_available(username):
    with store.connect() as db:
        return db.execute("SELECT 1 FROM users WHERE lower(username)=lower(?)", (username,)).fetchone() is None


@app.post("/auth/username")
def check_username(request: Request, body: dict):
    refuse_cross_site(request)
    identity.client_limit(request, "username", 120, 60)
    username = identity.handle(body.get("username"))
    return {"available": username_available(username)}


@app.post("/auth/email")
def check_email(request: Request, body: dict):
    refuse_cross_site(request)
    identity.client_limit(request, "email", 20, 60)
    email = account_email(body)
    with store.connect() as db:
        taken = db.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone()
    return JSONResponse({"available": taken is None}, headers={"Cache-Control": "no-store"})


@app.post("/auth/register")
def register(request: Request, body: dict):
    refuse_cross_site(request)
    identity.client_limit(request, "register", 20)
    email = account_email(body)
    password = identity.password(body.get("password"))
    full_name = identity.name(body.get("fullName"))
    username = identity.handle(body.get("username"))
    destination = signup_destination(body)
    taken = {"field": "username", "detail": "That username is taken. Choose another username."}
    if not body.get("challenge") and not username_available(username):
        return JSONResponse(taken, status_code=409)
    verified = identity.needs_verification()
    if verified:
        pending = confirm_email(body, email, "signup")
        if pending:
            return pending
    def existing_account():
        row = store.user_by_email(email)
        if not row:
            return None
        # Reveal the login method only after proving ownership of this email.
        google = verified and row["password_hash"] == "google"
        detail = ("This email already uses Google. Choose Continue with Google to sign in."
                  if google else "An account already uses this email. Sign in to access your workspaces.")
        return JSONResponse({"field":"email", "detail":detail, "google":google}, status_code=409)

    existing = existing_account()
    if existing:
        return existing
    try:
        user = store.create_user(email, password, destination, full_name=full_name, username=username, verified=verified)
    except HTTPException as exc:
        if "digest" in destination and exc.status_code == 400:
            return JSONResponse({"field":"code", "detail":exc.detail}, status_code=400)
        raise
    if not user:
        return existing_account() or JSONResponse(taken, status_code=409)
    return session_response(user, store.open_session(user["id"], security.device(request)))


@app.post("/auth/login")
def login(request: Request, body: dict):
    refuse_cross_site(request)
    identity.client_limit(request, "login", 40)
    identifier = require_text(body.get("email"), "Email or username", 120).lower().removeprefix("@")
    password = body.get("password")
    if not isinstance(password, str) or not 1 <= len(password) <= 200:
        raise HTTPException(400, "Enter your password.")
    with store.connect() as db:
        row = db.execute("SELECT * FROM users WHERE email=? OR lower(username)=lower(?)", (identifier,identifier)).fetchone()
    identity.limit("login:"+(row["id"] if row else identifier), 10, 600)
    stored = row["password_hash"] if row else ""
    if "$" not in stored:
        store.hash_password(password)
    if not row or not store.verify_password(password, stored):
        if row:
            with store.connect() as db:
                security.event(db, row["id"], "Password sign-in failed", security.device(request))
        raise HTTPException(401, "Check your email or username and password.")
    user = {"id": row["id"], "email": row["email"]}
    if not row["verified"] and identity.needs_verification():
        pending = confirm_email(body,row["email"],"login")
        if pending:
            return pending
        with store.connect() as db:
            db.execute("UPDATE users SET verified=1 WHERE id=?", (row["id"],))
    with store.connect() as db:
        if store.needs_rehash(stored):
            db.execute("UPDATE users SET password_hash=? WHERE id=? AND password_hash=?",
                       (store.hash_password(password),row["id"],stored))
        db.execute("DELETE FROM auth_limits WHERE bucket=?", (store.secret_hash("login:"+row["id"]),))
    return session_response(user, store.open_session(user["id"], security.device(request)))


@app.post("/auth/recover")
def recover(request: Request, body: dict, background: BackgroundTasks):
    refuse_cross_site(request)
    identity.client_limit(request, "recover", 10)
    email = account_email(body)
    if not body.get("challenge"):
        return confirm_email(body,email,"reset")
    password = identity.password(body.get("password"))
    confirm_email(body,email,"reset")
    with store.connect() as db:
        user = db.execute("""UPDATE users SET password_hash=?,verified=1
                             WHERE email=? AND password_hash NOT IN ('google','sso') RETURNING id""",
                          (store.hash_password(password),email)).fetchone()
        if user:
            security.event(db, user["id"], "Password reset · sessions and MCP access revoked", security.device(request))
            db.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
            db.execute("DELETE FROM oauth_grants WHERE uid=?", (user["id"],))
            db.execute("DELETE FROM mcp_tokens WHERE user_id=?", (user["id"],))
            db.execute("DELETE FROM auth_limits WHERE bucket=?", (store.secret_hash("login:"+user["id"]),))
    if user:
        background.add_task(identity.notify_password_changed, email)
    return {"ok":True}


@app.patch("/auth/profile")
def edit_profile(request: Request, body: dict):
    refuse_cross_site(request)
    uid = current_user(request)["id"]
    try:
        with store.connect() as db:
            db.execute("UPDATE users SET full_name=?,username=? WHERE id=?",
                       (identity.name(body.get("fullName")),identity.handle(body.get("username")),uid))
            security.event(db, uid, "Profile updated", security.device(request))
    except sqlite3.IntegrityError:
        raise HTTPException(409,"That username is taken. Choose another.") from None
    return current_user(request)


@app.post("/auth/logout")
async def logout(request: Request) -> JSONResponse:
    refuse_cross_site(request)
    raw = request.cookies.get(SESSION_COOKIE)
    if raw:
        store.close_session(raw)
    response = JSONResponse({"ok": True})
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response


@app.get("/auth/security")
def security_history(request: Request, before: str | None = None):
    user = current_user(request)
    return JSONResponse(security.overview(user["id"], request.cookies[SESSION_COOKIE], before),
                        headers={"Cache-Control": "private, no-store"})


@app.delete("/auth/sessions/{target}")
def end_sessions(request: Request, target: str):
    refuse_cross_site(request)
    user = current_user(request)
    security.revoke(user["id"], request.cookies[SESSION_COOKIE], target, security.device(request))
    response = JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})
    if target == "all":
        response.delete_cookie(SESSION_COOKIE, path="/")
    return response


@app.get("/auth/me")
def me(request: Request) -> dict:
    user = current_user(request)
    return {**user, **tenancy.overview(user["id"],request.headers.get("x-folio-workspace"))}


@app.post("/auth/google/start")
def google_start(request: Request, body: dict | None = None):
    refuse_cross_site(request)
    browser, url = google_login.start(signup_destination(body) if body is not None else None)
    result = JSONResponse(dict(url=url))
    result.set_cookie("folio_google",browser,httponly=True,secure=google_login.origin().startswith("https://"),
                      samesite="lax",max_age=300)
    return result


@app.get("/auth/google/callback")
def google_callback(request: Request, state: str = "", code: str = ""):
    try:
        uid, destination = google_login.finish(state,request.cookies.get("folio_google",""),code)
        response = session_response({},store.open_session(uid, security.device(request), "Google"))
        if destination:
            response.headers["location"] = "/onboarding#" + destination
    except plans.LimitReached:
        response = RedirectResponse("/register?google=invite",303)
    except HTTPException as exc:
        response = RedirectResponse("/register?google=invite" if exc.status_code == 400 else "/login?google=failed",303)
    except (ValueError, KeyError, GoogleAuthError, RequestException):
        response = RedirectResponse("/login?google=failed",303)
    response.delete_cookie("folio_google")
    return response


@app.get("/team/plan")
def review_plan(request: Request):
    uid = current_user(request)["id"]
    with store.connect() as db:
        db.execute("BEGIN")
        space = tenancy.resolve(db,uid,request.headers.get("x-folio-workspace"))
        review = administration.preview(db,space["org"],uid)
        return {**review, "snapshot":administration.snapshot(review)}


@app.get("/team/audit")
def audit_log(request: Request, before: int | None = None):
    uid = current_user(request)["id"]
    if before is not None and not 0 < before < 2**63:
        raise HTTPException(400,"Invalid audit cursor.")
    with store.connect() as db:
        db.execute("BEGIN")
        space = tenancy.resolve(db,uid,request.headers.get("x-folio-workspace"))
        return administration.history(db,space,before)


@app.get("/company")
def company_summary(request: Request):
    uid = current_user(request)["id"]
    with store.connect() as db:
        db.execute("BEGIN")
        org = company.authorize(db, uid, request.headers.get("x-folio-workspace"))
        return company.dashboard(db, org)


@app.post("/company/{action}")
def company_settings(request: Request, action: str, body: dict):
    refuse_cross_site(request)
    return company.change(current_user(request)["id"], request.headers.get("x-folio-workspace"), action, body)


@app.post("/audit/export")
def export_audit(request: Request, body: dict):
    refuse_cross_site(request)
    uid = current_user(request)["id"]
    scope, before = body.get("scope"), body.get("before")
    if scope not in ("company", "workspace") or (before is not None and
            (type(before) is not int or not 0 < before < 2**63)):
        raise HTTPException(400, "Invalid export request.")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if before is None else "BEGIN")
        space = tenancy.resolve(db, uid, request.headers.get("x-folio-workspace"))
        if space["role"] not in ("owner", "admin"):
            raise HTTPException(403, "Administrator access required.")
        org = company.authorize(db, uid, space["id"]) if scope == "company" else None
        if before is None:
            administration.audit(db, space["id"], uid, "Audit export requested", scope)
        rows = db.execute("""SELECT a.id,a.workspace,w.name,a.created,a.event,a.detail,
            CASE WHEN a.actor LIKE 'operator:%' THEN 'Folio operator' ELSE a.actor END AS actor
            FROM workspace_audit a JOIN workspaces w ON a.workspace=w.id
            WHERE a.id<? AND ((CAST(? AS TEXT) IS NULL AND w.id=?) OR w.org=?)
            ORDER BY a.id DESC LIMIT 501""", (before or 2**63-1, org, space["id"], org)).fetchall()
        return dict(events=[dict(r) for r in rows[:500]], more=len(rows)>500)


@app.post("/team/{action}")
def team(action: str, request: Request, body: dict):
    refuse_cross_site(request)
    user = current_user(request)
    if action == "invite":
        body["email"] = account_email(body)
    return tenancy.change(user,request.headers.get("x-folio-workspace"),action,body)


def scope(request, catalog=True):
    user = current_user(request)
    with store.connect() as db:
        space = tenancy.resolve(db,user["id"],request.headers.get("x-folio-workspace"))
    if catalog and request.method != "GET" and (space["role"] == "viewer" or
            (space["role"] == "editor" and request.method == "DELETE")):
        raise HTTPException(403,"Insufficient workspace permissions.")
    return {**space,"actor":user["id"]}


@app.post("/auth/consent")
def consent(request: Request, body: dict):
    refuse_cross_site(request)
    if request.headers.get("content-type","").split(";")[0] != "application/json":
        raise HTTPException(415, "JSON required.")
    user = current_user(request)
    result = oauth.consent(user["id"], request.cookies[SESSION_COOKIE], body)
    return JSONResponse({**result, "email": user["email"]}, headers=oauth.PRIVATE)


@app.get("/auth/token")
def connections(request: Request):
    space = scope(request, False)
    uid, wid = space["actor"], space["id"]
    with store.connect() as db:
        active = db.execute("""SELECT 1 FROM mcp_tokens WHERE user_id=? AND workspace=?
            AND revoked_at IS NULL""", (uid,wid)).fetchone()
        items = [dict(r) for r in db.execute("""SELECT id,label,scopes,created,expires,last_used,
            CASE WHEN client IS NULL THEN 'Manual' ELSE 'OAuth' END AS kind FROM oauth_grants
            WHERE uid=? AND workspace=? AND expires>? AND access_hash IS NOT NULL ORDER BY created DESC""",
            (uid, wid, oauth.now()))]
    return JSONResponse(dict(active=bool(active), endpoint=oauth.RESOURCE, items=items), headers=oauth.PRIVATE)


@app.post("/auth/token")
def issue_token(request: Request, body: dict | None = None):
    refuse_cross_site(request)
    space = scope(request, False)
    body = body or {}
    label = require_text(body.get("label", "Manual MCP client"), "Client name", 80)
    if not re.fullmatch(r"[\w .()+-]+", label):
        raise HTTPException(400, "Use a short client name.")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        token = oauth.grant(db, space["actor"], space["id"], label, oauth.checked_scopes(body))
    return JSONResponse(dict(token=token, expires_in=oauth.LIFETIME), headers=oauth.PRIVATE)


@app.delete("/auth/token/{grant_id}")
def disconnect(grant_id: str, request: Request):
    refuse_cross_site(request)
    space = scope(request, False)
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT * FROM oauth_grants WHERE id=? AND uid=? AND workspace=?",
                         (grant_id, space["actor"], space["id"])).fetchone()
        if not row:
            raise HTTPException(404, "Connection unavailable.")
        oauth.revoke(db, row)
    return {"active": False}


@app.delete("/auth/token")
async def revoke_token(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    store.revoke_mcp_token(user["id"], scope(request, False)["id"])
    return {"active": False}


@app.get("/ai/settings")
def read_ai_settings(request: Request) -> dict:
    user = current_user(request)
    saved = store.get_ai_settings(user["id"])
    resolved = None if saved else ai.resolve_provider(user["id"])
    if saved:
        return {
            "configured": True,
            "provider": saved["provider"],
            "model": saved["model"],
            "keyHint": saved["keyHint"],
            "source": "account",
        }
    if resolved:
        return {
            "configured": True,
            "provider": resolved[0],
            "model": resolved[1],
            "keyHint": "env",
            "source": "env",
        }
    return {"configured": False, "provider": "openai", "model": ai.DEFAULT_MODELS["openai"], "keyHint": "", "source": "builtin"}


@app.put("/ai/settings")
async def update_ai_settings(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    body = await request.json()
    provider = body.get("provider")
    if provider not in store.AI_PROVIDERS:
        raise HTTPException(status_code=400, detail="Choose openai, anthropic, or gemini.")
    model = str(body.get("model") or ai.DEFAULT_MODELS[provider]).strip()[:80]
    api_key = str(body.get("apiKey") or "").strip()
    if any(ch.isspace() for ch in api_key):
        raise HTTPException(status_code=400, detail="API key cannot contain spaces or line breaks.")
    try:
        saved = store.save_ai_settings(user["id"], provider, model, api_key)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {
        "configured": True,
        "provider": saved["provider"],
        "model": saved["model"],
        "keyHint": saved["keyHint"],
        "source": "account",
    }


@app.delete("/ai/settings")
async def remove_ai_settings(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    store.delete_ai_settings(user["id"])
    return {"configured": False}


@app.post("/ai/models")
async def list_ai_models(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    body = await request.json()
    provider = str(body.get("provider") or "openai")
    api_key = str(body.get("apiKey") or "").strip()
    try:
        return await run_in_threadpool(ai.fetch_models, provider, api_key=api_key, user_id=user["id"])
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/design/reuse")
def reuse_report(request: Request, body: dict):
    from .registry import reuse
    from .registry.contracts import clean_contract
    refuse_cross_site(request)
    owner = scope(request)["id"]
    target = str(body.get("systemId") or "")
    if target and not store.get_system(target, owner):
        raise HTTPException(404, "Design system unavailable.")
    children = body.get("children", [])
    regions = body.get("regions", [])
    if not isinstance(children,list) or not isinstance(regions,list):
        raise HTTPException(400, "Invalid component list.")
    return reuse.report(owner, target, str(body.get("brief") or "")[:4000],
                        clean_contract("page", {"regions":regions})["regions"],
                        [name[:80] for name in children[:500] if isinstance(name,str)],
                        str(body["code"])[:40000] if "code" in body else None)


@app.post("/design")
def design_brief(request: Request, body: dict) -> JSONResponse:
    refuse_cross_site(request)
    user = scope(request)
    try:
        return JSONResponse(generation.generate(user["id"], body, user["actor"]))
    except orchestrator.ProviderError as error:
        return JSONResponse({"detail": str(error), "canFallback": True}, status_code=502)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/design/sync")
async def sync_design_scene(request: Request) -> dict:
    refuse_cross_site(request)
    scope(request)
    body = await request.json()
    kind = body.get("kind")
    if kind not in ("component", "page"):
        raise HTTPException(status_code=400, detail="kind is component or page.")
    name = require_text(body.get("name"), "name", 80)
    contract = body.get("contract") if isinstance(body.get("contract"), dict) else {}
    return {"scene": design.sync_scene(kind, name, contract)}


@app.get("/workspace")
def workspace_summary(request: Request) -> dict:
    return workspace.overview(scope(request)["id"])


@app.get("/workspace/search")
def workspace_search(request: Request, q: str) -> list:
    return workspace.search(scope(request)["id"], require_text(q, "query", 100))


@app.post("/sources/import")
def import_source(request: Request, body: dict) -> dict:
    refuse_cross_site(request)
    user = scope(request)
    try:
        batch = source_import.Batch.model_validate(body)
        return source_import.save(user["id"], batch)
    except ValidationError as error:
        first = error.errors()[0]
        field = ".".join(map(str, first["loc"]))
        message = first["msg"].removeprefix("Value error, ")
        raise HTTPException(status_code=400, detail=f"{field}: {message}" if field else message) from error
    except registry.Conflict as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.get("/systems")
def list_systems(request: Request) -> list:
    user = scope(request)
    return store.list_systems(user["id"])


@app.post("/systems")
async def create_system(request: Request) -> dict:
    refuse_cross_site(request)
    user = scope(request)
    body = await request.json()
    name = require_text(body.get("name"), "name", 80)
    library = body.get("library")
    styling = body.get("styling")
    if library not in LIBRARIES:
        raise HTTPException(status_code=400, detail="Choose a component library.")
    if styling not in STYLING:
        raise HTTPException(status_code=400, detail="Choose a styling template.")
    return store.create_system(user["id"], name, library, styling, body.get("tokens"))


@app.get("/systems/{system_id}")
def read_system(system_id: str, request: Request) -> dict:
    user = scope(request)
    system = store.get_system(system_id, user["id"])
    if not system:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    system = dict(system)
    system["records"] = store.list_records(system_id, user["id"])
    return system


@app.get("/systems/{system_id}/reference-check")
def reference_check(system_id: str, request: Request) -> dict:
    from .registry.governance import check_references

    space = scope(request)
    if not space["org"] or space["role"] not in ("owner", "admin"):
        raise HTTPException(403, "Company workspace administrator required.")
    if not store.get_system(system_id, space["id"]):
        raise HTTPException(404, "This system is not in the catalog.")
    return check_references(store.list_records(system_id, space["id"]))


@app.patch("/systems/{system_id}")
async def patch_system(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = scope(request)
    body = await request.json()
    if "name" in body:
        body["name"] = require_text(body.get("name"), "name", 80)
    updated = store.update_system(system_id, user["id"], body)
    if not updated:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return updated


@app.delete("/systems/{system_id}")
async def remove_system(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = scope(request)
    if not store.delete_system(system_id, user["id"]):
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return {"deleted": True}


def save_artifact(owner: str, body: dict) -> dict:
    try:
        return registry.save(owner, registry.parse_save(body))
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except registry.NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except registry.Conflict as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@app.post("/registry/artifacts")
def create_artifact(request: Request, body: dict) -> dict:
    refuse_cross_site(request)
    return save_artifact(scope(request)["id"], body)


@app.post("/systems/{system_id}/records")
def create_record(system_id: str, request: Request, body: dict) -> dict:
    refuse_cross_site(request)
    payload = {**body, "systemId": system_id, "recordId": body.get("id") or body.get("recordId")}
    return save_artifact(scope(request)["id"], payload)["record"]


@app.get("/records")
def list_all_records(request: Request, kind: str | None = None, q: str | None = None) -> list:
    user = scope(request)
    return store.list_all_records(user["id"], kind if kind in ("component", "page") else None, q)


@app.get("/records/{record_id}")
def read_record(record_id: str, request: Request) -> dict:
    user = scope(request)
    record = store.get_record(record_id, user["id"])
    if not record:
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    return record


@app.patch("/records/{record_id}")
async def patch_record(record_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = scope(request)
    current = store.get_record(record_id, user["id"])
    if not current:
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    body = await request.json()
    contract_payload = body.get("contract", current["contract"])
    if body.get("syncScene") and isinstance(contract_payload, dict):
        contract_payload = dict(contract_payload)
        contract_payload["scene"] = design.sync_scene(
            current["kind"],
            require_text(body.get("name", current["name"]), "name", 80),
            contract_payload,
        )
    saved = await run_in_threadpool(save_artifact, user["id"], {
        "systemId": current["systemId"], "kind": current["kind"], "recordId": record_id,
        "name": body.get("name", current["name"]), "description": body.get("description", current["description"]),
        "components": body.get("components", []),
        "contract": contract_payload, "expectedUpdatedAt": body.get("expectedUpdatedAt", current["updatedAt"]),
    })
    return saved["record"]


@app.delete("/records/{record_id}")
async def remove_record(record_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = scope(request)
    if not store.delete_record(record_id, user["id"]):
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    return {"deleted": True}


def mcp_response(message: dict, user: dict) -> Response:
    with store.connect() as db:
        space = tenancy.resolve(db,user["id"],user["workspace"])
        try:
            plans.require_feature(db, space["id"], "mcp")
        except plans.LimitReached as exc:
            return JSONResponse({"jsonrpc":"2.0", "id":message.get("id"),
                                 "error":{"code":-32003, "message":str(exc)}}, status_code=403)
    result = mcp.handle(message, space["id"], user["id"], space["role"], user.get("scopes", oauth.SCOPES))
    if result is None:
        return Response(status_code=202)
    return JSONResponse(result, headers={"Cache-Control":"no-store"})


async def read_message(request: Request) -> dict:
    try:
        message = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Parse error.")
    if not isinstance(message, dict):
        raise HTTPException(status_code=400, detail="Invalid request.")
    return message


@app.api_route("/mcp", methods=["GET","POST","DELETE"])
async def mcp_endpoint_oauth(request: Request) -> Response:
    if request.headers.get("origin") not in (None, google_login.origin(), oauth.PUBLIC):
        raise HTTPException(403, "Unexpected origin.")
    user = await run_in_threadpool(oauth.bearer, request.headers.get("authorization",""))
    if not user:
        return JSONResponse({"error":"Authentication required."}, 401,
            headers={"WWW-Authenticate": f'Bearer resource_metadata="{oauth.PUBLIC}/.well-known/oauth-protected-resource/mcp"'})
    if request.method != "POST":
        return Response(status_code=405, headers={"Allow":"POST"})
    return await run_in_threadpool(mcp_response, await read_message(request), user)


@app.post("/mcp/t/{token}")
async def mcp_endpoint(token: str, request: Request) -> Response:
    if os.getenv("FOLIO_LEGACY_MCP", "1") != "1":
        raise HTTPException(410, "Reconnect using OAuth.")
    user = store.user_from_mcp_token(token)
    if not user:
        message = {}
        try:
            message = await request.json()
        except Exception:
            message = {}
        return JSONResponse(
            {
                "jsonrpc": "2.0",
                "id": message.get("id") if isinstance(message, dict) else None,
                "error": {"code": -32001, "message": "This token URL is not active."},
            },
            status_code=401,
        )
    message = await read_message(request)
    return await run_in_threadpool(mcp_response, message, user)


@app.get("/governance")
@app.get("/governance/{release}")
def release_dashboard(request: Request, release: str | None = None) -> dict:
    from .registry import releases

    return releases.run(current_user(request)["id"], request.headers.get("x-folio-workspace"), release=release)


@app.post("/governance")
def release_action(request: Request, body: dict) -> dict:
    from .registry import releases

    refuse_cross_site(request)
    return releases.run(current_user(request)["id"], request.headers.get("x-folio-workspace"), body=body)


@app.get("/automation")
@app.get("/automation/{run}")
def migration_history(request: Request, run: int | None = None):
    from . import automation

    return automation.history(current_user(request)["id"], request.headers.get("x-folio-workspace"), run=run)


@app.post("/automation")
async def import_migration_report(request: Request):
    from . import automation
    from functools import partial

    refuse_cross_site(request)
    user = current_user(request)
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 4_000_000:
            raise HTTPException(413, "Report exceeds 4 MB.")
        raw.extend(chunk)
    try:
        report = automation.Report.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(400, "Select a valid Folio report.json with up to 10,000 findings.") from exc
    return await run_in_threadpool(partial(automation.history, user["id"],
                                         request.headers.get("x-folio-workspace"), report))


@app.get("/github")
def github_sources(request: Request):
    from . import github_app
    return github_app.listing(current_user(request)["id"], request.headers.get("x-folio-workspace"))


@app.post("/github/connect")
def github_connect(request: Request, body: dict):
    from . import github_app
    refuse_cross_site(request)
    repo = require_text(body.get("repo"), "repo", 140)
    branch = body.get("branch", "")
    if not isinstance(branch, str):
        raise HTTPException(400, "Invalid branch.")
    return github_app.start(current_user(request)["id"], request.headers.get("x-folio-workspace"), repo, branch.strip())


@app.get("/github/callback")
def github_callback(request: Request, code: str = "", state: str = ""):
    from . import github_app
    try:
        if not code or not state:
            raise HTTPException(400, "Authorization cancelled.")
        github_app.finish(current_user(request)["id"], state, code)
        result = "connected"
    except HTTPException:
        result = "failed"
    return RedirectResponse("/sources?github=" + result, status_code=303)


@app.post("/github/{sid}/sync")
def github_sync(request: Request, sid: str):
    from . import github_app
    refuse_cross_site(request)
    return github_app.sync(current_user(request)["id"], request.headers.get("x-folio-workspace"), sid)


@app.get("/github/{sid}/inventory")
def github_inventory(request: Request, sid: str):
    from . import github_app
    return github_app.manage(current_user(request)["id"], request.headers.get("x-folio-workspace"), sid)


@app.delete("/github/{sid}")
def github_remove(request: Request, sid: str):
    from . import github_app
    refuse_cross_site(request)
    return github_app.manage(current_user(request)["id"], request.headers.get("x-folio-workspace"), sid, True)


@app.post("/github/webhook", status_code=202)
async def github_webhook(request: Request, background: BackgroundTasks):
    from . import github_app
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 2_000_000:
            raise HTTPException(413, "Webhook too large.")
        raw.extend(chunk)
    jobs = github_app.deliveries(bytes(raw), request.headers.get("x-hub-signature-256", ""),
                                 request.headers.get("x-github-event", ""))
    for job in jobs:
        background.add_task(github_app.sync_delivery, *job)
    return {"accepted": True}


@app.post("/directory/{action}")
def directory_settings(request: Request, action: str):
    from . import directory
    refuse_cross_site(request)
    return directory.settings(current_user(request)["id"],request.headers.get("x-folio-workspace"),action)


@app.post("/auth/sso/start")
def sso_start(request: Request, body: dict):
    from . import directory
    refuse_cross_site(request)
    identity.client_limit(request,"sso",30)
    try:
        browser, url = directory.start(require_text(body.get("workspace"),"Workspace ID",80))
    except (ValueError, KeyError, RequestException, HTTPException):
        raise HTTPException(400,"SSO unavailable. Check your workspace ID with your administrator.") from None
    response = JSONResponse({"url":url})
    response.set_cookie("folio_sso",browser,httponly=True,secure=google_login.origin().startswith("https://"),
                        samesite="lax",max_age=300)
    return response


@app.get("/auth/sso/callback")
def sso_callback(request: Request,state: str="",code: str=""):
    from . import directory
    try:
        raw, wid = directory.finish(state,request.cookies.get("folio_sso",""),code,security.device(request))
        response = session_response({},raw,max_age=28800)
        response.headers["location"] = "/onboarding#"+wid
    except (KeyError,ValueError,TypeError,AttributeError,HTTPException,RequestException,sqlite3.IntegrityError):
        response = RedirectResponse("/login?sso=failed",303)
    response.delete_cookie("folio_sso")
    return response


@app.api_route("/scim/v2/Users",methods=["GET","POST"])
def directory_users(request: Request, body: dict | None=None):
    from . import scim
    return scim.handle(request,None,body)


@app.api_route("/scim/v2/Users/{uid}",methods=["GET","PUT","PATCH","DELETE"])
def directory_user(request: Request, uid: str, body: dict | None=None):
    from . import scim
    return scim.handle(request,uid,body)
