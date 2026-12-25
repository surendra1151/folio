"""Local checks shared by Studio and MCP. No generated module is executed."""
import json
import re
import subprocess
from pathlib import Path
from threading import BoundedSemaphore
from .registry.contracts import TOKEN_KEYS

TOKENS = {key:re.sub("[A-Z]",lambda m:"-"+m[0].lower(),key) for key in TOKEN_KEYS}
TOKENS.update({"accent-ink":"accent-ink","font-sans":"font","font-heading":"heading-font"})

COMPILER = Path(__file__).resolve().parents[2] / "scripts/compile-artifact.mjs"
SLOTS = BoundedSemaphore(2)


def compile_artifact(contract, library, required, children=()):
    code = contract.get("code", "")
    if not code.strip():
        raise ValueError("Missing React source.")
    names = {r["component"] for r in contract.get("regions", [])}
    modules = {}
    for child in children:
        if isinstance(child, dict) and isinstance(child.get("name"),str) and child["name"] in names and isinstance(child.get("contract"), dict):
            body = child["contract"].get("code")
            if isinstance(body, str):
                modules[child["name"]] = body[:40000]
    for name, source in library.items():
        if name in names or name in required or re.search(r"<" + re.escape(name) + r"(?=[\s/>])", code):
            modules[name] = source
    if sum(map(len, modules.values())) > 480000:
        raise ValueError("Linked code exceeds the local compilation limit.")
    payload = dict(tokens=TOKENS, code=code, modules=modules, required=list(required))
    try:
        with SLOTS:
            process = subprocess.run(["node", "--max-old-space-size=384", str(COMPILER)],
                                     input=json.dumps(payload), capture_output=True,
                                     text=True, timeout=15, check=True)
        report = json.loads(process.stdout)
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        raise ValueError("Local compiler unavailable. Check Node, TypeScript and React types.") from None
    if report["issues"]:
        raise ValueError(" ".join(report["issues"]))
    if len(report["code"]) > 40000:
        raise ValueError("Repaired TSX exceeds the page limit.")
    contract["code"] = report["code"]
    if contract.get("styles"):
        contract["styles"] = re.sub(r"var\(--([\w-]+)(?=[,)])",
                                    lambda m:"var(--folio-"+TOKENS[m[1]] if m[1] in TOKENS else m[0],
                                    contract["styles"])
    for name in library:
        if name not in names and name in report["referenced"]:
            region = next((r for r in contract["regions"] if r["name"] == name and not r["component"]),None)
            if region:
                region["component"] = name
            elif len(contract["regions"]) >= 40:
                raise ValueError("Too many page regions.")
            else:
                contract["regions"].append(dict(name=name, component=name))
            report["repairs"].append("Linked region for " + name)
    return report["repairs"]
