import os
import re

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from . import design, mcp, store

app = FastAPI(title="Folio catalog")
store.init()

LIBRARIES = store.LIBRARIES
STYLING = store.STYLING
SESSION_COOKIE = "folio_session"
MCP_PUBLIC = os.environ.get("FOLIO_MCP_URL", "http://127.0.0.1:3848").rstrip("/")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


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


def current_user(request: Request) -> dict:
    raw = request.cookies.get(SESSION_COOKIE)
    user = store.user_from_session(raw) if raw else None
    if not user:
        raise HTTPException(status_code=401, detail="Sign in.")
    return user


def session_response(user: dict, raw: str) -> JSONResponse:
    response = JSONResponse(user)
    response.set_cookie(
        SESSION_COOKIE,
        raw,
        httponly=True,
        samesite="lax",
        path="/",
        max_age=60 * 60 * 24 * 30,
    )
    return response


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/auth/register")
async def register(request: Request) -> JSONResponse:
    refuse_cross_site(request)
    body = await request.json()
    email = require_text(body.get("email"), "email", 120).lower()
    password = require_text(body.get("password"), "password", 200)
    if not EMAIL.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email.")
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Use at least 8 characters.")
    user = store.create_user(email, password)
    if not user:
        raise HTTPException(status_code=409, detail="An account with that email already exists.")
    return session_response(user, store.open_session(user["id"]))


@app.post("/auth/login")
async def login(request: Request) -> JSONResponse:
    refuse_cross_site(request)
    body = await request.json()
    email = require_text(body.get("email"), "email", 120).lower()
    password = require_text(body.get("password"), "password", 200)
    row = store.user_by_email(email)
    if not row or not store.verify_password(password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="That email and password do not match.")
    user = {"id": row["id"], "email": row["email"]}
    return session_response(user, store.open_session(user["id"]))


@app.post("/auth/logout")
async def logout(request: Request) -> JSONResponse:
    refuse_cross_site(request)
    raw = request.cookies.get(SESSION_COOKIE)
    if raw:
        store.close_session(raw)
    response = JSONResponse({"ok": True})
    response.delete_cookie(SESSION_COOKIE, path="/")
    return response


@app.get("/auth/me")
def me(request: Request) -> dict:
    return current_user(request)


@app.get("/auth/token")
def token_status(request: Request) -> dict:
    user = current_user(request)
    status = store.mcp_token_status(user["id"])
    return {"active": status is not None, "createdAt": status["createdAt"] if status else None}


@app.post("/auth/token")
async def issue_token(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    raw = store.issue_mcp_token(user["id"])
    return {"url": f"{MCP_PUBLIC}/mcp/t/{raw}"}


@app.delete("/auth/token")
async def revoke_token(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    store.revoke_mcp_token(user["id"])
    return {"active": False}


@app.post("/design")
async def design_brief(request: Request) -> dict:
    refuse_cross_site(request)
    current_user(request)
    body = await request.json()
    brief = require_text(body.get("brief"), "brief", 4000)
    instruction = str(body.get("instruction") or "").strip()
    if len(instruction) > 4000:
        raise HTTPException(status_code=400, detail="instruction is too long.")
    try:
        return design.design(brief, instruction)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.get("/systems")
def list_systems(request: Request) -> list:
    user = current_user(request)
    return store.list_systems(user["id"])


@app.post("/systems")
async def create_system(request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    body = await request.json()
    name = require_text(body.get("name"), "name", 80)
    library = body.get("library")
    styling = body.get("styling")
    if library not in LIBRARIES:
        raise HTTPException(status_code=400, detail="Choose a component library.")
    if styling not in STYLING:
        raise HTTPException(status_code=400, detail="Choose a styling template.")
    return store.create_system(user["id"], name, library, styling)


@app.get("/systems/{system_id}")
def read_system(system_id: str, request: Request) -> dict:
    user = current_user(request)
    system = store.get_system(system_id, user["id"])
    if not system:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    system = dict(system)
    system["records"] = store.list_records(system_id, user["id"])
    return system


@app.patch("/systems/{system_id}")
async def patch_system(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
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
    user = current_user(request)
    if not store.delete_system(system_id, user["id"]):
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return {"deleted": True}


@app.post("/systems/{system_id}/records")
async def create_record(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    body = await request.json()
    kind = body.get("kind")
    if kind not in ("component", "page"):
        raise HTTPException(status_code=400, detail="kind is component or page.")
    name = require_text(body.get("name"), "name", 80)
    description = require_text(body.get("description"), "description", 4000)
    saved = store.save_record(user["id"], system_id, kind, name, description, body.get("contract") or {}, body.get("id"))
    if not saved:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return saved


@app.get("/records/{record_id}")
def read_record(record_id: str, request: Request) -> dict:
    user = current_user(request)
    record = store.get_record(record_id, user["id"])
    if not record:
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    return record


@app.patch("/records/{record_id}")
async def patch_record(record_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    current = store.get_record(record_id, user["id"])
    if not current:
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    body = await request.json()
    saved = store.save_record(
        user["id"],
        current["systemId"],
        current["kind"],
        require_text(body.get("name", current["name"]), "name", 80),
        require_text(body.get("description", current["description"]), "description", 4000),
        body.get("contract", current["contract"]),
        record_id,
    )
    assert saved
    return saved


@app.delete("/records/{record_id}")
async def remove_record(record_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    user = current_user(request)
    if not store.delete_record(record_id, user["id"]):
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    return {"deleted": True}


def mcp_response(message: dict, user_id: str) -> Response:
    result = mcp.handle(message, user_id)
    if result is None:
        return Response(status_code=202)
    return JSONResponse(result, headers={"Mcp-Session-Id": "folio"})


async def read_message(request: Request) -> dict:
    try:
        message = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Parse error.")
    if not isinstance(message, dict):
        raise HTTPException(status_code=400, detail="Invalid request.")
    return message


@app.post("/mcp")
async def mcp_refused(request: Request) -> JSONResponse:
    message = await read_message(request)
    return JSONResponse(
        {
            "jsonrpc": "2.0",
            "id": message.get("id"),
            "error": {"code": -32001, "message": "Sign in on Folio and use the token URL."},
        },
        status_code=401,
    )


@app.post("/mcp/t/{token}")
async def mcp_endpoint(token: str, request: Request) -> Response:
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
    return mcp_response(message, user["id"])
