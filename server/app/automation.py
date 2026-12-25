"""Workspace-local history of advisory, user-supplied repository reports."""
import json
from typing import Annotated

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from . import plans, store, tenancy
from .administration import audit

Module = Annotated[str, StringConstraints(pattern=r"^[@a-zA-Z0-9_][@a-zA-Z0-9_./-]{0,159}$")]
Symbol = Annotated[str, StringConstraints(pattern=r"^[A-Z][a-zA-Z0-9_]{0,79}$")]
Count = Annotated[int, Field(ge=0, le=100_000_000)]


class Metadata(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Mapping(Metadata):
    source: Module = Field(alias="from")
    legacy: Symbol
    to: Module
    replacement: Symbol


class Finding(Metadata):
    file: str = Field(min_length=1, max_length=1024, pattern=r"^[^\x00-\x1f]+$")
    line: int = Field(ge=1, le=2_000_001)
    rule: Count
    patched: bool
    added: bool


class Report(Metadata):
    repository: str = Field(max_length=200, pattern=r"^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$")
    revision: str = Field(pattern=r"^(local|[0-9a-f]{7,64})$")
    files: Count
    warnings: Count
    comparison: bool
    rules: list[Mapping] = Field(min_length=1, max_length=100)
    findings: list[Finding] = Field(max_length=10000)

    @model_validator(mode="after")
    def consistent(self):
        keys = {(r.source, r.legacy) for r in self.rules}
        if len(keys) != len(self.rules) or any((r.to, r.replacement) in keys for r in self.rules):
            raise ValueError("Use unique, single-step mappings.")
        if any(f.rule >= len(self.rules) for f in self.findings):
            raise ValueError("Unknown mapping.")
        if len({f.file for f in self.findings}) > self.files:
            raise ValueError("File count mismatch.")
        return self


def history(uid, target, report=None, run=None):
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if report else "BEGIN")
        space = tenancy.resolve(db, uid, target)
        wid = space["id"]
        if run is not None:
            row = db.execute("SELECT findings FROM migration_runs WHERE workspace=? AND id=?",
                             (wid, run)).fetchone()
            if not row:
                raise HTTPException(404, "Report unavailable.")
            return json.loads(row[0])
        if report:
            if space["role"] == "viewer":
                raise HTTPException(403, "Editors or administrators can import reports.")
            plans.require_feature(db, wid, "imports")
            save_report(db, wid, uid, report)
        rows = db.execute("""SELECT id,repository,revision,created,files,total,added,patched,warnings,rules,
            (SELECT run FROM github_imports WHERE migration=migration_runs.id AND workspace=migration_runs.workspace) AS githubRun
            FROM migration_runs WHERE workspace=? ORDER BY id DESC LIMIT 50""", (wid,))
        return {"runs": [{**row, "rules": json.loads(row["rules"])} for row in rows],
                "canImport": space["role"] != "viewer" and plans.describe(db, wid)["features"]["imports"]}


def save_report(db, wid, uid, report):
    data = report.model_dump(by_alias=True)
    findings = report.findings
    added = sum(f.added for f in findings) if report.comparison else None
    result = db.execute("""INSERT INTO migration_runs
        (workspace,repository,revision,created,files,total,added,patched,warnings,rules,findings)
        VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id""", (wid, report.repository, report.revision, store.now(),
        report.files, len(findings), added, sum(f.patched for f in findings), report.warnings,
        json.dumps(data["rules"]), json.dumps(data["findings"])))
    audit(db, wid, uid, "Migration report imported", f"{report.repository} · {len(findings)} imports")
    return result.fetchone()[0]
