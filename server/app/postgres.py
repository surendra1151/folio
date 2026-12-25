"""PostgreSQL storage boundary for the catalog's qmark SQL and sqlite-style rows."""
import os
import re
import sqlite3

import psycopg
from psycopg import sql


def raw(schema="folio"):
    dsn = os.getenv("FOLIO_POSTGRES_DSN")
    if not dsn:
        from .store import DEFAULT_DB
        if not DEFAULT_DB.with_name("postgres.enabled").is_file():
            raise RuntimeError("PostgreSQL is not configured")
        dsn = psycopg.conninfo.make_conninfo(host=str(DEFAULT_DB.with_name("pg-local")),
                                            dbname="folio_local", user="folio_api")
    connection = psycopg.connect(dsn, connect_timeout=5)
    connection.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
    connection.commit()
    return connection


def rows(cursor):
    names = [c.name for c in cursor.description or ()]
    positions = {name: i for i, name in enumerate(names)}

    class Row(tuple):
        def keys(self):
            return names

        def __getitem__(self, key):
            return super().__getitem__(positions[key] if isinstance(key, str) else key)

    return Row


class Connection:
    def __init__(self, schema="folio"):
        self.db = raw(schema)
        self.db.row_factory = rows

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return self.db.__exit__(*args)

    def rollback(self):
        self.db.rollback()

    def close(self):
        self.db.close()

    def execute(self, statement, params=()):
        text = statement.strip()
        if text == "BEGIN IMMEDIATE":
            # Preserve the existing serialization of quota, role and release checks.
            return self.db.execute("SELECT pg_advisory_xact_lock(506071)")
        if text == "BEGIN":
            return self.db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        text = text.replace("json_extract(r.source,'$.uses')", "(r.source::jsonb->>'uses')::bigint")
        text = text.replace("instr(", "strpos(")
        text = text.replace("ORDER BY o.name,w.name", "ORDER BY o.name NULLS FIRST,w.name")
        text = re.sub(r'\b(systemId|systemName|updatedAt|githubRun|domainsOnly|googleOnly|lastRun|fullName)\b', r'"\1"', text)
        if params:
            text = text.replace("%", "%%")
            if isinstance(params, dict):
                text = re.sub(r"(?<!:):(\w+)", r"%(\1)s", text)
            else:
                text = text.replace("?", "%s")
                params = tuple(int(x) if isinstance(x, bool) else x for x in params)
        try:
            return self.db.execute(text, params or None)
        except psycopg.IntegrityError as exc:
            field = {"users_email_key":"email", "unique_username":"username"}.get(exc.diag.constraint_name)
            message = "UNIQUE constraint failed: users." + field if field else "Catalog constraint failed"
            raise sqlite3.IntegrityError(message) from None
