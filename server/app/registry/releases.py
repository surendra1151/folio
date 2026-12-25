"""Workspace-scoped, immutable design system releases."""
import json
import re

from fastapi import HTTPException

from .. import store, tenancy
from ..administration import audit
from .contracts import clean_contract
from .governance import check_references


def luminance(color):
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        return None
    def linear(x):
        return x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4
    return sum(weight * linear(int(color[i:i+2], 16) / 255)
               for i, weight in zip((1, 3, 5), (.2126, .7152, .0722)))


def inspect(snapshot):
    records = snapshot["records"]
    issues = []
    names = {}
    for record in records:
        identity = (record["kind"], record["name"].strip().casefold())
        if identity in names:
            issues.append("Duplicate " + record["kind"] + " name · " + record["name"])
        names[identity] = record["id"]
    pages = {r["id"]: r["name"] for r in records}
    for issue in check_references(records)["issues"]:
        location = pages[issue["pageId"]]
        if "regionIndex" in issue:
            location += f' · region {issue["regionIndex"] + 1}'
        issues.append(location + " · " + issue["reason"].replace("_", " "))
    for fg, bg in (("ink", "canvas"), ("ink", "surface"), ("accentInk", "accent")):
        pair = [luminance(snapshot["tokens"][key]) for key in (fg, bg)]
        if None in pair:
            issues.append(f"Use six-digit hex for {fg} and {bg}.")
        elif (max(pair) + .05) / (min(pair) + .05) < 4.5:
            issues.append(f"Increase {fg} on {bg} contrast to 4.5:1.")
    return issues


def capture(db, wid, system):
    row = db.execute("SELECT * FROM systems WHERE id=? AND owner_id=?", (system, wid)).fetchone()
    if not row:
        raise HTTPException(404, "System unavailable.")
    data = store.system_out(row)
    snapshot = {key: data[key] for key in ("name", "library", "styling", "tokens")}
    rows = db.execute("SELECT * FROM records WHERE system_id=? ORDER BY id", (system,)).fetchall()
    ids = {r["id"]: f"item-{i}" for i, r in enumerate(rows, 1)}
    snapshot["records"] = []
    for row in rows:
        contract = clean_contract(row["kind"], json.loads(row["contract"]))
        for region in contract["regions"]:
            ref = region.pop("componentId", None)
            if ref in ids:
                region["componentId"] = ids[ref]
        snapshot["records"].append(dict(id=ids[row["id"]], kind=row["kind"], name=row["name"],
                                        description=row["description"], contract=contract))
    return snapshot


def dashboard(db, space, uid):
    wid, org = space["id"], space["org"]
    admin = space["role"] in ("owner", "admin")
    releases = []
    if space["role"] != "viewer":
        for row in db.execute("""SELECT r.id,r.version,r.name,r.created,r.state,r.findings,r.note,
                r.author=? AS mine,a.username AS author,b.username AS reviewer
                FROM design_releases r LEFT JOIN users a ON a.id=r.author
                LEFT JOIN users b ON b.id=r.reviewer WHERE r.workspace=? ORDER BY r.created DESC""", (uid, wid)):
            recipients = [x[0] for x in db.execute("""SELECT w.name FROM release_grants g JOIN workspaces w
                ON w.id=g.recipient WHERE g.release=? ORDER BY w.name""", (row["id"],))]
            releases.append({**row, "findings": json.loads(row["findings"]), "recipients": recipients})
    shared = db.execute("""SELECT r.id,r.name,r.version,w.name AS publisher FROM release_grants g
        JOIN design_releases r ON r.id=g.release JOIN workspaces w ON w.id=r.workspace
        WHERE g.recipient=? AND w.org=? AND r.state='published' ORDER BY r.created DESC""", (wid, org))
    systems = db.execute("SELECT id,name FROM systems WHERE owner_id=? ORDER BY name", (wid,))
    targets = db.execute("SELECT id,name FROM workspaces WHERE org=? AND id<>? ORDER BY name", (org, wid))
    return dict(admin=admin, releases=releases, shared=list(map(dict, shared)),
                systems=list(map(dict, systems)) if space["role"] != "viewer" else [],
                targets=list(map(dict, targets)) if admin else [], viewer=space["role"] == "viewer")


