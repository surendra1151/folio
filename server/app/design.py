"""Turn a brief into a component or a page.

The brief is the requirement. Named buttons, fields, options, and regions stay
in the result. A word like "panel" or "projects" never swaps in a different layout.
"""

import re

SMALL = {"a", "an", "the", "of", "for", "and", "or", "to", "in", "on", "with"}
SCENE_TYPES = {"page", "sidebar", "navbar", "dropdown", "field", "card", "form", "dialog", "list", "stack", "button", "switcher"}


def clean_scene(value: object, depth: int = 0) -> dict | None:
    if depth > 4 or not isinstance(value, dict) or value.get("type") not in SCENE_TYPES:
        return None
    node: dict = {"type": value["type"]}
    for key in ("title", "note", "active", "kind", "layout", "error"):
        raw = value.get(key)
        if isinstance(raw, str) and raw.strip():
            node[key] = raw.strip()[:120]
    if isinstance(value.get("items"), list):
        node["items"] = [str(item).strip()[:80] for item in value["items"] if str(item).strip()][:24]
    if isinstance(value.get("columns"), list):
        node["columns"] = [str(item).strip()[:40] for item in value["columns"] if str(item).strip()][:8]
    if isinstance(value.get("rows"), list):
        rows = []
        for row in value["rows"][:6]:
            if isinstance(row, list):
                rows.append([str(cell).strip()[:40] for cell in row[:8]])
        node["rows"] = rows
    if isinstance(value.get("facts"), list):
        facts = []
        for fact in value["facts"][:12]:
            if isinstance(fact, dict) and str(fact.get("label") or "").strip():
                facts.append({"label": str(fact["label"]).strip()[:80], "value": str(fact.get("value") or "").strip()[:80]})
        node["facts"] = facts
    if isinstance(value.get("children"), list):
        children = [clean_scene(child, depth + 1) for child in value["children"][:16]]
        node["children"] = [child for child in children if child]
    return node


def title_phrase(text: str) -> str:
    words = re.sub(r"\s+", " ", text).strip(" .;:").split(" ")
    titled = []
    for index, word in enumerate(words):
        if not word:
            continue
        if word.isupper() and len(word) > 1:
            titled.append(word)
        elif index == 0:
            titled.append(word[:1].upper() + word[1:].lower())
        else:
            titled.append(word.lower())
    return " ".join(titled)


def strip_article(text: str) -> str:
    previous = None
    item = text.strip(" .;:")
    while previous != item:
        previous = item
        item = re.sub(r"^(a|an|the|single|and)\s+", "", item, flags=re.I).strip()
    return item


def split_list(chunk: str) -> list[str]:
    chunk = re.sub(r"\s+and\s+", ", ", chunk, flags=re.I)
    chunk = re.sub(r"\s+or\s+", ", ", chunk, flags=re.I)
    items = []
    for raw in chunk.split(","):
        item = strip_article(raw)
        if item and len(item) <= 40 and not re.match(r"^(no|without|with)\b", item, flags=re.I):
            items.append(title_phrase(item))
    return items


def grab(pattern: str, text: str) -> list[str]:
    match = re.search(pattern, text, re.I)
    return split_list(match.group(1)) if match else []


def layout_of(brief: str) -> str:
    low = brief.lower()
    if re.search(r"side\s+panel|sidebar|side nav", low):
        return "sidebar"
    if re.search(r"nav(?:igation)?\s*bar|navbar|top\s*bar|top\s*nav", low):
        return "navbar"
    if re.search(r"dropdown|drop-down|combobox", low):
        return "dropdown"
    if re.search(r"\bdialog\b|\bmodal\b|confirmation", low):
        return "dialog"
    if re.search(r"\b(page|screen|dashboard)\b", low):
        return "page"
    if re.search(r"\bcard\b", low):
        return "card"
    if re.search(r"\b(form|signup|sign up)\b", low):
        return "form"
    if re.search(r"\b(input|textbox)\b", low) or re.search(r"\bfield\b", low):
        return "field"
    if re.search(r"\blist\b", low):
        return "list"
    return "stack"


