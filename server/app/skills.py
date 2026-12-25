"""MCP catalog context and UI skill injection for Folio's Orchestrator."""

from __future__ import annotations

import json
import re

from . import discovery
from .registry.instances import props_for
from .registry.queries import records_by_id

SKILLS = [
    {
        "id": "reuse-design-system",
        "match": r".*",
        "title": "Design System & Token Reuse",
        "guidance": (
            "Bind surfaces, ink, accent, border lines, radius, and typography to the target Design System's CSS variables "
            "(--folio-canvas, --folio-surface, --folio-ink, --folio-muted, --folio-accent, --folio-accent-ink, --folio-line, --folio-radius). "
            "Reuse existing components from the system instead of inventing duplicates."
        ),
    },
    {
        "id": "dashboard-grid-list",
        "match": r"\b(dashboard|project|projects|grid|list view|filter)\b",
        "title": "Dashboard Grid & List Switcher",
        "guidance": (
            "Include realistic sample items. Add search, filter controls or list/grid toggles only when the brief asks for them. "
            "Never render empty placeholder columns or blank sidebars unless a sidebar was explicitly requested."
        ),
    },
    {
        "id": "accessible-form",
        "match": r"\b(form|signup|sign up|login|personal information|input|field)\b",
        "title": "Accessible Form & Field Labels",
        "guidance": (
            "Every input must have a visible <label>, appropriate HTML input type (email, tel, password, text), realistic placeholder/sample values, "
            "and a single filled primary submit button."
        ),
    },
    {
        "id": "navigation-shell",
        "match": r"\b(side\s*panel|sidebar|nav(?:igation)?\s*bar|navbar|header)\b",
        "title": "Navigation Shell & Active State",
        "guidance": (
            "Preserve every named navigation item from the brief and track active item selection cleanly."
        ),
    },
    {
        "id": "dropdown-combobox",
        "match": r"\b(dropdown|drop-down|select|combobox)\b",
        "title": "Dropdown Trigger & Menu States",
        "guidance": (
            "Include Trigger, Menu, and Option parts with closed, open, and selected states."
        ),
    },
    {
        "id": "data-card",
        "match": r"\b(card|invoice|billing|profile|pricing)\b",
        "title": "Structured Card Hierarchy",
        "guidance": (
            "Pair a clear heading, labeled key-value facts or metrics, and explicit primary/secondary actions."
        ),
    },
]


def select_skills(kind: str, brief: str) -> list[dict]:
    low = f"{kind} {brief}".lower()
    selected = []
    for skill in SKILLS:
        if re.search(skill["match"], low):
            selected.append({"id": skill["id"], "title": skill["title"], "guidance": skill["guidance"]})
    return selected


def build_mcp_context(
    user_id: str | None,
    system: dict | None,
    kind: str,
    brief: str,
) -> dict:
    skills = select_skills(kind, brief)
    existing_records: list[dict] = []
    library = {}
    required = []
    if user_id and system and system.get("id"):
        matches = discovery.search(user_id, system["id"], brief, "component" if kind == "page" else None, related=kind == "page")
        if kind == "page":
            from .registry import reuse
            direct = reuse.report(user_id, system["id"], brief, [], [])["required"]
            required = [r["name"] for r in direct]
            matches = list({m["id"]:m for m in [*direct, *matches]}.values())[:12]
        records = records_by_id(user_id, system["id"], [match["id"] for match in matches])
        for match in matches:
            record = records.get(match["id"])
            if not record:
                continue
            contract = record["contract"]
            if kind == "page" and record["kind"] == "component" and contract.get("code"):
                library[record["name"]] = contract["code"]
            existing_records.append({
                **match,
                **({"dataProps": props_for(record["name"], contract.get("code"))}
                   if kind == "page" and record["kind"] == "component" else {}),
                "parts": [p["name"] for p in contract.get("parts", [])[:8]],
                "hasCode": bool(contract.get("code")),
            })

    sys_summary = None
    if system:
        sys_summary = {
            "id": system.get("id"),
            "name": system.get("name"),
            "library": system.get("library"),
            "styling": system.get("styling"),
            "tokens": system.get("tokens"),
        }

    prompt_block = "\n".join(
        [
            "=== FOLIO MCP CONTEXT ===",
            f"Target System: {json.dumps(sys_summary) if sys_summary else 'Default Folio tokens (shadcn + tailwind)'}",
            f"Existing Saved Components/Pages in System (reuse where matching): {json.dumps(existing_records)}",
            "For pages, include every explicitly requested library component in regions by its exact name. "
            "Use the imported component directly in JSX. Do not redefine it or supply a replacement child.",
            "For repeated components, pass distinct meaningful props matching dataProps. "
            "A trailing ? means optional. Keep each metric, change and comparison consistent with previewHtml. "
            "Calculate derived metrics, e.g. net profit = revenue minus expenses. Never substitute a margin for a currency amount.",
            "=== INJECTED SKILLS ===",
            *[f"- [{s['id']}] {s['title']}: {s['guidance']}" for s in skills],
        ]
    )

    return {
        "system": sys_summary,
        "existingRecords": existing_records,
        "skills": skills,
        "promptBlock": prompt_block,
        "library": library,
        "required": required,
    }
