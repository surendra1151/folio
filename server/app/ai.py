"""AI generation for Design Systems, Components, and Pages.

Supports OpenAI, Anthropic, and Gemini when configured (via user settings or env vars),
and falls back to an instant built-in synthesizer when no API key is set.
"""

from __future__ import annotations

import html
import http.client
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from . import design, guardrails, plans, store
from .registry import instances

DEFAULT_MODELS = {
    "openai": "gpt-4.1",
    "anthropic": "claude-sonnet-4-20250514",
    "gemini": "gemini-2.5-flash",
}

FALLBACK_MODELS: dict[str, list[dict[str, str]]] = {
    "openai": [
        {"id": "gpt-4.1", "label": "gpt-4.1"},
        {"id": "gpt-4o", "label": "gpt-4o"},
        {"id": "gpt-4o-mini", "label": "gpt-4o-mini"},
        {"id": "o4-mini", "label": "o4-mini"},
        {"id": "o3", "label": "o3"},
    ],
    "anthropic": [
        {"id": "claude-sonnet-4-20250514", "label": "Claude Sonnet 4"},
        {"id": "claude-3-7-sonnet-latest", "label": "Claude 3.7 Sonnet"},
        {"id": "claude-3-5-sonnet-latest", "label": "Claude 3.5 Sonnet"},
        {"id": "claude-3-5-haiku-latest", "label": "Claude 3.5 Haiku"},
    ],
    "gemini": [
        {"id": "gemini-2.5-pro", "label": "Gemini 2.5 Pro"},
        {"id": "gemini-2.5-flash", "label": "Gemini 2.5 Flash"},
        {"id": "gemini-2.0-flash", "label": "Gemini 2.0 Flash"},
    ],
}

ENV_KEYS = {
    "openai": "OPENAI_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
    "gemini": "GEMINI_API_KEY",
}


def resolve_key_for_provider(user_id: str | None, provider: str) -> str:
    if user_id:
        saved = store.get_ai_settings(user_id, decrypt=True, provider=provider)
        if saved and saved.get("provider") == provider and saved.get("apiKey"):
            return str(saved["apiKey"])
    if os.getenv("FOLIO_LOCAL_DEV") != "1":
        return ""
    env_name = ENV_KEYS.get(provider)
    return os.environ.get(env_name, "").strip() if env_name else ""


def _is_openai_frontier(model_id: str) -> bool:
    low = model_id.lower()
    if any(skip in low for skip in ("embedding", "whisper", "tts", "dall-e", "moderation", "audio", "realtime", "transcribe", "search", "image", "sora", "babbage", "davinci", "codex-mini")):
        return False
    return bool(re.match(r"^(gpt-5|gpt-4\.|gpt-4o|chatgpt-4o|o1|o3|o4)", low))


