"""One generation request path for Studio and agent clients."""

from .registry import reuse
from . import design, orchestrator, store


def generate(owner: str, payload: dict, actor=None) -> dict:
    brief = payload.get("brief")
    if not isinstance(brief, str) or not brief.strip() or len(brief.strip()) > 4000:
        raise ValueError("Provide a brief of up to 4000 characters.")
    brief = brief.strip()
    instruction = str(payload.get("instruction") or "").strip()
    if len(instruction) > 4000:
        raise ValueError("instruction is too long.")
    kind = payload.get("kind")
    if kind not in ("system", "component", "page"):
        kind = "page" if design.layout_of(brief) == "page" else "component"
    system_id = str(payload.get("systemId") or "").strip()
    system = store.get_system(system_id, owner) if system_id else None
    if system_id and not system:
        raise ValueError("This system is not in the catalog.")
    if kind == "page":
        check = reuse.report(owner, system_id, brief, [], [])
        if check["missing"]:
            raise ValueError("Save these components in the selected system first: " + ", ".join(check["missing"]))
    result = orchestrator.run(
        kind, brief, instruction, system=system,
        current=payload.get("current") if isinstance(payload.get("current"), dict) else None,
        user_id=owner, actor=actor, use_builtin=payload.get("useBuiltin") is True,
        strict_provider=payload.get("strictProvider") is True,
    )
    if kind == "page":
        regions = result["contract"].get("regions", [])
        for region in regions:
            # Generated IDs are untrusted. Bind each name using this system only.
            region.pop("componentId", None)
        children = [c for c in result.get("components", []) if isinstance(c,dict) and isinstance(c.get("name"),str)]
        report = reuse.report(owner, system_id, brief, regions, [c["name"] for c in children], result["contract"].get("code",""))
        links = {reuse.key(e["name"]): e["record"] for e in report["entries"] if e["record"]}
        for region in regions:
            linked = links.get(reuse.key(region["component"]))
            if linked:
                region.update(componentId=linked["id"], component=linked["name"])
        result["components"] = [c for c in children if reuse.key(c["name"]) not in links]
        result["reuse"] = report
    return result
