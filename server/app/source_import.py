"""Atomic, opt-in source discovery imports. Existing catalog content wins."""

import re
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from . import plans
from .registry.contracts import empty_contract
from .registry.commands import Name
from .registry.repository import Conflict, NotFound, transaction

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1024)]


class Metadata(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Export(Metadata):
    file: Text
    name: Text


class Example(Metadata):
    file: Text
    line: int = Field(ge=1)
    props: dict[Annotated[str, StringConstraints(pattern=r"^[A-Za-z]\w{0,63}$")],
                Annotated[str, StringConstraints(max_length=256)]] = Field(max_length=64)


class Snapshot(Metadata):
    examples: list[Example] = Field(default_factory=list, max_length=20)
    code: str = Field(min_length=1, max_length=40000)
    previewHtml: str | None = Field(default=None, max_length=80000)


class Component(Metadata):
    snapshot: Snapshot | None = None
    id: Text
    name: Name
    file: Text
    line: int = Field(ge=1)
    uses: int = Field(ge=0)
    exports: list[Export] = Field(max_length=100)


class Candidate(Metadata):
    values: dict[Text, Text] = Field(default_factory=dict, max_length=5000)

    def palette(self):
        aliases = {"background": "canvas", "foreground": "ink", "card": "surface",
                   "primary": "accent", "primary-foreground": "accentInk",
                   "border": "line", "muted-foreground": "muted", "accent-ink": "accentInk"}
        result = {}
        for name, value in self.values.items():
            key = name.removeprefix("--").removeprefix("color-")
            key = aliases.get(key, key)
            if key in ("canvas", "ink", "surface", "accent", "accentInk", "line", "muted"):
                if re.fullmatch(r"#[0-9a-fA-F]{6}", value):
                    result[key] = value
            elif key == "font" and re.fullmatch(r"""[\w, " '-]{1,60}""", value):
                result["font"] = value
                result["headingFont"] = value
            elif key in ("radius", "space") and re.fullmatch(r"\d{1,3}(?:\.\d+)?(?:rem|px)", value):
                result[key] = value
        # Keep unspecified surfaces legible when a dark canvas is detected.
        canvas = result.get("canvas", "#ffffff")
        if sum(int(canvas[i:i+2], 16) for i in (1, 3, 5)) < 300:
            result = {"surface": "#20242e", "ink": "#fafafa", "line": "#383e49",
                      "muted": "#b5bdca", "accent": "#ddd6fe", "accentInk": "#20143a", **result}
        return result

    name: Text
    root: Text
    version: Text | None = None
    evidence: list[Text] = Field(max_length=100)
    tokens: list[Text] = Field(max_length=5000)


class Batch(Metadata):
    systemId: Text | None = None
    name: Name | None = None
    library: Literal["none", "shadcn"] = "none"
    candidate: Candidate | None = None
    components: list[Component] = Field(max_length=500)

    @model_validator(mode="after")
    def validate_selection(self):
        if bool(self.systemId) == bool(self.name):
            raise ValueError("Choose an existing system or enter a new system name.")
        if not self.components and (self.systemId or not self.candidate):
            raise ValueError("Select at least one component.")
        if len({c.name.casefold() for c in self.components}) != len(self.components):
            raise ValueError("Select only one component per name for this system.")
        return self


def save(owner: str, batch: Batch) -> dict:
    target = batch.systemId
    added, skipped = [], []
    with transaction(owner) as registry:
        plans.check_import(registry.db, owner, len(batch.components))
        if not target:
            if registry.has_system(batch.name):
                raise Conflict("That system already exists. Choose it as the destination or change the name.")
            target = registry.create_system(
                batch.name, batch.library, "tailwind" if batch.library == "shadcn" else "css",
                tokens=batch.candidate.palette() if batch.candidate else None,
                source=batch.candidate.model_dump() if batch.candidate else None,
            )
        try:
            records = registry.open_system(target)
        except NotFound as exc:
            raise Conflict("Destination unavailable. Choose another system.") from exc
        known = records.matching("component", {c.name for c in batch.components})
        for component in batch.components:
            existing = known.get(component.name.casefold())
            metadata = component.model_dump(exclude={"snapshot"})
            description = f"Source reference: {component.file}:{component.line} · {component.uses} JSX uses at scan time."
            contract = empty_contract("component")
            if existing:
                old = records.get(existing)
                if (not component.snapshot or old.get("source") != metadata
                        or old["contract"] != contract or old["description"] != description):
                    skipped.append(component.name)
                    continue
            if component.snapshot:
                contract.update(component.snapshot.model_dump(exclude_none=True, exclude={"examples"}))
                if component.snapshot.examples:
                    metadata["examples"] = [e.model_dump() for e in component.snapshot.examples]
            records.write("component", component.name, description, contract,
                          existing=existing, source=metadata)
            added.append(component.name)
        if added:
            records.touch()
    return {"systemId": target, "added": added, "skipped": skipped}
