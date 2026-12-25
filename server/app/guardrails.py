"""Input and output guardrails for Folio's Orchestrator Agent."""

from __future__ import annotations

import re

INPUT_BLOCK_PATTERNS = [
    (r"\bignore\s+(?:all\s+|any\s+|previous\s+)?instructions\b", "Prompt injection attempt detected."),
    (r"\b(?:reveal|dump|print|show|leak|exfiltrate)\b.{0,30}\b(?:api[_\s-]?key|system\s+prompt|secret|token|env)\b", "Request attempts to access protected credentials or prompts."),
    (r"<\s*script\b", "Raw <script> tags are not allowed in briefs."),
    (r"javascript\s*:", "javascript: URIs are not allowed in briefs."),
]

OUTPUT_UNSAFE_PATTERNS = [
    (r"<\s*script\b", "Generated output contained a <script> tag."),
    (r"\beval\s*\(", "Generated code used unsafe eval()."),
    (r"\bnew\s+Function\s*\(", "Generated code used unsafe new Function()."),
    (r"dangerouslySetInnerHTML", "Generated code used dangerouslySetInnerHTML."),
    (r"document\.cookie", "Generated code referenced document.cookie."),
    (r"javascript\s*:", "Generated output contained a javascript: URI."),
]


def check_input(brief: str, instruction: str = "") -> dict:
    checks: list[dict] = []
    text = f"{brief}\n{instruction}".strip()

    if len(brief.strip()) < 4:
        return {
            "passed": False,
            "reason": "Describe what you want to create in a few words.",
            "checks": [{"name": "min_length", "passed": False, "detail": "Brief must be at least 4 characters."}],
        }
    checks.append({"name": "min_length", "passed": True, "detail": "Brief length is valid."})

    if len(brief) > 4000 or len(instruction) > 4000:
        return {
            "passed": False,
            "reason": "Brief or refinement exceeds the 4,000 character limit.",
            "checks": [*checks, {"name": "max_length", "passed": False, "detail": "Input exceeds 4,000 characters."}],
        }
    checks.append({"name": "max_length", "passed": True, "detail": "Within 4,000 character limit."})

    for pattern, reason in INPUT_BLOCK_PATTERNS:
        if re.search(pattern, text, re.I):
            return {
                "passed": False,
                "reason": reason,
                "checks": [*checks, {"name": "prompt_safety", "passed": False, "detail": reason}],
            }
    checks.append({"name": "prompt_safety", "passed": True, "detail": "No prompt-injection or script payloads found."})

    return {"passed": True, "reason": "", "checks": checks}


def sanitize_preview_html(html_text: str) -> tuple[str, list[str]]:
    notes: list[str] = []
    cleaned = html_text
    if re.search(r"<\s*script\b", cleaned, re.I):
        cleaned = re.sub(r"<\s*script\b[^>]*>[\s\S]*?<\s*/\s*script\s*>", "", cleaned, flags=re.I)
        notes.append("Stripped <script> block from preview HTML.")
    if re.search(r"\son[a-z]+\s*=", cleaned, re.I):
        cleaned = re.sub(r"\son[a-z]+\s*=\s*(['\"])[\s\S]*?\1", "", cleaned, flags=re.I)
        notes.append("Stripped inline event handlers from preview HTML.")
    if re.search(r"javascript\s*:", cleaned, re.I):
        cleaned = re.sub(r"javascript\s*:", "#", cleaned, flags=re.I)
        notes.append("Neutralized javascript: URI in preview HTML.")
    return cleaned, notes


def is_loading_or_empty_preview(html_text: str) -> bool:
    no_style = re.sub(r"<style[^>]*>[\s\S]*?</style>", " ", html_text, flags=re.I)
    no_tags = re.sub(r"<[^>]+>", " ", no_style)
    visible = re.sub(r"\s+", " ", no_tags).strip()
    if len(visible) < 12:
        return True
    if re.match(r"^loading\b[^.!?]*\.{0,3}$", visible, flags=re.I):
        return True
    return False


def check_output(contract: dict) -> dict:
    checks: list[dict] = []
    code = str(contract.get("code") or "")
    styles = str(contract.get("styles") or "")
    preview = str(contract.get("previewHtml") or "")

    violations: list[str] = []
    for pattern, msg in OUTPUT_UNSAFE_PATTERNS:
        if re.search(pattern, code, re.I) or re.search(pattern, styles, re.I):
            violations.append(msg)

    sanitized_preview, preview_notes = sanitize_preview_html(preview)
    if preview_notes:
        contract["previewHtml"] = sanitized_preview
        checks.append({"name": "preview_sanitization", "passed": True, "detail": " ".join(preview_notes)})
    else:
        checks.append({"name": "preview_sanitization", "passed": True, "detail": "Preview HTML contains no scripts or inline handlers."})

    if violations:
        checks.append({"name": "code_safety", "passed": False, "detail": " ".join(violations)})
        return {"passed": False, "reason": violations[0], "checks": checks}

    checks.append({"name": "code_safety", "passed": True, "detail": "Generated TSX and CSS contain no unsafe APIs."})
    return {"passed": True, "reason": "", "checks": checks}