def change(db, space, uid, body):
    wid = space["id"]
    action, rid = body.get("action"), body.get("id")
    if not isinstance(rid, str) or not isinstance(action, str):
        raise HTTPException(400, "Choose a system or release.")
    if space["role"] == "viewer" or (action != "submit" and space["role"] not in ("owner", "admin")):
        raise HTTPException(403, "Insufficient release permissions.")
    if action == "submit":
        snapshot = capture(db, wid, rid)
        findings = inspect(snapshot)
        version = db.execute("""SELECT coalesce(max(version),0)+1 FROM design_releases
            WHERE workspace=? AND system=?""", (wid, rid)).fetchone()[0]
        state = "blocked" if findings else "pending"
        release = store.new_id()
        db.execute("""INSERT INTO design_releases
            (id,workspace,system,version,name,author,created,snapshot,findings,state)
            VALUES(?,?,?,?,?,?,?,?,?,?)""", (release, wid, rid, version, snapshot["name"], uid,
                store.now(), json.dumps(snapshot), json.dumps(findings), state))
        audit(db, wid, uid, "Release submitted", f"{release} v{version} {state}")
        return
    row = db.execute("SELECT * FROM design_releases WHERE workspace=? AND id=?", (wid, rid)).fetchone()
    if not row:
        raise HTTPException(404, "Release unavailable.")
    expected = {"approve": "pending", "reject": "pending", "publish": "approved", "revoke": "published"}
    if expected.get(action) != row["state"]:
        raise HTTPException(409, "Release status changed. Refresh and try again.")
    if action in ("approve", "reject"):
        if uid == row["author"]:
            raise HTTPException(403, "A different administrator must review this version.")
        note = body.get("note", "")
        if not isinstance(note, str) or len(note) > 500 or (action == "reject" and not note.strip()):
            raise HTTPException(400, "Give a reason for rejection in 500 characters or fewer.")
        state = "approved" if action == "approve" else "rejected"
        db.execute("UPDATE design_releases SET reviewer=?,note=? WHERE id=?", (uid, note.strip(), rid))
    elif action == "publish":
        targets = body.get("targets")
        if not isinstance(targets, list) or not targets or not all(isinstance(t, str) for t in targets):
            raise HTTPException(400, "Select recipient workspaces.")
        for target in sorted(set(targets)):
            if target == wid or not db.execute("SELECT 1 FROM workspaces WHERE id=? AND org=?",
                                               (target, space["org"])).fetchone():
                raise HTTPException(400, "Invalid recipient workspace.")
            db.execute("INSERT INTO release_grants VALUES(?,?)", (target, rid))
            audit(db, wid, uid, "Release shared", f"{rid} to {target}")
        state = "published"
    else:
        db.execute("DELETE FROM release_grants WHERE release=?", (rid,))
        state = "revoked"
    db.execute("UPDATE design_releases SET state=? WHERE id=?", (state, rid))
    audit(db, wid, uid, "Release " + state, rid)


def run(uid, target, *, body=None, release=None):
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE" if body is not None else "BEGIN")
        space = tenancy.resolve(db, uid, target)
        if not space["org"]:
            return {"personal": True} if body is None and release is None else unavailable()
        if release is not None:
            row = db.execute("""SELECT r.snapshot FROM design_releases r JOIN workspaces w ON w.id=r.workspace
                WHERE r.id=? AND w.org=? AND ((r.workspace=? AND ? != 'viewer') OR
                (r.state='published' AND EXISTS(SELECT 1 FROM release_grants
                WHERE release=r.id AND recipient=?)))""",
                (release, space["org"], target, space["role"], target)).fetchone()
            if not row:
                unavailable()
            return json.loads(row[0])
        if body is not None:
            change(db, space, uid, body)
        return dashboard(db, space, uid)


def unavailable():
    raise HTTPException(404, "Release unavailable.")
