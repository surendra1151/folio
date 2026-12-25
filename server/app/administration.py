"""Organization plan changes and workspace-local administrative history."""
import json

from fastapi import HTTPException

from . import plans, store


def audit(db, workspace, actor, event, detail):
    # Callers supply curated fields, never raw requests or invitation credentials.
    db.execute("""INSERT INTO workspace_audit(workspace,actor,event,detail,created)
                  VALUES(?,?,?,?,?)""", (workspace, actor, event, detail, store.now()))


def history(db, space, before):
    if space["role"] not in ("owner", "admin"):
        raise HTTPException(403, "Administrator access required.")
    rows = db.execute("""SELECT a.id,a.created,a.event,a.detail,
        CASE WHEN a.actor LIKE 'operator:%' THEN 'Folio operator' ELSE a.actor END AS actor,u.username
        FROM workspace_audit a LEFT JOIN users u ON u.id=a.actor
        WHERE a.workspace=? AND a.id<? ORDER BY a.id DESC LIMIT 21""",
        (space["id"], before if before is not None else 2**63-1)).fetchall()
    return dict(events=[dict(r) for r in rows[:20]], more=len(rows)>20)


def owns_organization(db, org, uid):
    # A workspace owner may manage the whole plan only with ownership everywhere.
    return bool(org) and not db.execute("""SELECT 1 FROM workspaces w WHERE w.org=? AND NOT EXISTS
        (SELECT 1 FROM workspace_members m WHERE m.workspace=w.id AND m.uid=? AND m.role='owner')""",
        (org,uid)).fetchone()


def preview(db, org, uid):
    if not owns_organization(db, org, uid):
        raise HTTPException(403, "Ownership of every company workspace is required.")
    rows = db.execute("SELECT id,name FROM workspaces WHERE org=? ORDER BY id", (org,)).fetchall()
    current, _ = plans.resolve(db, rows[0]["id"])
    target = "Team" if current == "Enterprise" else "Enterprise"
    limits = plans.PLANS[target]
    impacts = []
    for row in rows:
        info = plans.describe(db,row["id"])
        _, effective, custom = plans.policy(db,row["id"],limits)
        seats = info["seatsUsed"] + info["seatsReserved"]
        warnings = []
        if seats >= limits.seats:
            warnings.append("New invitations paused")
        if seats > limits.seats and info["seatsReserved"]:
            warnings.append("Pending invitations cannot be accepted until seats fit")
        if limits.systems is not None and info["systemsUsed"] >= limits.systems:
            warnings.append("New design systems paused")
        if custom is not None and custom > limits.monthly_ai:
            warnings.append("Custom AI budget capped")
        if info["aiUsed"] >= effective:
            warnings.append("External AI budget exhausted")
        impacts.append(dict(id=row["id"], name=row["name"], seats=seats, systems=info["systemsUsed"],
                            requests=info["aiUsed"], budget=effective, warnings=warnings))
    pending = db.execute("SELECT id FROM plan_requests WHERE org=? AND status='pending'",(org,)).fetchone()
    return dict(current=current, target=target, seats=limits.seats, systems=limits.systems,
                ai=limits.monthly_ai, imports=limits.import_batch, workspaces=impacts,
                pending=pending[0] if pending else None)


def snapshot(review):
    # Ordinary usage within the same limits should not invalidate an approval.
    return json.dumps([review["current"],review["target"],review["seats"],review["systems"],
                       review["ai"],review["imports"],
                       [[w["id"],w["budget"],w["warnings"]] for w in review["workspaces"]]])


def log_change(db, org, actor, action, request_id, current, target):
    for row in db.execute("SELECT id FROM workspaces WHERE org=?", (org,)):
        audit(db,row[0],actor,action,f"{current} → {target} · Request {request_id}")


def request_change(db, space, uid, body):
    org = space["org"]
    review = preview(db, org, uid)
    if review["pending"] or body.get("target") != review["target"] or body.get("snapshot") != snapshot(review):
        raise HTTPException(409, "Plan or workspace impact changed. Refresh the preview.")
    rid = store.new_id()
    db.execute("""INSERT INTO plan_requests(id,org,requester,original,target,impact,status,created)
                  VALUES(?,?,?,?,?,?,'pending',?)""",
               (rid,org,uid,review["current"],review["target"],snapshot(review),store.now()))
    log_change(db,org,uid,"Plan requested",rid,review["current"],review["target"])
    return dict(id=rid)


def decide(db, rid, decision, actor, *, cancel_org=None):
    # The caller holds BEGIN IMMEDIATE through authorization, mutation and logging.
    row = db.execute("SELECT * FROM plan_requests WHERE id=? AND status='pending'", (rid,)).fetchone()
    if not row or (cancel_org is not None and row["org"] != cancel_org):
        raise HTTPException(409, "No matching pending request.")
    org = row["org"]
    if cancel_org is not None:
        if decision != "cancelled" or not owns_organization(db,org,actor):
            raise HTTPException(403, "Only the company owner can cancel a plan request.")
    elif decision not in ("approved","rejected"):
        raise HTTPException(400,"Invalid operator decision.")
    if decision == "approved":
        review = preview(db,org,row["requester"])
        if snapshot(review) != row["impact"]:
            raise HTTPException(409,"Plan impact changed. Reject this request and request a new review.")
        db.execute("""INSERT INTO organization_plans(org,plan) VALUES(?,?)
                      ON CONFLICT(org) DO UPDATE SET plan=excluded.plan""",(org,row["target"]))
    db.execute("UPDATE plan_requests SET status=?,resolved=?,reviewer=? WHERE id=?",
               (decision,store.now(),actor,rid))
    log_change(db,org,actor,"Plan "+decision,rid,row["original"],row["target"])
    return {"status":decision}
