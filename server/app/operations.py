"""Read-only readiness probe and isolated SQLite backup rehearsal."""
import sqlite3
from contextlib import closing
from time import monotonic

from . import store


def reader():
    return sqlite3.connect(store.DB_PATH.resolve().as_uri() + "?mode=ro", uri=True, timeout=0.5)


def probe(db):
    # Check the schema even on an empty installation.
    db.execute("""SELECT u.id, w.id, s.id, r.id, r.contract
                  FROM users u, workspaces w, systems s, records r, sessions t
                  WHERE s.owner_id=w.id AND r.system_id=s.id AND t.user_id=u.id LIMIT 0""")
    db.execute("SELECT id FROM workspaces LIMIT 1").fetchone()
    db.execute("SELECT public_id,last_seen FROM session_details LIMIT 0")
    db.execute("SELECT uid,event,occurred FROM security_events LIMIT 0")


def ready():
    if store.using_postgres():
        import psycopg
        try:
            with store.connect() as db:
                probe(db)
                return db.execute("SELECT max(version) FROM schema_versions").fetchone()[0] == 5
        except psycopg.Error:
            return False
    try:
        with closing(reader()) as db:
            probe(db)
        return True
    except (OSError, sqlite3.Error):
        return False


def restore_drill():
    started = monotonic()
    with closing(reader()) as live, closing(sqlite3.connect(":memory:")) as snapshot, \
            closing(sqlite3.connect(":memory:")) as restored:
        probe(live)
        live.backup(snapshot)
        snapshot.backup(restored)
        probe(restored)
        if restored.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Database integrity check failed")
        if restored.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Broken foreign keys")
        if snapshot.execute("SELECT sql FROM sqlite_master ORDER BY rowid").fetchall() != \
                restored.execute("SELECT sql FROM sqlite_master ORDER BY rowid").fetchall():
            raise ValueError("Schema mismatch")
        tables = snapshot.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        for (name,) in tables:
            query = 'SELECT * FROM "' + name.replace('"', '""') + '"'
            if snapshot.execute(query).fetchall() != restored.execute(query).fetchall():
                raise ValueError("Restored rows differ")
        return {"tables": len(tables), "elapsed_ms": round((monotonic() - started) * 1000)}


if __name__ == "__main__":
    print(restore_drill())