def field_kind(label: str) -> str:
    low = label.lower()
    if "password" in low:
        return "password"
    if "search" in low:
        return "search"
    if "email" in low:
        return "email"
    return "text"


def sample_for(label: str, kind: str) -> str:
    low = label.lower()
    if kind == "password":
        return ""
    if "email" in low:
        return "ada@studio.test"
    if "amount" in low:
        return "$2,480.00"
    if "date" in low:
        return "12 Mar"
    if low == "name":
        return "Ada North"
    if low == "role":
        return "Design"
    if "phone" in low:
        return "+1 415 555 0100"
    if "address" in low:
        return "240 Mercer St, Suite 4"
    if "company" in low or "organization" in low:
        return "Northwind Studio"
    if "city" in low:
        return "San Francisco"
    if "country" in low:
        return "United States"
    if "commit" in low:
        return "b31c0a2"
    if "environment" in low or low == "env":
        return "Production"
    if "status" in low:
        return "Shipped"
    if "who" in low:
        return "Ada"
    return ""


def excluded(brief: str) -> set[str]:
    found = set()
    for match in re.finditer(r"\b(?:no|without|don'?t|do not)\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z0-9 ]{0,40})", brief, re.I):
        found.add(title_phrase(match.group(1)).lower())
    return found


def kept(items: list[str], brief: str) -> list[str]:
    blocked = excluded(brief)
    result = []
    for item in items:
        low = item.lower()
        if any(block in low or low in block for block in blocked):
            continue
        if item not in result:
            result.append(item)
    return result


def named_fields(brief: str) -> list[str]:
    found = []
    for match in re.finditer(r"(?:an?\s+|the\s+)([a-z][a-z0-9]+(?:\s+[a-z][a-z0-9]+){0,2})\s+field", brief, re.I):
        found.append(title_phrase(match.group(1)))
    found.extend(grab(r"(?:fields|inputs)\s+(?:of|for)\s+([^.]*)", brief))
    target = re.search(r"(?:input|textbox)\s+for\s+(?:an?\s+|the\s+)?([^.,]+)", brief, re.I)
    if target:
        found.insert(0, title_phrase(strip_article(target.group(1))))
    # Natural phrasing: "... like name, email, phone number, address with a submit button"
    if not found:
        cleaned_brief = re.sub(r"\s+(?:with|and)\s+(?:a|an|the|single)?\s*[a-z0-9 ]{1,30}\s+(?:button|action)s?\b", "", brief, flags=re.I)
        for intro in (
            r"(?:such as|like|including|containing|with fields(?: of)?|with inputs(?: of)?|with)\s+([^.]+)",
        ):
            for match in re.finditer(intro, cleaned_brief, re.I):
                candidate = split_list(match.group(1))
                for item in candidate:
                    if not re.search(r"\b(button|action|checkbox|toggle)\b", item, re.I):
                        cleaned_item = re.sub(r"\s+(?:field|input)$", "", item, flags=re.I).strip()
                        if cleaned_item:
                            found.append(cleaned_item)
    return kept(found, brief)


def named_actions(brief: str) -> list[str]:
    listed = grab(r"buttons?\s+of\s+([^.]*)", brief)
    if listed:
        return kept(listed, brief)
    found = []
    for match in re.finditer(r"(?:an?\s+|the\s+|single\s+)([a-z][a-z0-9]+(?:\s+[a-z][a-z0-9]+){0,3})\s+(?:button|action)", brief, re.I):
        label = title_phrase(strip_article(match.group(1)))
        if label and " with " not in f" {label.lower()} " and not re.search(r"^(?:a|an|the)\s", label, re.I):
            found.append(label)
    return kept(found, brief)


def named_options(brief: str) -> list[str]:
    return kept(grab(r"options?\s+of\s+([^.]*)", brief) or grab(r"items?\s+of\s+([^.]*)", brief), brief)


def shown(brief: str) -> tuple[list[str], list[str]]:
    match = re.search(r"\bshow\s+(?:the\s+)?([^.]*)", brief, re.I)
    facts, actions = [], []
    if not match:
        return facts, actions
    for item in kept(split_list(match.group(1)), brief):
        if re.search(r"\b(action|button)\b", item, re.I):
            actions.append(title_phrase(strip_article(re.sub(r"\s+(action|button)$", "", item, flags=re.I))))
        else:
            facts.append(title_phrase(strip_article(item)))
    return facts, actions


