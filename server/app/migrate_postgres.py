"""Copy a consistent Folio SQLite snapshot into a new PostgreSQL schema."""
import argparse
import re
import sqlite3
from collections import Counter
from contextlib import closing
from pathlib import Path

from psycopg import sql

from . import administration, operations, plans, postgres, store, tenancy

DDL = Path(__file__).with_name("migrations") / "001_catalog.sql"


def schema_sql():
    files = [DDL, *(DDL.with_name(name) for name in (
        "002_directory.sql", "003_mfa.sql", "004_oauth.sql", "005_security.sql"
    ))]
    return "\n".join(path.read_text() for path in files) + """
        INSERT INTO schema_versions VALUES (2,now()),(3,now()),(4,now()),(5,now());
    """


TRANSIENT = {"session_details","oauth_requests","oauth_grants","directory_states", "mfa_sessions","sessions", "challenges", "email_codes", "github_pending"}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def permissions(source, target):
    users = source.execute("SELECT id FROM users").fetchall()
    workspaces = source.execute("SELECT id,org FROM workspaces").fetchall()
    for (uid,) in users:
        def access(db):
            return {s["id"]: (s["role"], administration.owns_organization(db, s["org"], uid))
                    for s in tenancy.spaces(db, uid)}
        require(access(source) == access(target), "Workspace access mismatch")
    for wid, _ in workspaces:
        require(plans.describe(source, wid) == plans.describe(target, wid), "Plan mismatch")
    return len(users), len(workspaces)


def migrate(commit=False, verify=False):
    require(not (commit and verify), "Verification cannot commit")
    with closing(operations.reader()) as source, postgres.Connection() as target:
        source.execute("BEGIN")
        require(source.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "SQLite integrity failed")
        require(not source.execute("PRAGMA foreign_key_check").fetchone(), "SQLite foreign key violation")
        # Refuse to overwrite even an empty existing deployment.
        if verify:
            target.db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        else:
            target.db.execute("CREATE SCHEMA folio")
            target.db.execute(schema_sql())
        tables = [r[0] for r in target.db.execute("""SELECT table_name FROM information_schema.tables
                  WHERE table_schema='folio' AND table_name!='schema_versions' ORDER BY table_name""")]
        source_tables = {r[0] for r in source.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
        require(set(tables) - source_tables <= {"directory_states","directory_users","directory_tokens","mfa_factors","mfa_sessions","oauth_requests","oauth_grants","oauth_clients","session_details","security_events"} and source_tables <= set(tables), "Table mismatch")
        counts = {}
        order = re.findall(r'^CREATE TABLE "?([a-z_]+)', schema_sql().replace("IF NOT EXISTS ", ""), re.M)[1:]
        require(set(order) == set(tables), "Incomplete migration order")
        for table in order:
            name = sql.Identifier(table)
            if table not in source_tables:
                require(not target.db.execute(sql.SQL("SELECT 1 FROM {} LIMIT 1").format(name)).fetchone(), "Unexpected directory data")
                counts[table] = 0
                continue
            cursor = source.execute(f'SELECT * FROM "{table}"')
            columns = [c[0] for c in cursor.description]
            fields = sql.SQL(",").join(map(sql.Identifier, columns))
            require(set(columns) == {c.name for c in target.db.execute(
                sql.SQL("SELECT * FROM {} LIMIT 0").format(name)).description}, "Column mismatch: " + table)
            rows = [] if table in TRANSIENT else cursor.fetchall()
            if not verify:
                with target.db.cursor().copy(sql.SQL("COPY {} ({}) FROM STDIN").format(name, fields)) as copy:
                    for row in rows:
                        copy.write_row(row)
            received = target.db.execute(sql.SQL("SELECT {} FROM {}").format(fields, name))
            require(Counter(rows) == Counter(received), "Value mismatch: " + table)
            counts[table] = len(rows)
        for table in (() if verify else ("migration_runs", "workspace_audit")):
            target.db.execute(sql.SQL("""SELECT setval(pg_get_serial_sequence(%s,'id'),
                coalesce(max(id),1),max(id) IS NOT NULL) FROM {}""").format(sql.Identifier(table)), (table,))
        source.row_factory = sqlite3.Row
        users, spaces = permissions(source, target)
        store.check_postgres(target)
        if not commit:
            target.db.rollback()
        return dict(committed=commit, tables=len(counts), users=users, workspaces=spaces,
                    memberships=counts["workspace_members"], systems=counts["systems"], records=counts["records"],
                    grants=counts["release_grants"], runs=counts["migration_runs"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--verify", action="store_true", help="Compare an existing restored target without writing")
    mode.add_argument("--commit", action="store_true", help="Persist the verified schema in an empty target")
    try:
        options = parser.parse_args()
        print(migrate(options.commit, options.verify))
    except Exception as exc:
        raise SystemExit("Migration failed: " + type(exc).__name__ + ". Check target and schema compatibility.") from None