def list_live_models(provider: str, api_key: str) -> list[dict[str, str]]:
    timeout = 15
    if provider == "openai":
        req = urllib.request.Request(
            "https://api.openai.com/v1/models",
            headers={"Authorization": f"Bearer {api_key}"},
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        raw = [item for item in (data.get("data") or []) if isinstance(item, dict) and _is_openai_frontier(str(item.get("id") or ""))]
        raw.sort(key=lambda item: int(item.get("created") or 0), reverse=True)
        seen: set[str] = set()
        models: list[dict[str, str]] = []
        for item in raw:
            mid = str(item["id"])
            if mid in seen:
                continue
            seen.add(mid)
            models.append({"id": mid, "label": mid})
        return models[:30]

    if provider == "anthropic":
        req = urllib.request.Request(
            "https://api.anthropic.com/v1/models?limit=50",
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
            method="GET",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        models = []
        for item in data.get("data") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            mid = str(item["id"])
            label = str(item.get("display_name") or mid)
            models.append({"id": mid, "label": f"{label} ({mid})" if label != mid else mid})
        return models[:30]

    if provider == "gemini":
        url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100"
        req = urllib.request.Request(url, headers={"x-goog-api-key": api_key}, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        models = []
        for item in data.get("models") or []:
            if not isinstance(item, dict):
                continue
            methods = item.get("supportedGenerationMethods") or []
            if "generateContent" not in methods:
                continue
            raw_name = str(item.get("name") or "")
            mid = raw_name.removeprefix("models/")
            low = mid.lower()
            if "gemini" not in low:
                continue
            if any(skip in low for skip in ("embedding", "vision", "aqa", "transcribe", "tts", "image", "robotics", "computer-use", "customtools", "audio")):
                continue
            label = str(item.get("displayName") or mid)
            models.append({"id": mid, "label": label})
        models.sort(
            key=lambda item: (
                0 if re.match(r"^gemini-(?:3|2\.5)-(?:pro|flash)$", item["id"]) else 1,
                item["id"],
            ),
            reverse=False,
        )
        # Put highest version frontier models first within priority tier
        models.sort(
            key=lambda item: (
                0 if re.match(r"^gemini-(?:3|2\.5|2\.0)-(?:pro|flash)(?:-preview)?$", item["id"]) else 1,
                tuple(-int(n) for n in re.findall(r"\d+", item["id"])),
                item["id"],
            )
        )
        return models[:30]

    raise ValueError(f"Unsupported provider: {provider}")


def _call_llm_with_retry(provider: str, model: str, api_key: str, system_prompt: str, user_prompt: str) -> dict:
    for attempt in range(2):
        try:
            return _call_llm(provider, model, api_key, system_prompt, user_prompt)
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 502, 503, 504) and attempt == 0:
                time.sleep(0.8)
                continue
            raise
    raise ValueError("AI provider failed.")


def fetch_models(provider: str, api_key: str = "", user_id: str | None = None) -> dict:
    if provider not in store.AI_PROVIDERS:
        raise ValueError("Choose openai, anthropic, or gemini.")
    key = api_key.strip() or resolve_key_for_provider(user_id, provider)
    if not key:
        return {
            "provider": provider,
            "models": list(FALLBACK_MODELS[provider]),
            "source": "fallback",
        }
    try:
        live = list_live_models(provider, key)
        if live:
            return {"provider": provider, "models": live, "source": "live"}
        return {
            "provider": provider,
            "models": list(FALLBACK_MODELS[provider]),
            "source": "fallback",
            "error": "No matching chat models returned; showing frontier defaults.",
        }
    except urllib.error.HTTPError as err:
        return {
            "provider": provider,
            "models": list(FALLBACK_MODELS[provider]),
            "source": "fallback",
            "error": f"Provider returned HTTP {err.code}. Check your API key.",
        }
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, ValueError, KeyError, OSError) as err:
        return {
            "provider": provider,
            "models": list(FALLBACK_MODELS[provider]),
            "source": "fallback",
            "error": f"Could not reach {provider} models endpoint.",
        }


def resolve_provider(user_id: str | None) -> tuple[str, str, str] | None:
    if user_id:
        saved = store.get_ai_settings(user_id, decrypt=True)
        if saved and saved.get("apiKey") and saved.get("provider") in store.AI_PROVIDERS:
            provider = saved["provider"]
            model = saved.get("model") or DEFAULT_MODELS[provider]
            return provider, model, saved["apiKey"]
    if os.getenv("FOLIO_LOCAL_DEV") != "1":
        return None
    for provider, env_name in ENV_KEYS.items():
        key = os.environ.get(env_name, "").strip()
        if key:
            return provider, DEFAULT_MODELS[provider], key
    return None


def _extract_json(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("The AI provider did not return valid JSON.")


def _call_llm(provider: str, model: str, api_key: str, system_prompt: str, user_prompt: str) -> dict:
    timeout = 35
    if provider == "openai":
        req = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=json.dumps(
                {
                    "model": model,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.4,
                }
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        content = data["choices"][0]["message"]["content"]
        return _extract_json(content)

    if provider == "anthropic":
        req = urllib.request.Request(
            "https://api.anthropic.com/v1/messages",
            data=json.dumps(
                {
                    "model": model,
                    "max_tokens": 4096,
                    "system": system_prompt,
                    "messages": [{"role": "user", "content": user_prompt}],
                }
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        blocks = data.get("content") or []
        text = "".join(b.get("text", "") for b in blocks if isinstance(b, dict))
        return _extract_json(text)

    if provider == "gemini":
        safe_model = urllib.parse.quote(model.strip(), safe="")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent"
        req = urllib.request.Request(
            url,
            data=json.dumps(
                {
                    "systemInstruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json", "temperature": 0.4},
                }
            ).encode(),
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.load(resp)
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return _extract_json(text)

    raise ValueError(f"Unsupported provider: {provider}")


def _call_llm_with_retry(provider: str, model: str, api_key: str, system_prompt: str, user_prompt: str) -> dict:
    for attempt in range(2):
        try:
            return _call_llm(provider, model, api_key, system_prompt, user_prompt)
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 502, 503, 504) and attempt == 0:
                time.sleep(0.8)
                continue
            raise
    raise ValueError("AI provider failed.")


SYSTEM_PRESETS = [
    {
        "match": r"\b(dark|night|midnight|noir|cyber|developer|terminal|obsidian)\b",
        "name": "Obsidian Slate",
        "tokens": {
            "canvas": "#0b0d12",
            "surface": "#141821",
            "ink": "#f3f4f6",
            "muted": "#9ca3af",
            "accent": "#6366f1",
            "accentInk": "#ffffff",
            "line": "#232938",
            "radius": "10px",
            "space": "4px",
            "font": "Inter",
            "headingFont": "Geist",
        },
    },
    {
        "match": r"\b(fintech|bank|finance|stripe|ledger|payment|billing|enterprise|saas)\b",
        "name": "Ledger Blue",
        "tokens": {
            "canvas": "#f8fafc",
            "surface": "#ffffff",
            "ink": "#0f172a",
            "muted": "#475569",
            "accent": "#2563eb",
            "accentInk": "#ffffff",
            "line": "#e2e8f0",
            "radius": "8px",
            "space": "4px",
            "font": "Inter",
            "headingFont": "Inter",
        },
    },
    {
        "match": r"\b(health|medical|clinic|calm|wellness|spa|teal|ocean|mint)\b",
        "name": "Harbor Teal",
        "tokens": {
            "canvas": "#f0fdfa",
            "surface": "#ffffff",
            "ink": "#134e4a",
            "muted": "#4d7c77",
            "accent": "#0f766e",
            "accentInk": "#f0fdfa",
            "line": "#ccfbf1",
            "radius": "14px",
            "space": "4px",
            "font": "Plus Jakarta Sans",
            "headingFont": "Fraunces",
        },
    },
    {
        "match": r"\b(forest|green|eco|nature|sustain|climate)\b",
        "name": "Canopy Green",
        "tokens": {
            "canvas": "#f4f7f2",
            "surface": "#ffffff",
            "ink": "#14291c",
            "muted": "#4b6354",
            "accent": "#15803d",
            "accentInk": "#ffffff",
            "line": "#dce5d8",
            "radius": "12px",
            "space": "4px",
            "font": "Geist",
            "headingFont": "Fraunces",
        },
    },
    {
        "match": r"\b(warm|sunset|orange|amber|coral|creative|studio|editorial|magazine)\b",
        "name": "Atelier Warm",
        "tokens": {
            "canvas": "#fbf6ef",
            "surface": "#ffffff",
            "ink": "#292018",
            "muted": "#6e5c4d",
            "accent": "#c2410c",
            "accentInk": "#fff7ed",
            "line": "#eadcc9",
            "radius": "12px",
            "space": "4px",
            "font": "Geist",
            "headingFont": "Fraunces",
        },
    },
    {
        "match": r"\b(brutal|sharp|mono|grid|industrial|swiss)\b",
        "name": "Swiss Grid",
        "tokens": {
            "canvas": "#ffffff",
            "surface": "#f5f5f4",
            "ink": "#111111",
            "muted": "#525252",
            "accent": "#111111",
            "accentInk": "#ffffff",
            "line": "#111111",
            "radius": "2px",
            "space": "4px",
            "font": "Geist Mono",
            "headingFont": "Geist",
        },
    },
]


def _builtin_system(brief: str, instruction: str = "", current: dict | None = None) -> dict:
    combined = f"{brief} {instruction}".strip()
    low = combined.lower()

    if current and isinstance(current.get("tokens"), dict) and instruction.strip():
        tokens = store.clean_tokens(current["tokens"])
        name = str(current.get("name") or "Folio System")
        library = current.get("library") if current.get("library") in store.LIBRARIES else "shadcn"
        styling = current.get("styling") if current.get("styling") in store.STYLING else "tailwind"
    else:
        tokens = dict(store.DEFAULT_TOKENS)
        name = ""
        for preset in SYSTEM_PRESETS:
            if re.search(preset["match"], low):
                tokens = dict(preset["tokens"])
                name = preset["name"]
                break
        if not name:
            words = [w for w in re.findall(r"[a-zA-Z0-9]+", brief) if w.lower() not in {"a", "an", "the", "create", "design", "system", "for", "with", "ui", "modern", "clean"}]
            name = " ".join(w.capitalize() for w in words[:2]) or "Studio System"
        library = "shadcn"
        styling = "tailwind"

    if re.search(r"\b(dark|night|obsidian)\b", instruction.lower()):
        tokens.update({"canvas": "#0b0d12", "surface": "#141821", "ink": "#f3f4f6", "muted": "#9ca3af", "line": "#232938"})
    if re.search(r"\b(light|bright|white)\b", instruction.lower()):
        tokens.update({"canvas": "#f8fafc", "surface": "#ffffff", "ink": "#0f172a", "muted": "#475569", "line": "#e2e8f0"})
    if re.search(r"\b(round|pill|soft)\b", combined.lower()):
        tokens["radius"] = "16px"
    elif re.search(r"\b(sharp|square|flat)\b", combined.lower()):
        tokens["radius"] = "4px"
    if re.search(r"\b(purple|violet|indigo)\b", combined.lower()):
        tokens["accent"] = "#6366f1"
        tokens["accentInk"] = "#ffffff"
    elif re.search(r"\b(rose|pink|crimson|red)\b", combined.lower()):
        tokens["accent"] = "#e11d48"
        tokens["accentInk"] = "#ffffff"
    elif re.search(r"\b(emerald|green)\b", combined.lower()):
        tokens["accent"] = "#059669"
        tokens["accentInk"] = "#ffffff"

    for lib in store.LIBRARIES:
        if lib in low:
            library = lib
            break
    if "css module" in low:
        styling = "css-modules"
    elif "plain css" in low or re.search(r"\bcss\b", low) and "tailwind" not in low:
        styling = "css"

    return {
        "kind": "system",
        "name": name[:80],
        "description": brief.strip(),
        "library": library,
        "styling": styling,
        "tokens": store.clean_tokens(tokens),
        "source": "builtin",
    }


def _pascal_name(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", " ", name).strip()
    parts = [p[:1].upper() + p[1:] for p in cleaned.split() if p]
    out = "".join(parts) or "FolioComponent"
    return out if out[0].isalpha() else f"Folio{out}"


def _render_scene_html(scene: dict, tokens: dict) -> str:
    e = html.escape
    t = store.clean_tokens(tokens)

    def render_node(node: dict) -> str:
        ntype = node.get("type", "stack")
        if ntype == "page":
            children = node.get("children") or []
            has_sidebar = any(c.get("type") == "sidebar" for c in children)
            if node.get("layout") == "workspace" and has_sidebar:
                side = "".join(render_node(c) for c in children if c.get("type") == "sidebar")
                main = "".join(render_node(c) for c in children if c.get("type") != "sidebar")
                return f'<div class="f-workspace"><aside class="f-side">{side}</aside><main class="f-main">{main}</main></div>'
            if node.get("layout") == "center":
                inner = "".join(render_node(c) for c in children)
                return f'<div class="f-center"><div class="f-panel"><h2>{e(str(node.get("title") or ""))}</h2>{inner}</div></div>'
            has_dash = any(c.get("type") == "switcher" for c in children) and any(c.get("type") == "list" for c in children)
            if has_dash:
                toolbar_parts = []
                list_node = None
                active_view = "Grid"
                for c in children:
                    if c.get("type") == "switcher":
                        active_view = str(c.get("active") or "Grid")
                        toolbar_parts.append(render_node(c))
                    elif c.get("type") == "dropdown":
                        opts = "".join(f'<option{" selected" if o == c.get("active") else ""}>{e(str(o))}</option>' for o in (c.get("items") or []))
                        toolbar_parts.append(f'<select class="f-select-inline">{opts}</select>')
                    elif c.get("type") == "field":
                        toolbar_parts.append(f'<input class="f-search-inline" type="search" placeholder="{e(str(c.get("title") or "Search"))}" readonly />')
                    elif c.get("type") == "list":
                        list_node = c
                if list_node and active_view.lower() == "grid":
                    cols = list_node.get("columns") or []
                    cards_html = "".join(
                        '<article class="f-proj-card">'
                        f'<div class="f-proj-head"><strong>{e(str(row[0] if row else "Project"))}</strong>'
                        + (f'<span class="f-pill">{e(str(row[1]))}</span>' if len(row) > 1 else "")
                        + "</div>"
                        + (
                            '<div class="f-proj-meta">'
                            + " · ".join(f"{e(str(cols[i]))}: {e(str(row[i]))}" for i in range(1, len(row)) if i < len(cols))
                            + "</div>"
                        )
                        + "</article>"
                        for row in (list_node.get("rows") or [])
                    )
                    results_html = f'<div class="f-proj-grid">{cards_html}</div>'
                else:
                    results_html = render_node(list_node) if list_node else ""
                return f'<div class="f-dash"><div class="f-dash-head"><h2>{e(str(node.get("title") or "Projects"))}</h2></div><div class="f-toolbar">{"".join(toolbar_parts)}</div>{results_html}</div>'
            inner = "".join(render_node(c) for c in children)
            return f'<div class="f-page">{inner}</div>'

        if ntype == "sidebar":
            active = str(node.get("active") or "")
            items = "".join(
                f'<button type="button" class="f-nav-item{" is-active" if item == active else ""}">{e(str(item))}</button>'
                for item in (node.get("items") or [])
            )
            return f'<div class="f-sidebar"><div class="f-eyebrow">{e(str(node.get("title") or "Menu"))}</div>{items}</div>'

        if ntype == "navbar":
            active = str(node.get("active") or "")
            items = "".join(
                f'<a href="#" class="f-nav-link{" is-active" if item == active else ""}">{e(str(item))}</a>'
                for item in (node.get("items") or [])
            )
            return f'<header class="f-navbar"><strong>{e(str(node.get("title") or "Brand"))}</strong><nav class="f-nav-links">{items}</nav></header>'

        if ntype == "dropdown":
            active = str(node.get("active") or node.get("title") or "Select")
            items = "".join(
                f'<div class="f-option{" is-active" if item == active else ""}">{e(str(item))}</div>'
                for item in (node.get("items") or [])
            )
            return f'<div class="f-dropdown"><button type="button" class="f-select"><span>{e(active)}</span><span>▾</span></button><div class="f-menu">{items}</div></div>'

        if ntype == "field":
            kind = str(node.get("kind") or "text")
            title = str(node.get("title") or "Field")
            note = str(node.get("note") or "")
            err = str(node.get("error") or "")
            val = "••••••••" if kind == "password" else note
            err_html = f'<span class="f-error">{e(err)}</span>' if err else ""
            return f'<label class="f-field"><span>{e(title)}</span><input type="{e(kind)}" value="{e(val)}" placeholder="{e(title)}" readonly />{err_html}</label>'

        if ntype == "button":
            return f'<button type="button" class="f-btn">{e(str(node.get("title") or "Action"))}</button>'

        if ntype == "card":
            facts = "".join(
                f'<div class="f-row"><span class="f-muted">{e(str(f.get("label") or ""))}</span><strong>{e(str(f.get("value") or ""))}</strong></div>'
                for f in (node.get("facts") or [])
            )
            btns = "".join(
                f'<button type="button" class="f-btn{" f-btn-outline" if i > 0 else ""}">{e(str(item))}</button>'
                for i, item in enumerate(node.get("items") or [])
            )
            return f'<article class="f-card"><h3>{e(str(node.get("title") or "Card"))}</h3><div class="f-facts">{facts}</div><div class="f-actions">{btns}</div></article>'

        if ntype == "dialog":
            btns = "".join(
                f'<button type="button" class="f-btn{" f-btn-outline" if i == 0 else ""}">{e(str(item))}</button>'
                for i, item in enumerate(node.get("items") or [])
            )
            note = f'<p class="f-muted">{e(str(node.get("note") or ""))}</p>' if node.get("note") else ""
            return f'<div class="f-dialog"><h3>{e(str(node.get("title") or "Confirm"))}</h3>{note}<div class="f-actions">{btns}</div></div>'

        if ntype == "list":
            cols = node.get("columns") or []
            head = "".join(f"<th>{e(str(c))}</th>" for c in cols)
            rows = "".join(
                "<tr>" + "".join(f"<td>{e(str(cell))}</td>" for cell in row) + "</tr>"
                for row in (node.get("rows") or [])
            )
            return f'<div class="f-table-wrap"><table class="f-table"><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table></div>'

        if ntype == "switcher":
            active = str(node.get("active") or "")
            items = "".join(
                f'<span class="f-seg{" is-active" if item == active else ""}">{e(str(item))}</span>'
                for item in (node.get("items") or [])
            )
            return f'<div class="f-switcher">{items}</div>'

        children = "".join(render_node(c) for c in (node.get("children") or []))
        title_html = f"<h3>{e(str(node.get('title') or ''))}</h3>" if ntype == "form" and node.get("title") else ""
        cls = "f-card" if ntype == "form" else "f-stack"
        return f'<div class="{cls}">{title_html}{children}</div>'

    body = render_node(scene)
    css = f"""
:root {{
  --canvas: {t['canvas']};
  --surface: {t['surface']};
  --ink: {t['ink']};
  --muted: {t['muted']};
  --accent: {t['accent']};
  --accent-ink: {t['accentInk']};
  --line: {t['line']};
  --radius: {t['radius']};
  --font: {t['font']}, system-ui, -apple-system, sans-serif;
}}
* {{ box-sizing: border-box; }}
body {{
  margin: 0; padding: 24px; min-height: 100vh;
  background: var(--canvas); color: var(--ink); font-family: var(--font);
  display: grid; place-items: center;
}}
.f-stack, .f-page {{ display: grid; gap: 14px; width: min(100%, 420px); }}
.f-card, .f-dialog, .f-panel {{
  width: min(100%, 380px); background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius); padding: 20px; display: grid; gap: 14px;
  box-shadow: 0 10px 30px -18px rgba(0,0,0,0.22);
}}
h2, h3 {{ margin: 0; font-size: 18px; font-weight: 600; }}
.f-eyebrow {{ font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }}
.f-muted {{ color: var(--muted); font-size: 13px; margin: 0; }}
.f-field {{ display: grid; gap: 6px; font-size: 13px; font-weight: 500; }}
.f-field input {{
  width: 100%; padding: 9px 12px; border: 1px solid var(--line); border-radius: var(--radius);
  background: var(--surface); color: var(--ink); font-size: 14px;
}}
.f-error {{ font-size: 12px; color: #be123c; }}
.f-btn {{
  padding: 9px 15px; border-radius: var(--radius); border: 1px solid transparent;
  background: var(--accent); color: var(--accent-ink); font-size: 14px; font-weight: 500; cursor: pointer;
  width: fit-content;
}}
.f-btn-outline {{ background: var(--surface); color: var(--ink); border-color: var(--line); }}
.f-actions {{ display: flex; flex-wrap: wrap; gap: 8px; }}
.f-facts {{ display: grid; gap: 8px; }}
.f-row {{ display: flex; justify-content: space-between; font-size: 14px; }}
.f-sidebar {{
  width: 220px; background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius); padding: 14px; display: grid; gap: 4px;
}}
.f-nav-item {{
  text-align: left; padding: 8px 10px; border-radius: var(--radius); border: 0;
  background: transparent; color: var(--ink); font-size: 14px; cursor: pointer;
}}
.f-nav-item.is-active {{ background: var(--accent); color: var(--accent-ink); }}
.f-navbar {{
  width: min(100%, 640px); background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius); padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 16px;
}}
.f-nav-links {{ display: flex; flex-wrap: wrap; gap: 6px; }}
.f-nav-link {{
  text-decoration: none; font-size: 13px; padding: 6px 10px; border-radius: var(--radius); color: var(--ink);
}}
.f-nav-link.is-active {{ background: var(--accent); color: var(--accent-ink); }}
.f-dropdown {{ width: 260px; display: grid; gap: 6px; }}
.f-select {{
  display: flex; justify-content: space-between; padding: 9px 12px; background: var(--surface);
  color: var(--ink); border: 1px solid var(--line); border-radius: var(--radius); font-size: 14px;
}}
.f-menu {{ background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }}
.f-option {{ padding: 8px 12px; font-size: 14px; }}
.f-option.is-active {{ background: var(--canvas); font-weight: 500; }}
.f-workspace {{
  width: min(100%, 680px); display: grid; grid-template-columns: 200px 1fr;
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden;
}}
.f-side {{ border-right: 1px solid var(--line); padding: 12px; }}
.f-side .f-sidebar {{ width: 100%; border: 0; padding: 0; }}
.f-main {{ padding: 18px; display: grid; gap: 14px; align-content: start; }}
.f-center {{ width: 100%; display: grid; place-items: center; }}
.f-table-wrap {{ width: 100%; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }}
.f-table {{ width: 100%; border-collapse: collapse; font-size: 13px; text-align: left; }}
.f-table th, .f-table td {{ padding: 10px 12px; border-bottom: 1px solid var(--line); }}
.f-table th {{ font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }}
.f-switcher {{ display: inline-flex; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; background: var(--surface); width: fit-content; }}
.f-seg {{ padding: 6px 12px; font-size: 13px; }}
.f-seg.is-active {{ background: var(--accent); color: var(--accent-ink); }}
.f-dash {{ width: min(100%, 680px); background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px; display: grid; gap: 16px; }}
.f-dash-head {{ display: flex; align-items: center; justify-content: space-between; }}
.f-toolbar {{ display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }}
.f-search-inline {{ flex: 1; min-width: 160px; padding: 8px 12px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--canvas); color: var(--ink); font-size: 13px; }}
.f-select-inline {{ padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--canvas); color: var(--ink); font-size: 13px; }}
.f-proj-grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(185px, 1fr)); gap: 12px; }}
.f-proj-card {{ border: 1px solid var(--line); border-radius: var(--radius); background: var(--canvas); padding: 14px; display: grid; gap: 8px; }}
.f-proj-head {{ display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 14px; }}
.f-pill {{ font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); }}
.f-proj-meta {{ font-size: 12px; color: var(--muted); }}
"""
    return f"<!doctype html><html><head><meta charset=\"utf-8\"><style>{css}</style></head><body>{body}</body></html>"


def _emit_react_code(name: str, kind: str, contract: dict, system: dict | None) -> tuple[str, str]:
    comp_name = _pascal_name(name)
    tokens = store.clean_tokens((system or {}).get("tokens"))
    scene = contract.get("scene") or {}
    stype = scene.get("type", "stack")

    styles = f""":root {{
  --folio-canvas: {tokens['canvas']};
  --folio-surface: {tokens['surface']};
  --folio-ink: {tokens['ink']};
  --folio-muted: {tokens['muted']};
  --folio-accent: {tokens['accent']};
  --folio-accent-ink: {tokens['accentInk']};
  --folio-line: {tokens['line']};
  --folio-radius: {tokens['radius']};
}}"""

    if stype == "dropdown":
        items = json.dumps(scene.get("items") or ["Option A", "Option B"])
        code = f"""import {{ useState }} from "react";

const OPTIONS = {items};

export function {comp_name}({{
  value,
  onChange,
}}: {{
  value?: string;
  onChange?: (next: string) => void;
}}) {{
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(value ?? OPTIONS[0] ?? "");
  const current = value ?? selected;

  return (
    <div className="relative w-64 text-[var(--folio-ink)]">
      <button
        type="button"
        onClick={{() => setOpen((prev) => !prev)}}
        className="flex w-full items-center justify-between rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] px-3 py-2 text-sm"
      >
        <span>{{current}}</span>
        <span aria-hidden>▾</span>
      </button>
      {{open ? (
        <ul className="mt-1 overflow-hidden rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] shadow-sm">
          {{OPTIONS.map((item) => (
            <li key={{item}}>
              <button
                type="button"
                onClick={{() => {{
                  setSelected(item);
                  onChange?.(item);
                  setOpen(false);
                }}}}
                className={{`w-full px-3 py-2 text-left text-sm ${{
                  item === current ? "bg-[var(--folio-canvas)] font-medium" : "hover:bg-[var(--folio-canvas)]"
                }}`}}
              >
                {{item}}
              </button>
            </li>
          ))}}
        </ul>
      ) : null}}
    </div>
  );
}}"""
    elif stype in {"sidebar", "navbar"}:
        items = json.dumps(scene.get("items") or ["Overview"])
        cls = "flex items-center justify-between gap-4 border-b border-[var(--folio-line)] bg-[var(--folio-surface)] px-4 py-3" if stype == "navbar" else "grid w-56 gap-1 rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] p-3"
        code = f"""import {{ useState }} from "react";

const ITEMS = {items};

export function {comp_name}() {{
  const [active, setActive] = useState(ITEMS[0] ?? "");

  return (
    <nav className="{cls}">
      {{ITEMS.map((item) => (
        <button
          key={{item}}
          type="button"
          onClick={{() => setActive(item)}}
          className={{`rounded-[var(--folio-radius)] px-3 py-2 text-left text-sm transition-colors ${{
            active === item
              ? "bg-[var(--folio-accent)] text-[var(--folio-accent-ink)]"
              : "text-[var(--folio-ink)] hover:bg-[var(--folio-canvas)]"
          }}`}}
        >
          {{item}}
        </button>
      ))}}
    </nav>
  );
}}"""
    elif stype == "card":
        facts = scene.get("facts") or []
        actions = scene.get("items") or []
        fact_jsx = "\n".join(
            f'        <div className="flex justify-between text-sm"><span className="text-[var(--folio-muted)]">{html.escape(str(f.get("label") or ""))}</span><span className="font-medium">{html.escape(str(f.get("value") or ""))}</span></div>'
            for f in facts
        )
        btn_jsx = "\n".join(
            f'        <button type="button" className="rounded-[var(--folio-radius)] bg-[var(--folio-accent)] px-4 py-2 text-sm font-medium text-[var(--folio-accent-ink)]">{html.escape(str(a))}</button>'
            for a in actions
        )
        code = f"""export function {comp_name}() {{
  return (
    <article className="grid max-w-sm gap-4 rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] p-5 text-[var(--folio-ink)]">
      <h2 className="text-lg font-semibold">{html.escape(str(scene.get("title") or name))}</h2>
      <div className="grid gap-2">
{fact_jsx}
      </div>
      <div className="flex flex-wrap gap-2">
{btn_jsx}
      </div>
    </article>
  );
}}"""
    elif stype == "page" and any(c.get("type") == "switcher" for c in (scene.get("children") or [])):
        list_child = next((c for c in (scene.get("children") or []) if c.get("type") == "list"), {})
        rows_json = json.dumps(
            [
                {
                    "name": r[0] if len(r) > 0 else "Project",
                    "status": r[1] if len(r) > 1 else "Active",
                    "updated": r[2] if len(r) > 2 else "Today",
                }
                for r in (list_child.get("rows") or [["Northwind Brand", "Active", "2h ago"]])
            ]
        )
        code = f"""import {{ useMemo, useState }} from "react";

const PROJECTS = {rows_json};

export function {comp_name}() {{
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [view, setView] = useState<"grid" | "list">("grid");

  const visible = useMemo(() => {{
    const q = query.trim().toLowerCase();
    return PROJECTS.filter((item) => {{
      if (status !== "All" && item.status !== status) return false;
      return !q || item.name.toLowerCase().includes(q);
    }});
  }}, [query, status]);

  return (
    <section className="grid gap-4 rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] p-5 text-[var(--folio-ink)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{html.escape(name)}</h2>
        <div className="inline-flex overflow-hidden rounded-[var(--folio-radius)] border border-[var(--folio-line)]">
          {{(["grid", "list"] as const).map((mode) => (
            <button
              key={{mode}}
              type="button"
              onClick={{() => setView(mode)}}
              className={{`px-3 py-1 text-xs font-medium capitalize ${{
                view === mode ? "bg-[var(--folio-accent)] text-[var(--folio-accent-ink)]" : "bg-[var(--folio-surface)]"
              }}`}}
            >
              {{mode}}
            </button>
          ))}}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          value={{query}}
          onChange={{(e) => setQuery(e.target.value)}}
          placeholder="Search projects..."
          className="min-w-48 flex-1 rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-canvas)] px-3 py-2 text-sm"
        />
        <select
          value={{status}}
          onChange={{(e) => setStatus(e.target.value)}}
          className="rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-canvas)] px-3 py-2 text-sm"
        >
          <option value="All">All</option>
          <option value="Active">Active</option>
          <option value="In Review">In Review</option>
          <option value="Shipped">Shipped</option>
        </select>
      </div>
      {{view === "grid" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {{visible.map((item) => (
            <article key={{item.name}} className="grid gap-2 rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-canvas)] p-4">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm">{{item.name}}</strong>
                <span className="rounded-full border border-[var(--folio-line)] px-2 py-0.5 text-xs">{{item.status}}</span>
              </div>
              <p className="text-xs text-[var(--folio-muted)]">Updated {{item.updated}}</p>
            </article>
          ))}}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[var(--folio-radius)] border border-[var(--folio-line)]">
          {{visible.map((item) => (
            <div key={{item.name}} className="flex items-center justify-between border-b border-[var(--folio-line)] px-4 py-2.5 text-sm last:border-b-0">
              <span>{{item.name}}</span>
              <span className="text-xs text-[var(--folio-muted)]">{{item.status}} · {{item.updated}}</span>
            </div>
          ))}}
        </div>
      )}}
    </section>
  );
}}"""
    else:
        parts = contract.get("regions") if kind == "page" else contract.get("parts")
        items_jsx = []
        for p in parts or []:
            label = html.escape(str(p.get("name") or "Item"))
            role = str(p.get("role") or p.get("component") or "").lower()
            if "button" in role or "action" in role:
                items_jsx.append(
                    f'      <button type="button" className="w-fit rounded-[var(--folio-radius)] bg-[var(--folio-accent)] px-4 py-2 text-sm font-medium text-[var(--folio-accent-ink)]">{label}</button>'
                )
            else:
                itype = "password" if "password" in label.lower() else "email" if "email" in label.lower() else "text"
                items_jsx.append(
                    f'      <label className="grid gap-1.5 text-sm font-medium">\n        <span>{label}</span>\n        <input type="{itype}" placeholder="{label}" className="rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] px-3 py-2 text-sm" />\n      </label>'
                )
        body = "\n".join(items_jsx) or f'      <p className="text-sm text-[var(--folio-muted)]">{html.escape(name)}</p>'
        code = f"""export function {comp_name}() {{
  return (
    <section className="grid max-w-md gap-4 rounded-[var(--folio-radius)] border border-[var(--folio-line)] bg-[var(--folio-surface)] p-6 text-[var(--folio-ink)]">
      <h1 className="text-xl font-semibold">{html.escape(name)}</h1>
{body}
    </section>
  );
}}"""
    return code, styles


def builtin_generate(
    kind: str,
    brief: str,
    instruction: str = "",
    system: dict | None = None,
    current: dict | None = None,
) -> dict:
    text = brief.strip()
    if kind == "system":
        return _builtin_system(text, instruction, current)

    brief_for_design = text
    if kind == "page" and not re.search(r"\b(page|screen|dashboard)\b", brief_for_design, re.I):
        brief_for_design = f"{brief_for_design} page"
    designed = design.design(brief_for_design, instruction, current)
    if kind == "component" and designed["kind"] == "page":
        # Preserve component kind when user explicitly chose Component mode (e.g. a dashboard widget)
        regions = designed["contract"].get("regions") or []
        parts = [{"name": r["name"], "role": r["component"]} for r in regions] or [{"name": "Content", "role": "section"}]
        designed = {
            **designed,
            "kind": "component",
            "name": designed["name"].removesuffix(" page").strip() or "Dashboard",
            "contract": {
                **designed["contract"],
                "parts": parts,
                "variants": designed["contract"].get("variants") or ["grid", "list"],
                "states": ["default"],
                "regions": [],
            },
            "components": [],
        }
    designed["description"] = text
    tokens = (system or {}).get("tokens") or store.DEFAULT_TOKENS
    code, styles = _emit_react_code(designed["name"], designed["kind"], designed["contract"], system)
    preview_html = _render_scene_html(designed["contract"].get("scene") or {"type": "stack", "title": designed["name"]}, tokens)
    designed["contract"] = {
        **designed["contract"],
        "code": code,
        "styles": styles,
        "previewHtml": preview_html,
    }
    for piece in designed.get("components", []):
        p_code, p_styles = _emit_react_code(piece["name"], "component", piece["contract"], system)
        p_html = _render_scene_html(piece["contract"].get("scene") or {"type": "stack", "title": piece["name"]}, tokens)
        piece["contract"] = {**piece["contract"], "code": p_code, "styles": p_styles, "previewHtml": p_html}
    designed["source"] = "builtin"
    return designed


class InstanceError(ValueError):
    """Invalid component data must not silently trigger a template fallback."""


def generate(
    kind: str,
    brief: str,
    instruction: str = "",
    system: dict | None = None,
    current: dict | None = None,
    user_id: str | None = None,
    context_prompt: str = "",
    workspace_id: str | None = None,
    prop_schemas: dict | None = None,
    library: dict | None = None,
    required=(),
    single_attempt: bool = False,
) -> dict:
    text = brief.strip()
    if len(text) < 4:
        raise ValueError("Describe what you want to create in a few words.")

    provider_info = (plans.provider_for_generation(workspace_id, user_id, resolve_provider)
                     if workspace_id else resolve_provider(user_id))
    provider_warning = ""
    if provider_info:
        provider, model, api_key = provider_info
        try:
            if kind == "system":
                sys_prompt = (
                    "You are Folio's Design System Architect. Return ONLY valid JSON with keys: "
                    "name (string), description (string), library (one of shadcn, radix, base-ui, material, ant-design, none), "
                    "styling (one of tailwind, css-modules, css), and tokens (object with hex colors/values for: "
                    "canvas, surface, ink, muted, accent, accentInk, line, radius, space, font, headingFont)."
                )
                usr_prompt = f"Brief: {text}"
                if context_prompt:
                    usr_prompt = f"{context_prompt}\n\n{usr_prompt}"
                if instruction.strip():
                    usr_prompt += f"\nRevision instruction: {instruction.strip()}"
                if current:
                    usr_prompt += f"\nCurrent system JSON: {json.dumps(current)}"
                raw = _call_llm_with_retry(provider, model, api_key, sys_prompt, usr_prompt)
                return {
                    "kind": "system",
                    "name": str(raw.get("name") or "Design System").strip()[:80],
                    "description": str(raw.get("description") or text).strip(),
                    "library": raw.get("library") if raw.get("library") in store.LIBRARIES else "shadcn",
                    "styling": raw.get("styling") if raw.get("styling") in store.STYLING else "tailwind",
                    "tokens": store.clean_tokens(raw.get("tokens")),
                    "source": provider,
                }

            tokens_json = json.dumps((system or {}).get("tokens") or store.DEFAULT_TOKENS)
            sys_prompt = (
                "You are Folio's UI Engineer. Generate a reusable UI component or page matching the given design system tokens, MCP records, and injected skills. "
                "Plan distinct regions and match saved components by purpose before writing code. "
                "Use a named export matching name. Import only React, lucide-react and linked components by exact name from ./Name. "
                "Provide a complete TSX contract for new children. Use responsive grid columns and min-width:0, "
                "collapse navigation below 768px, wrap controls and isolate table scrolling. Test the layout mentally at 375px and 1280px. "
                "Return ONLY valid JSON with keys: name (string), kind ('component' or 'page'), description (string), "
                "contract (object with parts: [{name, role}], variants: [string], states: [string], regions: [{name, component}], "
                "code: string of clean React TSX using Tailwind + CSS vars, styles: string of CSS variables/classes, "
                "previewHtml: complete self-contained static HTML5 document with <style> using the system tokens, rendering all actual UI cards/inputs/buttons/sample data directly in HTML with NO <script> tags and NO 'Loading...' placeholder. "
                "Use embedded CSS for all preview styling, since Tailwind utilities are unavailable in the preview. "
                "Set explicit width and height on SVG icons (16–24px) and give charts a separate responsive size), "
                "and components (array of {name, description, contract} for every page region component not already saved in the target system). Return [] for components when kind=='component'."
            )
            planned = {}
            if kind == "page" and prop_schemas:
                planned = instances.requested(text, prop_schemas)
                planned.update(instances.requested(instruction, prop_schemas))
                sys_prompt += (
                    " Also return top-level instanceProps, an object keyed by imported library component name. "
                    "For each repeated self-closing component, list one distinct JSON dataProps object per use in JSX order. "
                    "Use only declared primitive data props and include required values. Put the same values in the JSX. "
                    'Example: "instanceProps":{"Metric":[{"label":"Sales","value":120},{"label":"Costs","value":80}]}.'
                )
            usr_prompt = f"Target kind: {kind}\nBrief: {text}\nSystem library/styling: {(system or {}).get('library', 'shadcn')} / {(system or {}).get('styling', 'tailwind')}\nSystem tokens: {tokens_json}"
            if context_prompt:
                usr_prompt = f"{context_prompt}\n\n{usr_prompt}"
            if instruction.strip():
                usr_prompt += f"\nRevision instruction: {instruction.strip()}"
            if current:
                usr_prompt += f"\nCurrent draft: {json.dumps(current)}"
            if planned:
                sys_prompt += (
                    " Before writing JSX, match each requested label to its saved component. "
                    "Import each by its original name and include it in contract.regions with name and component. "
                    "Render one explicit JSX tag per label with that exact field and typed literal props. "
                    "Avoid maps, spreads and local copies. Check label coverage and values against the brief."
                )
                usr_prompt += "\nRequired instances (data only): " + json.dumps(planned)
            invoke = _call_llm if single_attempt else _call_llm_with_retry
            raw = invoke(provider, model, api_key, sys_prompt, usr_prompt)
            rec_kind = "page" if (raw.get("kind") == "page" or kind == "page") else "component"
            raw_contract = raw.get("contract") if isinstance(raw.get("contract"), dict) else {}
            merged_contract = dict(raw_contract)
            for target_key, aliases in (
                ("code", ("code", "tsx", "jsx")),
                ("styles", ("styles", "css")),
                ("previewHtml", ("previewHtml", "preview_html", "html")),
                ("parts", ("parts",)),
                ("variants", ("variants",)),
                ("states", ("states",)),
                ("regions", ("regions",)),
                ("scene", ("scene",)),
            ):
                if not merged_contract.get(target_key):
                    for alias in aliases:
                        if raw.get(alias):
                            merged_contract[target_key] = raw[alias]
                            break
            repairs = []
            if isinstance(merged_contract.get("code"), str):
                fenced = re.fullmatch(r"`{3}(?:tsx|jsx|typescript|javascript)?\s*(.*?)\s*`{3}", merged_contract["code"].strip(), re.S)
                if fenced:
                    merged_contract["code"] = fenced[1]
                    repairs.append("Removed Markdown code fences")
            if rec_kind == "page" and prop_schemas and isinstance(merged_contract.get("code"),str):
                try:
                    original = merged_contract["code"]
                    merged_contract["code"] = instances.bind(
                        merged_contract["code"][:40000],prop_schemas,raw.get("instanceProps"),planned)
                    if merged_contract["code"] != original:
                        repairs.append("Bound distinct instance props")
                except ValueError as error:
                    raise InstanceError(str(error)) from error
            cleaned_contract = store.clean_contract(rec_kind, merged_contract)
            if library is not None:
                from .quality import compile_artifact
                try:
                    repairs.extend(compile_artifact(cleaned_contract, library, set(required) | set(planned),
                                                   raw.get("components") if isinstance(raw.get("components"),list) else []))
                except ValueError as error:
                    raise InstanceError(str(error)) from error
            if planned:
                try:
                    instances.verify(cleaned_contract, planned)
                except ValueError as error:
                    raise InstanceError(str(error)) from error
            tokens = store.clean_tokens((system or {}).get("tokens"))
            raw_preview = str(cleaned_contract.get("previewHtml") or "")
            sanitized_preview, had_script_notes = guardrails.sanitize_preview_html(raw_preview)
            if not sanitized_preview or guardrails.is_loading_or_empty_preview(sanitized_preview) or (had_script_notes and len(sanitized_preview) < 400):
                fallback_design = design.design(text)
                cleaned_contract["previewHtml"] = _render_scene_html(
                    fallback_design["contract"].get("scene") or {"type": "stack", "title": str(raw.get("name") or "Component")},
                    tokens,
                )
            elif "<html" not in sanitized_preview.lower():
                css_block = cleaned_contract.get("styles") or ""
                cleaned_contract["previewHtml"] = (
                    "<!doctype html><html><head><meta charset=\"utf-8\">"
                    "<style>"
                    f"* {{ box-sizing: border-box; }} body {{ margin: 0; padding: 20px; font-family: {tokens['font']}, system-ui, sans-serif; background: {tokens['canvas']}; color: {tokens['ink']}; }}\n"
                    f"{css_block}"
                    "</style></head><body>"
                    f"{sanitized_preview}"
                    "</body></html>"
                )
            else:
                cleaned_contract["previewHtml"] = sanitized_preview
            return {
                "name": str(raw.get("name") or "Component").strip()[:80],
                "kind": rec_kind,
                "description": text,
                "contract": cleaned_contract,
                **({"localRepairs": repairs} if library is not None else {}),
                **({"checkedInstances": {k: v["labels"] for k,v in planned.items()}} if planned else {}),
                "components": raw.get("components") if isinstance(raw.get("components"), list) else [],
                "source": provider,
            }
        except InstanceError:
            raise
        except urllib.error.HTTPError as err:
            if err.code == 402:
                provider_warning = f"{provider} credits are depleted (HTTP 402) — used built-in generator instead. Update your API key in Administration."
            elif err.code in (401, 403):
                provider_warning = f"{provider} rejected the API key (HTTP {err.code}) — used built-in generator instead."
            else:
                provider_warning = f"{provider} returned HTTP {err.code} — used built-in generator instead."
        except (
            urllib.error.URLError,
            http.client.HTTPException,
            json.JSONDecodeError,
            KeyError,
            IndexError,
            ValueError,
            TimeoutError,
            OSError,
        ) as err:
            provider_warning = f"{provider} could not be reached — used built-in generator instead."

    result = builtin_generate(kind, text, instruction, system, current)
    if provider_warning:
        result["warning"] = provider_warning
    return result
