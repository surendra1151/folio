"""MCP over HTTP. Coding tools call these tools to read and update the catalog."""

import json
from typing import Any

from . import design, store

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
        "List the design systems in this Folio account. The token is the account, not one system. Pick a system here, then a component or a page.",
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
            "tokens": {"type": "object"},
        },
        ["name"],
    ),
    tool(
        "list_records",
        "List components or pages in a system. kind is component or page. Omit kind to list both.",
        {
            "systemId": {"type": "string"},
            "kind": {"type": "string", "enum": ["component", "page"]},
        },
        ["systemId"],
    ),
    tool(
        "get_record",
        "Read one component or page the user asked for, including the system it belongs to. Use this when they name a dropdown, a card, a page, or any other saved record.",
        {"recordId": {"type": "string"}},
        ["recordId"],
    ),
    tool(
        "save_record",
        "Create or update a component or a page. Matching system, kind, and name updates the existing record. A component contract has parts, variants, and states. A page contract has regions, each naming a component.",
        {
            "systemId": {"type": "string"},
            "recordId": {"type": "string"},
            "kind": {"type": "string", "enum": ["component", "page"]},
            "name": {"type": "string"},
            "description": {"type": "string"},
            "contract": {"type": "object"},
        },
        ["systemId", "kind", "name", "description"],
    ),
    tool(
        "design",
        "Design a component or a page from a brief. The brief is kept verbatim. Named buttons, fields, and options stay in the contract. This does not save. Save it with save_record into the system the user chose.",
        {
            "brief": {"type": "string", "description": "What to design, in the user's words."},
            "instruction": {"type": "string", "description": "A revision, such as adding a field. Optional."},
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


def text_result(payload: Any) -> dict:
    return {"content": [{"type": "text", "text": json.dumps(payload, indent=2)}]}


def call_tool(name: str, arguments: dict, user_id: str) -> dict:
    arguments = arguments or {}
    if name == "design":
        brief = str(arguments.get("brief") or "").strip()
        try:
            return text_result(design.design(brief, str(arguments.get("instruction") or "")))
        except ValueError as error:
            return text_result({"error": str(error)})
    if name == "list_systems":
        return text_result(store.list_systems(user_id))
    if name == "get_system":
        system = None
        if arguments.get("systemId"):
            system = store.get_system(str(arguments["systemId"]), user_id)
        elif arguments.get("name"):
            system = store.find_system_by_name(str(arguments["name"]), user_id)
        if not system:
            return text_result({"error": "No system with that id or name."})
        system = dict(system)
        system["records"] = store.list_records(system["id"], user_id)
        return text_result(system)
    if name == "save_system":
        title = str(arguments.get("name") or "").strip()
        if not title:
            return text_result({"error": "A system needs a name."})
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
            saved = store.create_system(user_id, title, library, styling)
            if isinstance(arguments.get("tokens"), dict):
                saved = store.update_system(saved["id"], user_id, {"tokens": arguments["tokens"]})
        return text_result(saved)
    if name == "list_records":
        kind = arguments.get("kind")
        return text_result(store.list_records(str(arguments.get("systemId") or ""), user_id, kind if kind in ("component", "page") else None))
    if name == "get_record":
        record = store.get_record(str(arguments.get("recordId") or ""), user_id)
        if not record:
            return text_result({"error": "No record with that id."})
        system = store.get_system(record["systemId"], user_id)
        return text_result({"record": record, "system": system})
    if name == "save_record":
        kind = arguments.get("kind")
        title = str(arguments.get("name") or "").strip()
        description = str(arguments.get("description") or "").strip()
        system_id = str(arguments.get("systemId") or "")
        if kind not in ("component", "page") or not title or not description:
            return text_result({"error": "kind, name, and description are required."})
        saved = store.save_record(
            user_id,
            system_id,
            kind,
            title,
            description,
            arguments.get("contract") or {},
            str(arguments["recordId"]) if arguments.get("recordId") else None,
        )
        if not saved:
            return text_result({"error": "No system with that id."})
        return text_result(saved)
    if name == "delete_record":
        removed = store.delete_record(str(arguments.get("recordId") or ""), user_id)
        return text_result({"deleted": removed})
    if name == "delete_system":
        removed = store.delete_system(str(arguments.get("systemId") or ""), user_id)
        return text_result({"deleted": removed})
    return text_result({"error": f"Unknown tool {name}."})


def handle(message: dict, user_id: str) -> dict | None:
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
        return {"jsonrpc": "2.0", "id": request_id, "result": {"tools": TOOLS}}
    if method == "tools/call":
        params = message.get("params") or {}
        result = call_tool(str(params.get("name") or ""), params.get("arguments") or {}, user_id)
        return {"jsonrpc": "2.0", "id": request_id, "result": result}
    return {
        "jsonrpc": "2.0",
        "id": request_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }
