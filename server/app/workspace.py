"""Small account-scoped projections for workspace navigation and dashboards."""

from contextlib import closing

from . import store

ENTRIES = """
    SELECT id, name, 'system' AS kind, id AS systemId, name AS systemName, updated_at
    FROM systems WHERE owner_id = :owner
    UNION ALL
    SELECT r.id, r.name, r.kind, s.id, s.name, r.updated_at
    FROM records r JOIN systems s ON s.id = r.system_id WHERE s.owner_id = :owner
"""


def entries(db, owner, query="", limit=6):
    rows = db.execute(f"""
        SELECT id, name, kind, systemId, systemName, updated_at AS updatedAt
        FROM ({ENTRIES})
        WHERE instr(lower(name), lower(:query)) > 0
        ORDER BY updated_at DESC, kind, id LIMIT :limit
    """, {"owner": owner, "query": query, "limit": limit})
    return [dict(row) for row in rows]


def overview(owner: str) -> dict:
    with closing(store.connect()) as db:
        db.execute("BEGIN")
        totals = db.execute("""
            SELECT count(DISTINCT s.id) AS systems,
                   count(*) FILTER (WHERE r.kind='component') AS components,
                   count(*) FILTER (WHERE r.kind='page') AS pages,
                   count(r.source) AS imported
            FROM systems s LEFT JOIN records r ON s.id=r.system_id WHERE s.owner_id=?
        """, (owner,)).fetchone()
        usage = db.execute("""
            SELECT r.id, r.name, s.id AS systemId, s.name AS systemName,
                   json_extract(r.source,'$.uses') AS uses
            FROM records r JOIN systems s ON s.id=r.system_id
            WHERE s.owner_id=? AND r.kind='component' AND r.source IS NOT NULL
            ORDER BY uses DESC, r.name LIMIT 10
        """, (owner,))
        return {"counts": dict(totals), "recent": entries(db, owner), "usage": [dict(r) for r in usage]}


def search(owner: str, query: str) -> list:
    with closing(store.connect()) as db:
        return entries(db, owner, query.strip(), limit=12)
