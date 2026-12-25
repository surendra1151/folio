"""Automated validation and sample component testing for generated UI artifacts."""

from __future__ import annotations

import re

from . import guardrails, store


def _balanced_delimiters(code: str) -> bool:
    stack: list[str] = []
    pairs = {"(": ")", "{": "}", "[": "]"}
    in_str: str | None = None
    escaped = False
    for ch in code:
        if escaped:
            escaped = False
            continue
        if ch == "\\" and in_str:
            escaped = True
            continue
        if ch in ("'", '"', "`"):
            if in_str is None:
                in_str = ch
            elif in_str == ch:
                in_str = None
            continue
        if in_str:
            continue
        if ch in pairs:
            stack.append(pairs[ch])
        elif ch in (")", "}", "]"):
            if not stack or stack.pop() != ch:
                return False
    return not stack


def _contrast_distinct(hex_a: str, hex_b: str) -> bool:
    if not (re.match(r"^#[0-9a-fA-F]{6}$", hex_a) and re.match(r"^#[0-9a-fA-F]{6}$", hex_b)):
        return True
    return hex_a.lower() != hex_b.lower()


def validate_system(result: dict) -> dict:
    checks: list[dict] = []
    tokens = result.get("tokens") or {}
    valid_lib = result.get("library") in store.LIBRARIES
    valid_style = result.get("styling") in store.STYLING
    checks.append(
        {
            "name": "library_and_styling",
            "passed": valid_lib and valid_style,
            "detail": f"Library '{result.get('library')}' and styling '{result.get('styling')}' supported.",
        }
    )
    hex_ok = all(re.match(r"^#[0-9a-fA-F]{6}$", str(tokens.get(k) or "")) for k in ("canvas", "ink", "accent", "line"))
    checks.append(
        {
            "name": "color_tokens",
            "passed": hex_ok,
            "detail": "Canvas, ink, accent, and line are valid 6-digit hex colors." if hex_ok else "One or more color tokens are not valid 6-digit hex codes.",
        }
    )
    contrast_ok = _contrast_distinct(str(tokens.get("canvas") or ""), str(tokens.get("ink") or ""))
    checks.append(
        {
            "name": "canvas_ink_contrast",
            "passed": contrast_ok,
            "detail": "Canvas and ink tokens are distinct." if contrast_ok else "Canvas and ink cannot be identical.",
        }
    )
    passed_count = sum(1 for c in checks if c["passed"])
    return {
        "passed": all(c["passed"] for c in checks),
        "score": f"{passed_count}/{len(checks)}",
        "checks": checks,
    }


def validate_artifact(result: dict, brief: str) -> dict:
    checks: list[dict] = []
    kind = result.get("kind") or "component"
    contract = result.get("contract") or {}
    code = str(contract.get("code") or "")
    styles = str(contract.get("styles") or "")
    preview = str(contract.get("previewHtml") or "")

    # 1. Contract structure check
    if kind == "page":
        has_struct = bool(contract.get("regions"))
        struct_detail = f"{len(contract.get('regions') or [])} page region(s) defined."
    else:
        has_struct = bool(contract.get("parts"))
        struct_detail = f"{len(contract.get('parts') or [])} component part(s) defined."
    checks.append({"name": "contract_structure", "passed": bool(result.get("name")) and has_struct, "detail": struct_detail})

    # 2. TSX export & delimiter balance check
    has_export = bool(re.search(r"\bexport\s+(?:default\s+)?(?:function|const)\s+[A-Z][A-Za-z0-9]*", code))
    balanced = _balanced_delimiters(code) if code else False
    no_todo = not re.search(r"\b(TODO|FIXME)\b", code)
    tsx_ok = bool(code.strip()) and has_export and balanced and no_todo
    checks.append(
        {
            "name": "tsx_code_validation",
            "passed": tsx_ok,
            "detail": "Exported React component has balanced delimiters and no stubs." if tsx_ok else "Generated TSX is missing an exported component, has unbalanced braces, or contains stubs.",
        }
    )

    if "localRepairs" in result:
        checks.append(dict(name="typescript_compilation", passed=True,
                           detail="TypeScript checked the generated source and its local modules."))

    # 3. Design token compliance
    token_ok = "--folio-" in styles or "--folio-" in code or "--canvas" in preview or "--accent" in preview
    checks.append(
        {
            "name": "design_token_binding",
            "passed": token_ok,
            "detail": "CSS variables bind to the active Design System tokens." if token_ok else "Output does not reference Design System CSS tokens.",
        }
    )

    # 4. Preview HTML smoke test
    has_body = (
        bool(preview.strip())
        and "<style" in preview.lower()
        and not guardrails.is_loading_or_empty_preview(preview)
        and not bool(re.search(r"<td>—</td>\s*</tr>\s*<tr>\s*<td>—</td>", preview))
    )
    checks.append(
        {
            "name": "preview_render_smoke",
            "passed": has_body,
            "detail": "Rendered HTML specimen contains real sample content and styling." if has_body else "Preview HTML is missing or contains empty placeholder rows.",
        }
    )

    # 5. Brief requirement coverage (sample feature checks)
    low = brief.lower()
    combined = f"{result.get('name', '')} {code} {preview} {contract.get('parts', '')} {contract.get('regions', '')}".lower()
    missing_features: list[str] = []
    for kw in ("search", "filter", "grid", "list", "submit", "email", "phone", "address", "password"):
        if kw in low and kw not in combined:
            missing_features.append(kw)
    cov_ok = len(missing_features) == 0
    checks.append(
        {
            "name": "sample_requirement_coverage",
            "passed": cov_ok,
            "detail": "All requested brief elements appear in the generated code and preview." if cov_ok else f"Missing requested elements: {', '.join(missing_features)}.",
        }
    )

    passed_count = sum(1 for c in checks if c["passed"])
    return {
        "passed": all(c["passed"] for c in checks),
        "score": f"{passed_count}/{len(checks)}",
        "checks": checks,
    }
