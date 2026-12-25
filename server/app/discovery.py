"""Rank catalog metadata before loading any component source or previews."""

import heapq
import re

from .registry.queries import metadata

_IGNORE = set("a an and build component create design for in make of or page the to using with".split())


def terms(text: str) -> list[str]:
    text = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", text)
    words = re.findall(r"[^\W_]+", text.casefold())
    return [
        word[:-1] if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")) else word
        for word in words if word not in _IGNORE
    ]


# Only expand generation searches. Keep literal catalog lookup predictable.
CONCEPTS = (
    {"revenue", "expense", "profit", "financial", "metric", "kpi"},
    {"navbar", "sidebar", "navigation", "menu"},
    {"badge", "status", "pill"},
    {"avatar", "profile", "portrait"},
    {"transaction", "ledger", "payment"},
)


def search(user_id: str, system_id: str, query: str, kind: str | None = None, *, related=False) -> list[dict]:
    phrase = terms(query)
    wanted = set(phrase)
    if not wanted:
        return []

    expanded = {term for group in CONCEPTS if related and group & wanted for term in group}

    def candidates(rows):
        for row in rows:
            name = terms(row["name"])
            hits = wanted.intersection(name)
            other = wanted.intersection(terms(row["description"])) - hits
            concepts = expanded.intersection(name)
            if not hits and not other and not concepts:
                continue
            rank = (name == phrase, len(hits), bool(name) and hits == set(name), len(other), len(concepts))
            yield rank, row

    rows = metadata(user_id, system_id, kind)
    matches = heapq.nlargest(12, candidates(rows), key=lambda item: (*item[0], item[1]["id"]))
    return [
        {"id": row["id"], "kind": row["kind"], "name": row["name"],
         "description": row["description"][:140]}
        for _, row in matches
    ]