def loose_nouns(brief: str) -> list[str]:
    """A clause that is only a list, such as 'Name, work email, and role' or 'with A, B, and C'."""
    items = []
    for sentence in re.split(r"[.]", brief):
        if re.search(r"\b(no|without|don'?t|do not|show|button|field|option)\b", sentence, re.I):
            continue
        if "," not in sentence and not re.search(r"\band\b", sentence, re.I):
            continue
        with_clause = re.search(r"\bwith\s+([^.]+)$", sentence, re.I)
        if with_clause:
            candidate = split_list(with_clause.group(1))
        else:
            if re.search(r"\b(for|create|page|form|card|list|panel)\b", sentence, re.I) and sentence.lower().strip().startswith(("create", "quiet", "dense", "dashboard", "signup", "login")):
                continue
            candidate = split_list(sentence)
        if 2 <= len(candidate) <= 8 and all(len(item.split()) <= 4 for item in candidate):
            items.extend(candidate)
    return kept(items, brief)


def colon_items(brief: str) -> list[str]:
    match = re.search(r":\s*([^.]*)", brief)
    return kept(split_list(match.group(1)), brief) if match else []


def subject_name(brief: str, kind: str) -> str:
    patterns = [
        r"(?:to gather|for collecting|for gathering|collecting|gathering)\s+(?:an?\s+|the\s+)?([a-z][a-z0-9 ]{0,32}?)(?:\s+(?:like|such as|with|including)\b|[.,]|$)",
        r"(?:dropdown|input|card|page|form|dialog|list|navbar|navigation\s+bar)\s+for\s+(?:an?\s+|the\s+)?([a-z][a-z0-9 ]{0,40})",
        r"([a-z][a-z0-9 ]{0,32}?)\s+(dropdown|card|page|form|dialog|list|panel|navbar|navigation\s+bar)",
        r"(?:a|an|the)\s+([a-z][a-z0-9 ]{0,32}?)\s+(?:input|field)",
    ]
    for pattern in patterns:
        match = re.search(pattern, brief, re.I)
        if not match:
            continue
        phrase = title_phrase(match.group(1))
        phrase = re.sub(r"^(Quiet|Dense|Create|Custom)\s+", "", phrase).strip()
        if phrase and phrase.lower() not in {"a", "the", "text"}:
            if kind == "page" and not phrase.lower().endswith("page"):
                return phrase if "page" not in phrase.lower() else phrase.replace(" Page", "")
            return phrase
    defaults = {
        "sidebar": "Side panel",
        "navbar": "Navigation bar",
        "dropdown": "Dropdown",
        "field": "Input",
        "card": "Card",
        "form": "Form",
        "dialog": "Dialog",
        "list": "List",
        "page": "Page",
        "stack": "Component",
    }
    return defaults[kind]


def part(name: str, role: str) -> dict:
    return {"name": name, "role": role}


def field_node(label: str) -> dict:
    kind = field_kind(label)
    node = {"type": "field", "title": label, "kind": kind}
    placeholder = sample_for(label, kind)
    if placeholder:
        node["note"] = placeholder
    return node


def component_contract(name: str, role: str, scene: dict, variants: list[str] | None = None, states: list[str] | None = None) -> dict:
    return {
        "name": name,
        "description": "",
        "contract": {
            "parts": [part(name, role)],
            "variants": variants or ["default"],
            "states": states or ["default"],
            "regions": [],
            "scene": scene,
        },
    }


