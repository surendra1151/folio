"""SQLite implementation of an owner-scoped registry write transaction."""

import json
from contextlib import closing, contextmanager
from sqlite3 import Connection

from .. import plans, store
from .contracts import clean_tokens


class NotFound(Exception):
    pass


class Conflict(Exception):
    pass


@contextmanager
def transaction(owner: str):
    with closing(store.connect()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        yield Registry(db, owner)


class Registry:
    def __init__(self, db: Connection, owner: str):
        self.db = db
        self.owner = owner

    def replay(self, key: str, fingerprint: str) -> dict | None:
        receipt = self.db.execute(
            "SELECT * FROM registry_receipts WHERE owner_id=? AND request_id=?", (self.owner, key)
        ).fetchone()
        if not receipt:
            return None
        if receipt["fingerprint"] != fingerprint:
            raise Conflict("This request ID already belongs to a different save.")
        records = self.open_system(receipt["system_id"])
        return {"record": records.get(receipt["record_id"]),
                "components": [records.get(cid) for cid in json.loads(receipt["child_ids"])]}

    def remember(self, key: str, fingerprint: str, result: dict):
        record = result["record"]
        self.db.execute(
            """INSERT INTO registry_receipts (owner_id, request_id, fingerprint, system_id, record_id, child_ids)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (self.owner, key, fingerprint, record["systemId"], record["id"],
             json.dumps([c["id"] for c in result["components"]])),
        )

    def create_system(self, name: str, library: str, styling: str, tokens: object = None,
                      source: dict | None = None) -> str:
        plans.check_create(self.db, self.owner)
        stamp = store.now()
        target = store.new_id()
        self.db.execute(
            """INSERT INTO systems (id, owner_id, name, library, styling, tokens, created_at, updated_at, source)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (target, self.owner, name, library, styling, json.dumps(clean_tokens(tokens)),
             stamp, stamp, json.dumps(source) if source else None),
        )
        return target

    def has_system(self, name: str) -> bool:
        rows = self.db.execute("SELECT name FROM systems WHERE owner_id=?", (self.owner,))
        return any(row["name"].casefold() == name.casefold() for row in rows)

    def open_system(self, target: str) -> "SystemRecords":
        if not self.db.execute("SELECT 1 FROM systems WHERE id=? AND owner_id=?", (target, self.owner)).fetchone():
            raise NotFound("This system is not in the catalog.")
        return SystemRecords(self.db, target)


class SystemRecords:
    """Only constructed after the transaction has checked the system owner."""

    def __init__(self, db: Connection, target: str):
        self.db = db
        self.target = target

    def component_index(self):
        return list(self.db.execute("SELECT id,name FROM records WHERE system_id=? AND kind='component'", (self.target,)))

    def matching(self, kind: str, names: set[str]) -> dict[str, str]:
        if not names:
            return {}
        keys = {name.casefold() for name in names}
        rows = self.db.execute(
            "SELECT id, name FROM records WHERE system_id=? AND kind=? ORDER BY updated_at",
            (self.target, kind),
        )
        return {r["name"].casefold(): r["id"] for r in rows if r["name"].casefold() in keys}

    def get(self, record_id: str) -> dict:
        row = self.db.execute("SELECT * FROM records WHERE system_id=? AND id=?", (self.target, record_id)).fetchone()
        if not row:
            raise NotFound("This record is not in the selected system.")
        return store.record_out(row)

    def write(self, kind: str, name: str, description: str, contract: dict, *,
              existing: str | None = None, source: dict | None = None) -> str:
        stamp = store.now()
        if existing:
            self.db.execute(
                "UPDATE records SET name=?, description=?, contract=?, updated_at=? WHERE id=? AND system_id=?",
                (name, description, json.dumps(contract), stamp, existing, self.target),
            )
            return existing
        record_id = store.new_id()
        self.db.execute(
            """INSERT INTO records (id, system_id, kind, name, description, contract, created_at, updated_at, source)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (record_id, self.target, kind, name, description, json.dumps(contract), stamp, stamp,
             json.dumps(source) if source else None),
        )
        return record_id

    def touch(self):
        self.db.execute("UPDATE systems SET updated_at=? WHERE id=?", (store.now(), self.target))
