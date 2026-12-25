"""Resolve component references only inside the selected workspace and system."""
import re

from .queries import metadata


def key(name):
    return re.sub(r"[\s_-]+", "", name.casefold()) or name.casefold()


def resolve(rows, name, record_id=None):
    if record_id:
        return next((r for r in rows if r["id"] == record_id), None)
    matches = [r for r in rows if key(r["name"]) == key(name)]
    exact = [r for r in matches if r["name"].casefold() == name.casefold()]
    candidates = exact or matches
    return candidates[0] if len(candidates) == 1 else None


def report(owner, system, brief, regions, children, code=None):
    rows = [{"name": r["name"], "id": r["id"]} for r in metadata(owner, system, "component")] if system else []
    phrase = " " + re.sub(r"[\W_]+", " ", brief.casefold()) + " "
    def mentioned(name):
        words = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", name)
        return any(" " + re.sub(r"[\W_]+", " ", text.casefold()).strip() + " " in phrase
                   for text in (name, words))
    matches = [r for r in rows if mentioned(r["name"])]
    requested = re.findall(r"(?i:\b(?:existing|reuse|reusing)\s+(?:the\s+)?(?:existing\s+)?)[`'\" ]*([A-Z][a-z0-9]+(?:[A-Z][A-Za-z0-9]*)+)\b", brief)
    missing = [n for n in requested if not resolve(rows,n)]
    required = list({r["id"]: r for n in requested if (r := resolve(rows,n))}.values())
    supplied = {key(n) for n in children}
    entries = {}
    for region in regions:
        name = region["component"]
        record_id = region.get("componentId")
        record = resolve(rows,name,record_id)
        state = "linked" if record else "new" if not record_id and key(name) in supplied else "missing"
        issue = code_issue(code,record["name"]) if record and code is not None else None
        entries[key(name)] = dict(name=name, state=state, record=record, issue=issue)
    for name in children:
        if key(name) not in entries:
            record = resolve(rows,name)
            entries[key(name)] = dict(name=name, state="linked" if record else "new", record=record)
    return dict(matches=matches[:12], required=required, missing=missing, entries=list(entries.values()))


def code_issue(code, name):
    """Static check for the direct JSX import convention used by Studio."""
    if not re.fullmatch(r"[A-Z][A-Za-z0-9_$]*", name):
        return None
    symbol = re.escape(name)
    source = re.sub(r"/\*.*?\*/|//[^\n]*", "", code, flags=re.S)
    if re.search(r"\b(?:function|class|const|let|var)\s+" + symbol + r"\b", source):
        return f"{name} is defined locally. Remove the duplicate and import the library component."
    imported = re.search(r"\bimport\s+(?:" + symbol + r"|\{[^}]*?\b" + symbol +
                         r"\b[^}]*\})\s+from\s*['\"]", source)
    if not imported or not re.search(r"<" + symbol + r"(?=[\s/>])",source):
        return f"Import {name} and render <{name} /> in the page code."
    return None
