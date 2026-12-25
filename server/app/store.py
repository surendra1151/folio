import os
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
import hashlib
import json
import secrets
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import vault
from .registry.contracts import (
    DEFAULT_TOKENS, LIBRARIES, STYLING, TOKEN_KEYS, clean_contract, clean_tokens, empty_contract,
)

DB_PATH = DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "folio.db"

AI_PROVIDERS = ("openai", "anthropic", "gemini")


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def using_postgres():
    return DB_PATH == DEFAULT_DB and (
        bool(os.getenv("FOLIO_POSTGRES_DSN")) or DEFAULT_DB.with_name("postgres.enabled").is_file()
    )


def check_postgres(db, *, archive=False):
    version = db.execute("SELECT max(version) FROM schema_versions").fetchone()[0]
    if version != 5 and not (archive and version in (2, 3, 4)):
        raise RuntimeError("Unsupported PostgreSQL schema")
    for row in db.execute("SELECT user_id,provider,api_key,version FROM ai_settings"):
        if row["version"] != 1:
            raise vault.VaultError("Unknown key version.")
        vault.reveal(row["user_id"], row["provider"], row["api_key"])
    if version >= 3:
        for uid, sealed in db.execute("SELECT uid,sealed FROM mfa_factors"):
            vault.reveal(uid,"totp",sealed)
    for row in db.execute("SELECT org,provider,sealed FROM company_provider"):
        vault.reveal("company:" + row["org"], row["provider"], row["sealed"])