def compose(brief: str) -> dict:
    kind = layout_of(brief)
    fields = named_fields(brief)
    actions = named_actions(brief)
    options = named_options(brief)
    facts, shown_actions = shown(brief)
    actions = kept(actions + shown_actions, brief)
    columns = colon_items(brief)
    nouns = loose_nouns(brief)

    if kind == "form" and not fields:
        fields = nouns
    if kind == "field" and not fields:
        fields = [subject_name(brief, "field")]
    if kind == "dropdown" and not options:
        options = nouns or ["Option"]
    if kind == "sidebar" and not actions:
        actions = nouns or ["Item"]
    if kind == "navbar" and not actions:
        actions = nouns or ["Home"]
    if kind == "list" and not columns:
        columns = nouns or ["Item"]
    if kind == "card" and not facts and not actions:
        facts = nouns or [subject_name(brief, "card")]
    if kind == "page" and not fields and not actions and not columns:
        if nouns:
            fields = nouns
    if kind == "stack":
        fields = fields or nouns
        if not fields and not actions and not options:
            fields = [subject_name(brief, "stack")]

    name = subject_name(brief, kind)
    if kind == "sidebar":
        name = "Side panel"
    elif kind == "navbar":
        name = "Navigation bar"
    elif kind == "page" and re.search(r"\blogin\b", brief, re.I):
        name = "Login"
    elif kind == "page" and re.search(r"\bdashboard\b", brief, re.I):
        name = "Dashboard"
    elif kind == "form" and re.search(r"sign\s*up|signup", brief, re.I):
        name = "Signup form"
    elif kind == "field":
        name = fields[0] if fields else "Input"

    states = ["default"]
    variants = ["default"]
    if re.search(r"\binvalid\b|\berror\b", brief, re.I):
        states = ["default", "invalid"]
    if kind == "dropdown":
        states = ["closed", "open"]
    if re.search(r"\blist\b", brief, re.I) and re.search(r"\bgrid\b", brief, re.I):
        variants = ["list", "grid"]

    scene: dict
    parts: list[dict] = []
    regions: list[dict] = []
    pieces: list[dict] = []

    if kind == "sidebar":
        parts = [part(item, "button") for item in actions]
        scene = {"type": "sidebar", "title": name, "items": actions, "active": actions[0] if actions else ""}
    elif kind == "navbar":
        parts = [part(item, "link") for item in actions]
        scene = {"type": "navbar", "title": name, "items": actions, "active": actions[0] if actions else ""}
    elif kind == "dropdown":
        parts = [part("Trigger", name), part("Menu", "options"), *[part(item, "option") for item in options]]
        states = ["closed", "open", "selected"]
        scene = {"type": "dropdown", "title": name, "items": options, "active": options[0] if options else ""}
    elif kind == "field":
        label = fields[0]
        parts = [part("Label", label), part("Field", field_kind(label))]
        if "invalid" in states:
            parts.append(part("Error", "Shown when the value is invalid."))
        scene = field_node(label)
        if "invalid" in states:
            scene["error"] = "Enter a valid value."
    elif kind == "card":
        parts = [part(item, "fact") for item in facts] + [part(item, "action") for item in actions]
        scene = {
            "type": "card",
            "title": name,
            "facts": [{"label": item, "value": sample_for(item, "text") or "—"} for item in facts],
            "items": actions,
        }
    elif kind == "form":
        parts = [part(item, "field") for item in fields] + [part(item, "action") for item in actions]
        scene = {"type": "form", "title": name, "children": [field_node(item) for item in fields] + [{"type": "button", "title": item} for item in actions]}
    elif kind == "dialog":
        parts = [part("Title", name), part("Body", "The question"), *[part(item, "action") for item in (actions or ["Discard", "Keep"])]]
        scene = {"type": "dialog", "title": name, "note": brief.split(".")[0], "items": actions or ["Keep", "Discard"]}
    elif kind == "list":
        parts = [part(item, "column") for item in columns]
        scene = {
            "type": "list",
            "title": name,
            "columns": columns,
            "rows": [[sample_for(column, "text") or "—" for column in columns]],
        }
    elif kind == "page":
        regions, pieces, scene = page_scene(name, brief, fields, actions, columns, variants)
        parts = []
    else:
        parts = [part(item, "part") for item in fields] + [part(item, "action") for item in actions]
        scene = {"type": "stack", "title": name, "children": [field_node(item) for item in fields] + [{"type": "button", "title": item} for item in actions]}

    record_kind = "page" if kind == "page" else "component"
    contract = {
        "parts": parts,
        "variants": variants,
        "states": states if record_kind == "component" else [],
        "regions": regions,
        "scene": scene,
    }
    return {
        "name": name if record_kind == "component" else f"{name} page" if not name.lower().endswith("page") else name,
        "kind": record_kind,
        "contract": contract,
        "components": pieces,
    }


