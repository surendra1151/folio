"""Owner-scoped catalog reads for discovery, generation, and MCP."""

from contextlib import closing

from .. import store


def metadata(user_id: str, system_id: str, kind: str | None = None):
    sql = """
        SELECT r.id, r.kind, r.name, r.description
        FROM records r JOIN systems s ON s.id = r.system_id
        WHERE s.owner_id = ? AND s.id = ?
    """
    args = [user_id, system_id]
    if kind:
        sql += " AND r.kind = ?"
        args.append(kind)

    with closing(store.connect()) as db:
        yield from db.execute(sql, args)


def records_by_id(owner: str, system_id: str, ids: list[str]) -> dict[str, dict]:
    if not ids:
        return {}
    placeholders = ",".join("?" for _ in ids)
    with closing(store.connect()) as db:
        rows = db.execute(
            f"""SELECT r.* FROM records r JOIN systems s ON s.id=r.system_id
                WHERE s.owner_id=? AND s.id=? AND r.id IN ({placeholders})""",
            [owner, system_id, *ids],
        )
        return {r["id"]: store.record_out(r) for r in rows}


def page_components(owner: str, page: dict) -> list[dict]:
    regions = page["contract"].get("regions") or []
    from .reuse import resolve

    target = page["systemId"]
    rows = list(metadata(owner, target, "component"))
    ids = list(dict.fromkeys(record["id"] for region in regions
               if (record := resolve(rows, region["component"], region.get("componentId")))))
    entries = records_by_id(owner, target, ids)
    return [entries[i] for i in ids if i in entries]