def connect():
    if using_postgres():
        from .postgres import Connection
        return Connection()
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init() -> None:
    from .key_admin import migrate_tokens
    if using_postgres():
        with connect() as db:
            check_postgres(db)
            migrate_tokens(db)
        return
    from . import tenancy
    with connect() as conn:
        conn.execute("PRAGMA secure_delete=ON")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              email TEXT NOT NULL UNIQUE,
              password_hash TEXT NOT NULL,
              created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              expires_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS mcp_tokens (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              token_value TEXT,
              created_at TEXT NOT NULL,
              revoked_at TEXT
            );
            CREATE TABLE IF NOT EXISTS systems (
              id TEXT PRIMARY KEY,
              owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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
            CREATE INDEX IF NOT EXISTS records_by_system_kind ON records(system_id, kind);
            CREATE TABLE IF NOT EXISTS registry_receipts (
              owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              request_id TEXT NOT NULL,
              fingerprint TEXT NOT NULL,
              system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
              record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
              child_ids TEXT NOT NULL,
              PRIMARY KEY(owner_id, request_id)
            );
            CREATE TABLE IF NOT EXISTS ai_settings (
              user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
              provider TEXT NOT NULL,
              model TEXT NOT NULL,
              api_key TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            """
        )
        columns = {row[1] for row in conn.execute("PRAGMA table_info(systems)").fetchall()}
        if "owner_id" not in columns:
            conn.execute("ALTER TABLE systems ADD COLUMN owner_id TEXT")
            conn.execute("DELETE FROM records WHERE system_id IN (SELECT id FROM systems WHERE owner_id IS NULL)")
            conn.execute("DELETE FROM systems WHERE owner_id IS NULL")
        for table in ("systems", "records"):
            if "source" not in {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN source TEXT")
        token_columns = {row[1] for row in conn.execute("PRAGMA table_info(mcp_tokens)").fetchall()}
        if "token_value" not in token_columns:
            conn.execute("ALTER TABLE mcp_tokens ADD COLUMN token_value TEXT")

        tenancy.migrate(conn)
        for migration in ("002_directory.sql", "003_mfa.sql", "004_oauth.sql", "005_security.sql"):
            conn.executescript((Path(__file__).parent / "migrations" / migration).read_text())
        for verb in ("UPDATE", "DELETE"):
            conn.execute(f"""CREATE TRIGGER IF NOT EXISTS security_events_no_{verb}
                BEFORE {verb} ON security_events BEGIN SELECT RAISE(ABORT,'Append only'); END""")
        migrate_tokens(conn)


def key_hint(key):
    return f"...{key[-4:]}" if len(key) >= 9 else "set"


def get_ai_settings(user_id: str, *, decrypt=False, provider=None) -> dict | None:
    fields = "provider, model, hint, updated_at" + (", api_key" if decrypt else "")
    with connect() as conn:
        row = conn.execute(f"SELECT {fields} FROM ai_settings WHERE user_id=?", (user_id,)).fetchone()
    if not row or (provider and row["provider"] != provider):
        return None
    result = dict(provider=row["provider"], model=row["model"], keyHint=row["hint"], updatedAt=row["updated_at"])
    if decrypt:
        result["apiKey"] = vault.reveal(user_id, row["provider"], row["api_key"])
    return result


def save_ai_settings(user_id: str, provider: str, model: str, api_key: str) -> dict:
    stamp = now()
    key = api_key.strip()
    with connect() as conn:
        if key:
            conn.execute(
                """
                INSERT INTO ai_settings (user_id, provider, model, api_key, updated_at, hint)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                  provider = excluded.provider, model = excluded.model, hint = excluded.hint,
                  api_key = excluded.api_key, updated_at = excluded.updated_at
                """,
                (user_id, provider, model.strip(), vault.seal(user_id, provider, key), stamp, key_hint(key)),
            )
        elif not conn.execute("UPDATE ai_settings SET model=?, updated_at=? WHERE user_id=? AND provider=?",
                              (model.strip(), stamp, user_id, provider)).rowcount:
            raise ValueError("Enter an API key for this provider.")
        if key:
            from . import security
            security.event(conn, user_id, "Personal AI credential saved")
        hint = conn.execute("SELECT hint FROM ai_settings WHERE user_id=?", (user_id,)).fetchone()[0]
    return dict(provider=provider, model=model.strip(), keyHint=hint, updatedAt=stamp)


def delete_ai_settings(user_id: str) -> None:
    with connect() as conn:
        if conn.execute("DELETE FROM ai_settings WHERE user_id = ?", (user_id,)).rowcount:
            from . import security
            security.event(conn, user_id, "Personal AI credential removed")


PASSWORDS = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)


def hash_password(password: str) -> str:
    return PASSWORDS.hash(password)


def needs_rehash(stored):
    return not stored.startswith("$argon2id$") or PASSWORDS.check_needs_rehash(stored)


def verify_password(password: str, stored: str) -> bool:
    if stored.startswith("$argon2id$"):
        try:
            return PASSWORDS.verify(stored,password)
        except (InvalidHashError, VerificationError):
            return False
    if "$" not in stored:
        return False
    current = stored.startswith("v2$")
    stored = stored.removeprefix("v2$")
    salt_hex, digest_hex = stored.split("$", 1)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), 600_000 if current else 200_000)
    return secrets.compare_digest(digest.hex(), digest_hex)


def secret_hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def create_user(email: str, password: str, setup=None, *, full_name="", username=None, verified=False) -> dict | None:
    from .tenancy import apply_setup
    extra = {}
    user_id = new_id()
    username = username or "user-" + user_id
    try:
        with connect() as conn:
            conn.execute(
                "INSERT INTO users (id, email, password_hash, created_at, full_name, username, verified) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (user_id, email, hash_password(password), now(), full_name, username, verified),
            )
            conn.execute("INSERT INTO workspaces VALUES(?,'Personal',NULL,?)",(user_id,user_id))
            if setup is not None:
                extra["workspaceId"] = apply_setup(conn, user_id, email, setup)
    except sqlite3.IntegrityError as exc:
        if str(exc) not in ("UNIQUE constraint failed: users.email", "UNIQUE constraint failed: users.username"):
            raise
        return None
    return {"id": user_id, "email": email, "fullName": full_name, "username": username, **extra}


def user_by_email(email: str) -> sqlite3.Row | None:
    with connect() as conn:
        return conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()


def open_session(user_id: str, label="Unknown browser", method="Password") -> str:
    from . import security
    raw = secrets.token_urlsafe(32)
    expires = (datetime.now(timezone.utc) + timedelta(seconds=security.ABSOLUTE)).isoformat()
    with connect() as conn:
        conn.execute("INSERT INTO sessions VALUES(?,?,?)", (secret_hash(raw), user_id, expires))
        security.attach(conn, raw, user_id, label, method, method + " accepted")
    return raw


def user_from_session(raw: str) -> dict | None:
    from . import security
    session = security.authenticate(raw)
    return session[0] if session else None


def close_session(raw: str) -> None:
    from . import security
    with connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        digest = secret_hash(raw)
        row = conn.execute("""SELECT s.user_id,d.device FROM sessions s JOIN session_details d
                              ON d.digest=s.token_hash WHERE s.token_hash=?""", (digest,)).fetchone()
        conn.execute("DELETE FROM sessions WHERE token_hash=?", (digest,))
        if row:
            security.event(conn, row[0], "Signed out", row[1])


def issue_mcp_token(user_id: str, workspace: str | None = None) -> str:
    from . import administration, plans
    raw = secrets.token_urlsafe(32)
    stamp = now()
    with connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        plans.require_feature(conn, workspace or user_id, "mcp")
        replaced = conn.execute("UPDATE mcp_tokens SET revoked_at = ?, token_value=NULL WHERE user_id = ? AND workspace = ? AND revoked_at IS NULL", (stamp, user_id, workspace or user_id))
        conn.execute(
            "INSERT INTO mcp_tokens (token_hash, user_id, token_value, created_at, workspace, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)",
            (secret_hash(raw), user_id, vault.seal(user_id,"mcp:"+ (workspace or user_id),raw), stamp, workspace or user_id),
        )
        administration.audit(conn, workspace or user_id, user_id,
                             "MCP token replaced" if replaced.rowcount else "MCP token created", "Workspace access")
    return raw


def user_from_mcp_token(raw: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            """
            SELECT users.id, users.email,workspace FROM mcp_tokens
            JOIN users ON users.id = mcp_tokens.user_id
            WHERE mcp_tokens.token_hash = ? AND mcp_tokens.revoked_at IS NULL
            """,
            (secret_hash(raw),),
        ).fetchone()
    return dict(row) if row else None


def mcp_token_status(user_id: str, workspace: str | None = None) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT token_value, created_at FROM mcp_tokens WHERE user_id = ? AND workspace = ? AND revoked_at IS NULL ORDER BY created_at DESC",
            (user_id, workspace or user_id),
        ).fetchone()
    if not row:
        return None
    value = row["token_value"]
    token = vault.reveal(user_id,"mcp:"+(workspace or user_id),value) if value else None
    return {"createdAt": row["created_at"], "token": token}


def revoke_mcp_token(user_id: str, workspace: str | None = None) -> None:
    from . import administration
    with connect() as conn:
        updated = conn.execute(
            "UPDATE mcp_tokens SET revoked_at = ?, token_value=NULL WHERE user_id = ? AND workspace = ? AND revoked_at IS NULL",
            (now(), user_id, workspace or user_id),
        )
        if updated.rowcount:
            from . import security
            security.event(conn, user_id, "Legacy MCP token revoked")
            administration.audit(conn, workspace or user_id, user_id, "MCP token revoked", "Workspace access")


def system_out(row: sqlite3.Row) -> dict:
    return {
        **({"source": json.loads(row["source"])} if row["source"] else {}),
        "id": row["id"],
        "name": row["name"],
        "library": row["library"],
        "styling": row["styling"],
        "tokens": clean_tokens(json.loads(row["tokens"])),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def record_out(row: sqlite3.Row) -> dict:
    return {
        **({"source": json.loads(row["source"])} if row["source"] else {}),
        "id": row["id"],
        "systemId": row["system_id"],
        "kind": row["kind"],
        "name": row["name"],
        "description": row["description"],
        "contract": json.loads(row["contract"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def list_systems(owner_id: str) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM systems WHERE owner_id = ? ORDER BY updated_at DESC",
            (owner_id,),
        ).fetchall()
    return [system_out(row) for row in rows]


def get_system(system_id: str, owner_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM systems WHERE id = ? AND owner_id = ?",
            (system_id, owner_id),
        ).fetchone()
    return system_out(row) if row else None


def find_system_by_name(name: str, owner_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM systems WHERE owner_id = ? AND lower(name) = lower(?) ORDER BY updated_at DESC",
            (owner_id, name.strip()),
        ).fetchone()
    return system_out(row) if row else None


def create_system(owner_id: str, name: str, library: str, styling: str, tokens: object = None) -> dict:
    from .registry.repository import transaction

    with transaction(owner_id) as registry:
        system_id = registry.create_system(name.strip(), library, styling, tokens)
    found = get_system(system_id, owner_id)
    assert found
    return found


def update_system(system_id: str, owner_id: str, patch: dict) -> dict | None:
    current = get_system(system_id, owner_id)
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
    return get_system(system_id, owner_id)


def delete_system(system_id: str, owner_id: str) -> bool:
    with connect() as conn:
        cursor = conn.execute("DELETE FROM systems WHERE id = ? AND owner_id = ?", (system_id, owner_id))
    return cursor.rowcount > 0


def list_all_records(owner_id: str, kind: str | None = None, query: str | None = None) -> list[dict]:
    sql = """
        SELECT records.*, systems.name AS system_name, systems.library AS system_library,
               systems.styling AS system_styling, systems.tokens AS system_tokens
        FROM records
        JOIN systems ON systems.id = records.system_id
        WHERE systems.owner_id = ?
    """
    args: list[str] = [owner_id]
    if kind in ("component", "page"):
        sql += " AND records.kind = ?"
        args.append(kind)
    if query and query.strip():
        needle = f"%{query.strip().lower()}%"
        sql += " AND (lower(records.name) LIKE ? OR lower(records.description) LIKE ? OR lower(systems.name) LIKE ?)"
        args.extend([needle, needle, needle])
    sql += " ORDER BY records.updated_at DESC"
    with connect() as conn:
        rows = conn.execute(sql, args).fetchall()
    out = []
    for row in rows:
        item = record_out(row)
        item["systemName"] = row["system_name"]
        item["systemLibrary"] = row["system_library"]
        item["systemStyling"] = row["system_styling"]
        item["systemTokens"] = clean_tokens(json.loads(row["system_tokens"]))
        out.append(item)
    return out


def list_records(system_id: str, owner_id: str, kind: str | None = None, query: str | None = None) -> list[dict]:
    if not get_system(system_id, owner_id):
        return []
    sql = "SELECT * FROM records WHERE system_id = ?"
    args: list[str] = [system_id]
    if kind in ("component", "page"):
        sql += " AND kind = ?"
        args.append(kind)
    if query and query.strip():
        needle = f"%{query.strip().lower()}%"
        sql += " AND (lower(name) LIKE ? OR lower(description) LIKE ?)"
        args.extend([needle, needle])
    sql += " ORDER BY updated_at DESC"
    with connect() as conn:
        rows = conn.execute(sql, args).fetchall()
    return [record_out(row) for row in rows]


def get_record(record_id: str, owner_id: str) -> dict | None:
    with connect() as conn:
        row = conn.execute(
            """
            SELECT records.* FROM records
            JOIN systems ON systems.id = records.system_id
            WHERE records.id = ? AND systems.owner_id = ?
            """,
            (record_id, owner_id),
        ).fetchone()
    return record_out(row) if row else None


def find_record_for_user(
    owner_id: str,
    record_id: str | None = None,
    name: str | None = None,
    system_id: str | None = None,
    system_name: str | None = None,
    kind: str | None = None,
) -> dict | None:
    if record_id:
        return get_record(record_id, owner_id)
    if not name or not name.strip():
        return None
    target_system_id = system_id
    if not target_system_id and system_name and system_name.strip():
        found_system = find_system_by_name(system_name, owner_id)
        if not found_system:
            return None
        target_system_id = found_system["id"]
    sql = """
        SELECT records.* FROM records
        JOIN systems ON systems.id = records.system_id
        WHERE systems.owner_id = ? AND lower(records.name) = lower(?)
    """
    args: list[str] = [owner_id, name.strip()]
    if target_system_id:
        sql += " AND records.system_id = ?"
        args.append(target_system_id)
    if kind in ("component", "page"):
        sql += " AND records.kind = ?"
        args.append(kind)
    sql += " ORDER BY records.updated_at DESC"
    with connect() as conn:
        row = conn.execute(sql, args).fetchone()
    return record_out(row) if row else None


def save_record(
    owner_id: str,
    system_id: str,
    kind: str,
    name: str,
    description: str,
    contract: object = None,
    record_id: str | None = None,
) -> dict | None:
    """Compatibility entry point for local callers. Use registry.service for new commands."""
    from .registry import service

    try:
        return service.save(owner_id, service.parse_save({
            "systemId": system_id, "recordId": record_id, "kind": kind,
            "name": name, "description": description, "contract": contract,
        }))["record"]
    except service.NotFound:
        return None


def delete_record(record_id: str, owner_id: str) -> bool:
    current = get_record(record_id, owner_id)
    if not current:
        return False
    with connect() as conn:
        cursor = conn.execute("DELETE FROM records WHERE id = ?", (record_id,))
    return cursor.rowcount > 0
