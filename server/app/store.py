import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "folio.db"

LIBRARIES = ("shadcn", "radix", "base-ui", "material", "ant-design", "none")
STYLING = ("tailwind", "css-modules", "css")

DEFAULT_TOKENS = {
    "canvas": "#f4f1ea",
    "ink": "#1c1917",
    "accent": "#1c1917",
    "line": "#e6e1d6",
    "radius": "10px",
    "space": "4px",
    "font": "Geist",
}

TOKEN_KEYS = tuple(DEFAULT_TOKENS)


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init() -> None:
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS systems (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              library TEXT NOT NULL,
              styling TEXT NOT NULL,
              tokens TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS records (
              id TEXT PRIMARY KEY,
              system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
              kind TEXT NOT NULL CHECK (kind IN ('component', 'page')),
              name TEXT NOT NULL,
              description TEXT NOT NULL,
              contract TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            """
        )


def empty_contract(kind: str) -> dict:
    if kind == "page":
        return {"parts": [], "variants": [], "states": [], "regions": []}
    return {"parts": [], "variants": ["default"], "states": ["default"], "regions": []}


def clean_contract(kind: str, value: object) -> dict:
    base = empty_contract(kind)
    if not isinstance(value, dict):
        return base
    parts = []
    for item in value.get("parts") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:80]
        role = str(item.get("role") or "").strip()[:240]
        if name:
            parts.append({"name": name, "role": role})
    regions = []
    for item in value.get("regions") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:80]
        component = str(item.get("component") or "").strip()[:80]
        if name:
            regions.append({"name": name, "component": component})
    variants = [str(item).strip()[:40] for item in (value.get("variants") or []) if str(item).strip()]
    states = [str(item).strip()[:40] for item in (value.get("states") or []) if str(item).strip()]
    base["parts"] = parts[:40]
    base["regions"] = regions[:40]
    base["variants"] = (variants or base["variants"])[:20]
    base["states"] = (states or base["states"])[:20]
    return base


def clean_tokens(value: object) -> dict:
    tokens = dict(DEFAULT_TOKENS)
    if isinstance(value, dict):
        for key in TOKEN_KEYS:
            raw = value.get(key)
            if isinstance(raw, str) and raw.strip():
                tokens[key] = raw.strip()[:40]
    return tokens


def system_out(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "library": row["library"],
        "styling": row["styling"],
        "tokens": json.loads(row["tokens"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def record_out(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "systemId": row["system_id"],
        "kind": row["kind"],
        "name": row["name"],
        "description": row["description"],
        "contract": json.loads(row["contract"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def list_systems() -> list[dict]:
    with connect() as conn:
        rows = conn.execute("SELECT * FROM systems ORDER BY updated_at DESC").fetchall()
    return [system_out(row) for row in rows]


def get_system(system_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM systems WHERE id = ?", (system_id,)).fetchone()
    return system_out(row) if row else None


def find_system_by_name(name: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM systems WHERE lower(name) = lower(?) ORDER BY updated_at DESC",
            (name.strip(),),
        ).fetchone()
    return system_out(row) if row else None


def create_system(name: str, library: str, styling: str) -> dict:
    stamp = now()
    system_id = new_id()
    with connect() as conn:
        conn.execute(
            "INSERT INTO systems (id, name, library, styling, tokens, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (system_id, name.strip(), library, styling, json.dumps(DEFAULT_TOKENS), stamp, stamp),
        )
    found = get_system(system_id)
    assert found
    return found


def update_system(system_id: str, patch: dict) -> dict | None:
    current = get_system(system_id)
    if not current:
        return None
    name = str(patch.get("name") or current["name"]).strip() or current["name"]
    library = patch.get("library") if patch.get("library") in LIBRARIES else current["library"]
    styling = patch.get("styling") if patch.get("styling") in STYLING else current["styling"]
    tokens = clean_tokens(patch["tokens"]) if "tokens" in patch else current["tokens"]
    with connect() as conn:
        conn.execute(
            "UPDATE systems SET name = ?, library = ?, styling = ?, tokens = ?, updated_at = ? WHERE id = ?",
            (name, library, styling, json.dumps(tokens), now(), system_id),
        )
    return get_system(system_id)


def delete_system(system_id: str) -> bool:
    with connect() as conn:
        cursor = conn.execute("DELETE FROM systems WHERE id = ?", (system_id,))
    return cursor.rowcount > 0


def list_records(system_id: str, kind: str | None = None) -> list[dict]:
    query = "SELECT * FROM records WHERE system_id = ?"
    args: list[str] = [system_id]
    if kind in ("component", "page"):
        query += " AND kind = ?"
        args.append(kind)
    query += " ORDER BY updated_at DESC"
    with connect() as conn:
        rows = conn.execute(query, args).fetchall()
    return [record_out(row) for row in rows]


def get_record(record_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute("SELECT * FROM records WHERE id = ?", (record_id,)).fetchone()
    return record_out(row) if row else None


def find_record(system_id: str, kind: str, name: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM records WHERE system_id = ? AND kind = ? AND lower(name) = lower(?) ORDER BY updated_at DESC",
            (system_id, kind, name.strip()),
        ).fetchone()
    return record_out(row) if row else None


def save_record(
    system_id: str,
    kind: str,
    name: str,
    description: str,
    contract: object,
    record_id: str | None = None,
) -> dict | None:
    if not get_system(system_id):
        return None
    cleaned = clean_contract(kind, contract)
    stamp = now()
    existing = get_record(record_id) if record_id else find_record(system_id, kind, name)
    if existing and existing["systemId"] == system_id:
        with connect() as conn:
            conn.execute(
                "UPDATE records SET kind = ?, name = ?, description = ?, contract = ?, updated_at = ? WHERE id = ?",
                (kind, name.strip(), description.strip(), json.dumps(cleaned), stamp, existing["id"]),
            )
        return get_record(existing["id"])
    record_id = new_id()
    with connect() as conn:
        conn.execute(
            "INSERT INTO records (id, system_id, kind, name, description, contract, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (record_id, system_id, kind, name.strip(), description.strip(), json.dumps(cleaned), stamp, stamp),
        )
    return get_record(record_id)


def delete_record(record_id: str) -> bool:
    with connect() as conn:
        cursor = conn.execute("DELETE FROM records WHERE id = ?", (record_id,))
    return cursor.rowcount > 0
