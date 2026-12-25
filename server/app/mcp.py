"""MCP over HTTP. Coding tools call these tools to read and update the catalog."""

import json
from typing import Any

from . import discovery, generation, orchestrator, plans, store, vault
from .registry import service as registry
from .registry.queries import page_components

PROTOCOL = "2025-03-26"


def tool(name: str, description: str, properties: dict, required: list[str]) -> dict:
    return {
        "name": name,
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": properties,
            "required": required,
            "additionalProperties": False,
        },
    }


TOOLS = [
    tool(
        "list_systems",
        "List the design systems in the workspace bound to this token. Pick a system here, then a component or a page.",
        {},
        [],
    ),
    tool(
        "get_system",
        "Read one design system, including its library, styling template, tokens, components, and pages.",
        {
            "systemId": {"type": "string", "description": "System id from list_systems."},
            "name": {"type": "string", "description": "System name, used when systemId is omitted."},
        },
        [],
    ),
    tool(
        "save_system",
        "Create a design system, or update one when systemId or an existing name is given. Tokens replace only the keys you send.",
        {
            "systemId": {"type": "string"},
            "name": {"type": "string"},
            "library": {"type": "string", "enum": list(store.LIBRARIES)},
            "styling": {"type": "string", "enum": list(store.STYLING)},
            "tokens": {
                "type": "object",
                "properties": {key: {"type": "string"} for key in store.TOKEN_KEYS},
                "additionalProperties": True,
            },
        },
        ["name"],
    ),
    tool(
        "search_records",
        "Before generating, search a design system by brief for up to 12 ranked reusable components or pages. Use get_record with recordId set to a result's id to retrieve its implementation.",
        {
            "systemId": {"type": "string", "minLength": 1},
            "query": {"type": "string", "minLength": 1},
            "kind": {"type": "string", "enum": ["component", "page"]},
        },
        ["systemId", "query"],
    ),
    tool(
        "list_records",
        "List components or pages in a system, or across the whole Folio library when systemId is omitted. kind is component or page. Optional query filters by name or description.",
        {
            "systemId": {"type": "string", "description": "Optional system id. Omit to search across all saved systems."},
            "kind": {"type": "string", "enum": ["component", "page"]},
            "query": {"type": "string", "description": "Optional search filter on name or description."},
        },
        [],
    ),
    tool(
        "get_record",
        "Read one component or page by recordId or by name, including the system it belongs to (and for a page, its referenced region components). Use this when they name a dropdown, a card, a page, or any other saved record.",
        {
            "recordId": {"type": "string", "description": "Record id from list_records or get_system."},
            "name": {"type": "string", "description": "Component or page name when recordId is omitted."},
            "systemId": {"type": "string", "description": "Optional system id to narrow lookup by name."},
            "systemName": {"type": "string", "description": "Optional system name to narrow lookup by name."},
            "kind": {"type": "string", "enum": ["component", "page"]},
        },
        [],
    ),
    tool(
        "save_record",
        "Create or update a component or a page. Matching system, kind, and name updates the existing record. A component contract has parts, variants, states, and optional code/styles. A page contract has regions, each naming a component, plus optional code/styles and child components.",
        {
            "systemId": {"type": "string"},
            "recordId": {"type": "string"},
            "requestId": {"type": "string", "description": "Reuse for retries of this exact save."},
            "expectedUpdatedAt": {"type": "string", "description": "Reject edits if the current updatedAt differs."},
            "kind": {"type": "string", "enum": ["component", "page"]},
            "name": {"type": "string"},
            "description": {"type": "string"},
            "contract": {"type": "object"},
            "components": {"type": "array", "description": "Create missing child components atomically with the page. Matching components are reused unchanged."},
        },
        ["systemId", "kind", "name", "description"],
    ),
    tool(
        "design",
        "Generate a design system, component, or page from a brief using Folio's AI/designer. The brief is kept verbatim. Pass current to revise an existing design without losing prior edits. This does not save; save with save_system or save_record.",
        {
            "kind": {"type": "string", "enum": ["system", "component", "page"], "description": "What to generate. Defaults to component or page."},
            "useBuiltin": {"type": "boolean"},
            "strictProvider": {"type": "boolean"},
            "brief": {"type": "string", "description": "What to design, in the user's words."},
            "instruction": {"type": "string", "description": "A revision, such as adding a field or making it dark mode. Optional."},
            "systemId": {"type": "string", "description": "Optional design system id for styling context."},
            "current": {"type": "object", "description": "Previous design object to revise incrementally. Optional."},
        },
        ["brief"],
    ),
    tool(
        "delete_record",
        "Delete one component or page by id.",
        {"recordId": {"type": "string"}},
        ["recordId"],
    ),
    tool(
        "delete_system",
        "Delete a design system and every component and page in it.",
        {"systemId": {"type": "string"}},
        ["systemId"],
    ),
]


def text_result(payload: Any, is_error: bool = False) -> dict:
    result: dict[str, Any] = {"content": [{"type": "text", "text": json.dumps(payload, indent=2)}]}
    if is_error:
        result["isError"] = True
    return result


def permitted(name, role):
    if role in ("owner", "admin"):
        return True
    if role == "editor" and name in {"design", "save_system", "save_record"}:
        return True
    return name in {"list_records", "list_systems", "get_system", "get_record", "search_records"}


