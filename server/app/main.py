from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from . import mcp, store

app = FastAPI(title="Folio catalog")
store.init()

LIBRARIES = store.LIBRARIES
STYLING = store.STYLING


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


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/systems")
def list_systems() -> list:
    return store.list_systems()


@app.post("/systems")
async def create_system(request: Request) -> dict:
    refuse_cross_site(request)
    body = await request.json()
    name = require_text(body.get("name"), "name", 80)
    library = body.get("library")
    styling = body.get("styling")
    if library not in LIBRARIES:
        raise HTTPException(status_code=400, detail="Choose a component library.")
    if styling not in STYLING:
        raise HTTPException(status_code=400, detail="Choose a styling template.")
    return store.create_system(name, library, styling)


@app.get("/systems/{system_id}")
def read_system(system_id: str) -> dict:
    system = store.get_system(system_id)
    if not system:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    system = dict(system)
    system["records"] = store.list_records(system_id)
    return system


@app.patch("/systems/{system_id}")
async def patch_system(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    body = await request.json()
    if "name" in body:
        body["name"] = require_text(body.get("name"), "name", 80)
    updated = store.update_system(system_id, body)
    if not updated:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return updated


@app.delete("/systems/{system_id}")
async def remove_system(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    if not store.delete_system(system_id):
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return {"deleted": True}


@app.get("/systems/{system_id}/records")
def read_records(system_id: str, kind: str | None = None) -> list:
    if not store.get_system(system_id):
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    if kind not in (None, "component", "page"):
        raise HTTPException(status_code=400, detail="kind is component or page.")
    return store.list_records(system_id, kind)


@app.post("/systems/{system_id}/records")
async def create_record(system_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    body = await request.json()
    kind = body.get("kind")
    if kind not in ("component", "page"):
        raise HTTPException(status_code=400, detail="kind is component or page.")
    name = require_text(body.get("name"), "name", 80)
    description = require_text(body.get("description"), "description", 4000)
    saved = store.save_record(system_id, kind, name, description, body.get("contract") or {}, body.get("id"))
    if not saved:
        raise HTTPException(status_code=404, detail="This system is not in the catalog.")
    return saved


@app.get("/records/{record_id}")
def read_record(record_id: str) -> dict:
    record = store.get_record(record_id)
    if not record:
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    return record


@app.patch("/records/{record_id}")
async def patch_record(record_id: str, request: Request) -> dict:
    refuse_cross_site(request)
    current = store.get_record(record_id)
    if not current:
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    body = await request.json()
    saved = store.save_record(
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
    if not store.delete_record(record_id):
        raise HTTPException(status_code=404, detail="This record is not in the catalog.")
    return {"deleted": True}


@app.post("/mcp")
async def mcp_endpoint(request: Request) -> Response:
    try:
        message = await request.json()
    except Exception:
        return JSONResponse({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}, status_code=400)
    if not isinstance(message, dict):
        return JSONResponse({"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}}, status_code=400)
    result = mcp.handle(message)
    if result is None:
        return Response(status_code=202)
    return JSONResponse(result, headers={"Mcp-Session-Id": "folio"})