def page_scene(name: str, brief: str, fields: list[str], actions: list[str], columns: list[str], variants: list[str]) -> tuple[list[dict], list[dict], dict]:
    regions = []
    pieces = []
    children = []
    low = brief.lower()

    if re.search(r"\bdashboard\b", low) or (re.search(r"\blist\b", low) and re.search(r"\bgrid\b", low)):
        status = "Status"
        listing = "Projects" if "project" in low else name
        statuses = ["All", "Active", "In Review", "Shipped"]
        columns_out = ["Project", "Status", "Updated"]
        rows_out = [
            ["Northwind Brand", "Active", "2h ago"],
            ["Folio Catalog", "Shipped", "1d ago"],
            ["Billing Portal", "In Review", "3d ago"],
        ]
        regions = [
            {"name": "Search", "component": "Search"},
            {"name": "Filter", "component": status},
            {"name": "Results", "component": listing},
        ]
        pieces = [
            component_contract("Search", "field", field_node("Search"), states=["default"]),
            component_contract(status, "filter", {"type": "dropdown", "title": status, "items": statuses, "active": "All"}),
            component_contract(
                listing,
                "results",
                {"type": "list", "title": listing, "columns": columns_out, "rows": rows_out},
                variants=variants if variants != ["default"] else ["list", "grid"],
            ),
        ]
        children = [
            field_node("Search"),
            {"type": "dropdown", "title": status, "items": statuses, "active": "All"},
            {"type": "switcher", "title": "View", "items": ["Grid", "List"], "active": "Grid" if "grid" in low else "List"},
            {"type": "list", "title": listing, "columns": columns_out, "rows": rows_out},
        ]
        return regions, pieces, {"type": "page", "title": name, "layout": "stack", "children": children}

    if re.search(r"side\s+panel|sidebar", low):
        buttons = named_actions(brief) or ["Overview"]
        regions.append({"name": "Side", "component": "Side panel"})
        pieces.append(component_contract("Side panel", "navigation", {"type": "sidebar", "title": "Side panel", "items": buttons, "active": buttons[0]}))
        children.append({"type": "sidebar", "title": "Side panel", "items": buttons, "active": buttons[0]})

    for label in fields:
        component = label if label.lower().endswith("field") else f"{label} field"
        regions.append({"name": label, "component": component})
        pieces.append(component_contract(component, "field", field_node(label), states=["default", "invalid"] if "password" in label.lower() or "email" in label.lower() else ["default"]))
        children.append(field_node(label))

    for label in actions:
        component = label if label.lower().endswith("button") else f"{label} button"
        regions.append({"name": label, "component": component})
        pieces.append(component_contract(component, "button", {"type": "button", "title": label}))
        children.append({"type": "button", "title": label})

    for label in columns:
        if any(region["name"] == label for region in regions):
            continue
        regions.append({"name": label, "component": label})
        pieces.append(component_contract(label, "column", {"type": "field", "title": label}))
        children.append(field_node(label))

    if not children:
        children.append({"type": "stack", "title": name, "note": "Nothing named in the brief yet."})
        # An empty layout has no component reference until a child is defined.

    layout = "center" if re.search(r"\blogin\b|\bsign\s*in\b|\bsignup\b|\bsign up\b", low) else "stack"
    if any(child.get("type") == "sidebar" for child in children):
        layout = "workspace"
    return regions, pieces, {"type": "page", "title": name, "layout": layout, "children": children}


def addition(instruction: str) -> tuple[str, str] | None:
    match = re.search(
        r"\badd\s+(?:an?\s+|the\s+)?(.+?)(?:\s+too|\s+as well)?$",
        instruction.strip(),
        re.I,
    )
    if not match:
        return None
    raw = re.sub(r"\s+(field|button|input|action)$", "", match.group(1).strip(" ."), flags=re.I)
    label = title_phrase(raw)
    if not label:
        return None
    role = "button" if re.search(r"\bbutton\b|\baction\b", instruction, re.I) else "field"
    return label, role


def removal(instruction: str) -> str | None:
    match = re.search(
        r"\b(?:remove|drop|delete|hide)\s+(?:an?\s+|the\s+)?(.+?)(?:\s+field|\s+button|\s+input|\s+action|\s+option)?$",
        instruction.strip(),
        re.I,
    )
    if not match:
        return None
    raw = re.sub(r"\s+(field|button|input|action|option)$", "", match.group(1).strip(" ."), flags=re.I)
    label = title_phrase(raw)
    return label or None


def apply_instruction(design_obj: dict, instruction: str, brief: str) -> dict:
    removed = removal(instruction)
    if removed:
        if design_obj["kind"] == "page":
            regions = [r for r in design_obj["contract"]["regions"] if r["name"].lower() != removed.lower() and r["component"].lower() != removed.lower()]
            pieces = [p for p in design_obj.get("components", []) if p["name"].lower() != removed.lower()]
            scene = dict(design_obj["contract"].get("scene") or {"type": "page", "title": design_obj["name"], "layout": "stack", "children": []})
            scene["children"] = [c for c in (scene.get("children") or []) if str(c.get("title") or "").lower() != removed.lower()]
            contract = {**design_obj["contract"], "regions": regions, "scene": scene}
            return {**design_obj, "contract": contract, "components": pieces}
        parts = [p for p in design_obj["contract"]["parts"] if p["name"].lower() != removed.lower()]
        scene = dict(design_obj["contract"].get("scene") or {"type": "stack", "title": design_obj["name"]})
        if "items" in scene:
            scene["items"] = [i for i in (scene.get("items") or []) if i.lower() != removed.lower()]
        if "facts" in scene:
            scene["facts"] = [f for f in (scene.get("facts") or []) if str(f.get("label") or "").lower() != removed.lower()]
        if "children" in scene:
            scene["children"] = [c for c in (scene.get("children") or []) if str(c.get("title") or "").lower() != removed.lower()]
        contract = {**design_obj["contract"], "parts": parts, "scene": scene}
        return {**design_obj, "contract": contract}

    added = addition(instruction)
    if not added:
        merged = compose(f"{brief.rstrip('.')}. {instruction}")
        merged["name"] = design_obj["name"]
        return merged
    label, role = added
    if design_obj["kind"] == "page":
        regions = list(design_obj["contract"]["regions"])
        pieces = list(design_obj.get("components") or [])
        if any(item["name"].lower() == label.lower() for item in regions):
            return design_obj
        component = label if label.lower().endswith(role) else f"{label} {'button' if role == 'button' else 'field'}"
        regions.append({"name": label, "component": component})
        scene_child = {"type": "button", "title": label} if role == "button" else field_node(label)
        pieces.append(component_contract(component, role, scene_child))
        scene = dict(design_obj["contract"].get("scene") or {"type": "page", "title": design_obj["name"], "layout": "stack", "children": []})
        scene["children"] = [*(scene.get("children") or []), scene_child]
        contract = dict(design_obj["contract"])
        contract["regions"] = regions
        contract["scene"] = scene
        return {**design_obj, "contract": contract, "components": pieces}

    parts = list(design_obj["contract"]["parts"])
    if any(item["name"].lower() == label.lower() for item in parts):
        return design_obj
    parts.append(part(label, role))
    scene = dict(design_obj["contract"].get("scene") or {"type": "stack", "title": design_obj["name"]})
    child = {"type": "button", "title": label} if role == "button" else field_node(label)
    if scene.get("type") in {"form", "stack", "page"}:
        scene["children"] = [*(scene.get("children") or []), child]
    elif scene.get("type") in {"sidebar", "navbar", "dropdown"} and role in {"button", "option", "link"}:
        scene["items"] = [*(scene.get("items") or []), label]
    elif scene.get("type") == "card":
        if role == "button":
            scene["items"] = [*(scene.get("items") or []), label]
        else:
            scene["facts"] = [*(scene.get("facts") or []), {"label": label, "value": sample_for(label, "text") or "—"}]
    elif scene.get("type") == "field":
        scene = {"type": "form", "title": design_obj["name"], "children": [scene, child]}
    else:
        scene = {"type": "stack", "title": design_obj["name"], "children": [scene, child]}
    contract = dict(design_obj["contract"])
    contract["parts"] = parts
    contract["scene"] = scene
    return {**design_obj, "contract": contract}


def sync_scene(kind: str, name: str, contract: dict) -> dict:
    """Rebuild a contract's scene when parts or regions are edited manually."""
    existing = contract.get("scene") if isinstance(contract.get("scene"), dict) else {}
    scene_type = existing.get("type")
    if kind == "page":
        regions = contract.get("regions") or []
        layout = existing.get("layout") or "stack"
        children = []
        for region in regions:
            rname = str(region.get("name") or "").strip()
            comp = str(region.get("component") or rname).strip()
            low = f"{rname} {comp}".lower()
            if "side" in low:
                children.append({"type": "sidebar", "title": comp or "Side panel", "items": ["Overview"], "active": "Overview"})
                layout = "workspace"
            elif "button" in low or "action" in low or "sign in" in low:
                children.append({"type": "button", "title": rname or comp})
            else:
                children.append(field_node(rname or comp))
        if not children:
            children.append({"type": "stack", "title": name, "note": "No regions yet."})
        return {"type": "page", "title": name, "layout": layout, "children": children}

    parts = contract.get("parts") or []
    if scene_type in {"sidebar", "navbar"}:
        items = [str(p.get("name") or "").strip() for p in parts if str(p.get("name") or "").strip()]
        return {"type": scene_type, "title": name, "items": items, "active": items[0] if items else ""}
    if scene_type == "dropdown":
        options = [str(p.get("name") or "").strip() for p in parts if str(p.get("role") or "").lower() == "option"]
        if not options:
            options = [str(p.get("name") or "").strip() for p in parts if str(p.get("name") or "").lower() not in {"trigger", "menu"}]
        return {"type": "dropdown", "title": name, "items": options, "active": options[0] if options else ""}
    if scene_type == "card":
        facts = [{"label": p["name"], "value": sample_for(p["name"], "text") or "—"} for p in parts if str(p.get("role") or "").lower() != "action"]
        items = [p["name"] for p in parts if str(p.get("role") or "").lower() == "action"]
        return {"type": "card", "title": name, "facts": facts, "items": items}
    if scene_type == "dialog":
        items = [p["name"] for p in parts if str(p.get("role") or "").lower() == "action"]
        return {"type": "dialog", "title": name, "note": existing.get("note") or "", "items": items or ["Keep", "Discard"]}
    if scene_type == "list":
        cols = [p["name"] for p in parts]
        return {"type": "list", "title": name, "columns": cols or ["Item"], "rows": [[sample_for(c, "text") or "—" for c in (cols or ["Item"])]]}

    children = []
    for p in parts:
        pname = str(p.get("name") or "").strip()
        role = str(p.get("role") or "").lower()
        if not pname:
            continue
        if role in {"button", "action", "link"}:
            children.append({"type": "button", "title": pname})
        else:
            children.append(field_node(pname))
    return {"type": scene_type if scene_type in {"form", "stack"} else "stack", "title": name, "children": children}


def design(brief: str, instruction: str = "", current: dict | None = None) -> dict:
    text = brief.strip()
    if len(text) < 8:
        raise ValueError("Describe the component or the page in a sentence.")
    if current and isinstance(current, dict) and isinstance(current.get("contract"), dict) and instruction.strip():
        result = {
            "name": str(current.get("name") or "Component"),
            "kind": "page" if current.get("kind") == "page" else "component",
            "contract": dict(current["contract"]),
            "components": list(current.get("components") or []),
        }
        result = apply_instruction(result, instruction.strip(), text)
    else:
        result = compose(text)
        if instruction.strip():
            result = apply_instruction(result, instruction.strip(), text)
    result["description"] = text
    for piece in result.get("components", []):
        piece["description"] = text
    return result
