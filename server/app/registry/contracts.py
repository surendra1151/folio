"""Folio catalog defaults and contract normalization, independent of persistence."""

LIBRARIES = ("shadcn", "radix", "base-ui", "material", "ant-design", "none")
STYLING = ("tailwind", "css-modules", "css")

DEFAULT_TOKENS = {
    "canvas": "#f4f1ea",
    "surface": "#ffffff",
    "ink": "#1c1917",
    "muted": "#57534e",
    "accent": "#1c1917",
    "accentInk": "#fafaf9",
    "line": "#e6e1d6",
    "radius": "10px",
    "space": "4px",
    "font": "Geist",
    "headingFont": "Fraunces",
}

TOKEN_KEYS = tuple(DEFAULT_TOKENS)


def empty_contract(kind: str) -> dict:
    if kind == "page":
        return {"parts": [], "variants": [], "states": [], "regions": []}
    return {"parts": [], "variants": ["default"], "states": ["default"], "regions": []}


def clean_contract(kind: str, value: object) -> dict:
    base = empty_contract(kind)
    if not isinstance(value, dict):
        return base
    parts = []
    for item in value.get("parts") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:80]
        role = str(item.get("role") or "").strip()[:240]
        if name:
            parts.append({"name": name, "role": role})
    regions = []
    for item in value.get("regions") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:80]
        component = str(item.get("component") or "").strip()[:80]
        if name:
            region = {"name": name, "component": component}
            if isinstance(item.get("componentId"), str) and item["componentId"]:
                region["componentId"] = item["componentId"]
            regions.append(region)
    variants = [str(item).strip()[:40] for item in (value.get("variants") or []) if str(item).strip()]
    states = [str(item).strip()[:40] for item in (value.get("states") or []) if str(item).strip()]
    base["parts"] = parts[:40]
    base["regions"] = regions[:40]
    base["variants"] = (variants or base["variants"])[:20]
    base["states"] = (states or base["states"])[:20]
    code = value.get("code")
    if isinstance(code, str) and code.strip():
        base["code"] = code.strip()[:40000]
    styles = value.get("styles")
    if isinstance(styles, str) and styles.strip():
        base["styles"] = styles.strip()[:16000]
    preview_html = value.get("previewHtml")
    if isinstance(preview_html, str) and preview_html.strip():
        base["previewHtml"] = preview_html.strip()[:80000]
    from ..design import clean_scene

    scene = clean_scene(value.get("scene"))
    if scene:
        base["scene"] = scene
    return base


def clean_tokens(value: object) -> dict:
    tokens = dict(DEFAULT_TOKENS)
    if isinstance(value, dict):
        for key in TOKEN_KEYS:
            raw = value.get(key)
            if isinstance(raw, str) and raw.strip():
                tokens[key] = raw.strip()[:60]
    return tokens
