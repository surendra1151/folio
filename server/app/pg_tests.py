"""Run application tests in unique, disposable PostgreSQL schemas."""
import os
import unittest
import uuid
from pathlib import Path

from psycopg import sql
from . import postgres, store


def run():
    schemas = {}
    init, connect = store.init, store.connect
    original = store.DB_PATH

    def schema():
        if store.DB_PATH == original:
            raise RuntimeError("Test did not select a temporary catalog")
        return schemas[store.DB_PATH]

    def setup():
        if store.DB_PATH not in schemas:
            schemas[store.DB_PATH] = "test_" + uuid.uuid4().hex
            with postgres.raw(schema()) as db:
                db.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema())))
                from .migrate_postgres import schema_sql
                db.execute(schema_sql())
        with store.connect() as db:
            store.check_postgres(db)

    store.init = setup
    store.connect = lambda: postgres.Connection(schema())
    try:
        suite = unittest.TestSuite()
        for file in sorted(Path("tests").glob("test_*.py")):
            if file.stem != "test_operations":  # exercises SQLite file damage
                tests = unittest.defaultTestLoader.discover("tests", pattern=file.name)
                for module in tests:
                    for group in module:
                        for test in group:
                            if test._testMethodName not in ("test_legacy_migration", "test_migrate_legacy_grants_once"):
                                suite.addTest(test)
        return unittest.TextTestRunner().run(suite).wasSuccessful()
    finally:
        store.init, store.connect = init, connect
        for name in schemas.values():
            with postgres.raw() as db:
                db.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(name)))


if __name__ == "__main__":
    if not os.getenv("FOLIO_POSTGRES_DSN"):
        raise SystemExit("Set FOLIO_POSTGRES_DSN to a disposable test database")
    raise SystemExit(not run())