def call_tool(name: str, arguments: dict, user_id: str, actor=None, role="owner") -> dict:
    if not permitted(name, role):
        return text_result({"error": "Insufficient workspace permissions."}, is_error=True)
    arguments = arguments or {}
    if name == "design":
        try:
            return text_result(generation.generate(user_id, arguments, actor))
        except vault.VaultError:
            return text_result({"error": "AI key storage unavailable."}, is_error=True)
        except (ValueError, orchestrator.ProviderError, plans.LimitReached) as error:
            return text_result({"error": str(error)}, is_error=True)
    if name == "list_systems":
        return text_result(store.list_systems(user_id))
    if name == "get_system":
        system = None
        if arguments.get("systemId"):
            system = store.get_system(str(arguments["systemId"]), user_id)
        elif arguments.get("name"):
            system = store.find_system_by_name(str(arguments["name"]), user_id)
        if not system:
            return text_result({"error": "No system with that id or name."}, is_error=True)
        system = dict(system)
        system["records"] = store.list_records(system["id"], user_id)
        return text_result(system)
    if name == "save_system":
        title = str(arguments.get("name") or "").strip()
        if not title:
            return text_result({"error": "A system needs a name."}, is_error=True)
        library = arguments.get("library") if arguments.get("library") in store.LIBRARIES else "shadcn"
        styling = arguments.get("styling") if arguments.get("styling") in store.STYLING else "tailwind"
        existing = store.get_system(str(arguments["systemId"]), user_id) if arguments.get("systemId") else store.find_system_by_name(title, user_id)
        if existing:
            patch: dict[str, Any] = {"name": title}
            if "library" in arguments:
                patch["library"] = library
            if "styling" in arguments:
                patch["styling"] = styling
            if "tokens" in arguments:
                merged = dict(existing["tokens"])
                if isinstance(arguments["tokens"], dict):
                    merged.update(arguments["tokens"])
                patch["tokens"] = merged
            saved = store.update_system(existing["id"], user_id, patch)
        else:
            try:
                saved = store.create_system(user_id, title, library, styling, arguments.get("tokens"))
            except plans.LimitReached as error:
                return text_result({"error": str(error), "code": "plan_limit"}, is_error=True)
        return text_result(saved)
    if name == "search_records":
        system_id = arguments.get("systemId")
        query = arguments.get("query")
        kind = arguments.get("kind")
        if not all(isinstance(v, str) and v.strip() for v in (system_id, query)) or kind not in (None, "component", "page"):
            return text_result({"error": "Provide systemId, query and optionally kind (component or page)."}, is_error=True)
        return text_result(discovery.search(user_id, system_id.strip(), query, kind))
    if name == "list_records":
        kind = arguments.get("kind")
        kind_filter = kind if kind in ("component", "page") else None
        query = str(arguments.get("query") or "").strip() or None
        system_id = str(arguments.get("systemId") or "").strip()
        if system_id:
            return text_result(store.list_records(system_id, user_id, kind_filter, query))
        return text_result(store.list_all_records(user_id, kind_filter, query))
    if name == "get_record":
        record = store.find_record_for_user(
            user_id,
            record_id=str(arguments.get("recordId") or "").strip() or None,
            name=str(arguments.get("name") or "").strip() or None,
            system_id=str(arguments.get("systemId") or "").strip() or None,
            system_name=str(arguments.get("systemName") or "").strip() or None,
            kind=arguments.get("kind") if arguments.get("kind") in ("component", "page") else None,
        )
        if not record:
            return text_result({"error": "No record with that id or name."}, is_error=True)
        system = store.get_system(record["systemId"], user_id)
        payload: dict[str, Any] = {"record": record, "system": system}
        if record["kind"] == "page":
            payload["components"] = page_components(user_id, record)
        return text_result(payload)
    if name == "save_record":
        try:
            if not arguments.get("systemId"):
                raise ValueError("systemId is required.")
            result = registry.save(user_id, registry.parse_save(arguments))
            return text_result(result if result["components"] else result["record"])
        except (ValueError, registry.NotFound, registry.Conflict) as error:
            return text_result({"error": str(error)}, is_error=True)
    if name == "delete_record":
        removed = store.delete_record(str(arguments.get("recordId") or ""), user_id)
        return text_result({"deleted": removed})
    if name == "delete_system":
        removed = store.delete_system(str(arguments.get("systemId") or ""), user_id)
        return text_result({"deleted": removed})
    return text_result({"error": f"Unknown tool {name}."}, is_error=True)


TOOL_SCOPES = {
    **dict.fromkeys(("list_systems","get_system","list_records","get_record","search_records"), "catalog:read"),
    "save_system": "draft:write", "save_record": "draft:write", "design": "generate",
}


def handle(message: dict, user_id: str, actor=None, role="owner", scopes=None) -> dict | None:
    def visible(name):
        return permitted(name, role) and (scopes is None or TOOL_SCOPES.get(name) in scopes)

    method = message.get("method")
    request_id = message.get("id")
    if method in ("notifications/initialized", "notifications/cancelled"):
        return None
    if request_id is None:
        return None
    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {
                "protocolVersion": PROTOCOL,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "folio", "version": "0.2.0"},
            },
        }
    if method == "ping":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": request_id, "result": {"tools": [item for item in TOOLS if visible(item["name"])]}}
    if method == "tools/call":
        params = message.get("params") or {}
        if not isinstance(params, dict) or not isinstance(params.get("arguments", {}), dict):
            return {"jsonrpc":"2.0", "id":request_id, "error":{"code":-32602,"message":"Invalid parameters."}}
        name = str(params.get("name") or "")
        if not visible(name):
            result = text_result({"error":"Insufficient workspace permissions or MCP scope."}, is_error=True)
        else:
            result = call_tool(name, params.get("arguments", {}), user_id, actor, role)
        return {"jsonrpc": "2.0", "id": request_id, "result": result}
    return {
        "jsonrpc": "2.0",
        "id": request_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }
