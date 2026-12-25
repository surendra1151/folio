"""Workspace limits. Only server-side provisioning can grant Enterprise."""
from dataclasses import dataclass

from fastapi import HTTPException

from . import store


@dataclass(frozen=True)
class Limits:
    systems: int | None
    import_batch: int
    seats: int = 1
    monthly_ai: int = 100


# Pilot defaults, independent of billing and membership roles.
PLANS = {
    "Personal": Limits(10, 25),
    "Team": Limits(100, 500, 25, 2000),
    "Enterprise": Limits(None, 500, 250, 20000),
}


class LimitReached(Exception):
    pass


def resolve(db, workspace):
    row = db.execute("""
        SELECT w.org, p.plan FROM workspaces w
        LEFT JOIN organization_plans p ON p.org=w.org WHERE w.id=?
    """, (workspace,)).fetchone()
    if row is None:
        raise LimitReached("Workspace unavailable.")
    name = "Personal" if row[0] is None else row[1] or "Team"
    return name, PLANS[name]


def system_count(db, workspace):
    return db.execute("SELECT COUNT(*) FROM systems WHERE owner_id=?", (workspace,)).fetchone()[0]


def describe(db, workspace):
    name, limits = resolve(db, workspace)
    features, budget, custom = policy(db, workspace, limits)
    month = store.now()[:7]
    used = db.execute("SELECT requests FROM workspace_ai_usage WHERE workspace=? AND month=?",
                      (workspace, month)).fetchone()
    active, pending = seat_usage(db, workspace, name)
    shared = db.execute("""SELECT p.provider,p.model FROM company_provider p
        JOIN workspaces w ON w.org=p.org WHERE w.id=?""", (workspace,)).fetchone()
    return dict(sharedProvider=dict(shared) if shared else None, companyPaused=company_paused(db, workspace, month),
                name=name, features=features, seatsUsed=active, seatsReserved=pending,
                seatLimit=limits.seats, aiMonth=month, aiUsed=used[0] if used else 0,
                aiBudget=budget, customBudget=custom, aiLimit=limits.monthly_ai, systemsUsed=system_count(db, workspace),
                systemLimit=limits.systems, importLimit=limits.import_batch)


def check_create(db, workspace):
    # Called under the registry write lock, after idempotent replay.
    name, limits = resolve(db, workspace)
    if limits.systems is not None and system_count(db, workspace) >= limits.systems:
        raise LimitReached(f"{name} allows {limits.systems} design systems per workspace. Use an existing system.")


def check_import(db, workspace, size):
    name, limits = resolve(db, workspace)
    require_feature(db, workspace, "imports")
    if size > limits.import_batch:
        raise LimitReached(f"{name} allows up to {limits.import_batch} components per import.")


def seat_usage(db, workspace, name):
    if name == "Personal":
        return 1, 0
    members = db.execute("SELECT COUNT(*) FROM workspace_members WHERE workspace=?", (workspace,)).fetchone()[0]
    reserved = db.execute("SELECT COUNT(*) FROM workspace_invites WHERE workspace=? AND expires>?",
                          (workspace, store.now())).fetchone()[0]
    return members, reserved


def check_seat(db, workspace):
    name, limits = resolve(db, workspace)
    if sum(seat_usage(db, workspace, name)) >= limits.seats:
        raise LimitReached(f"{name} has no available seats. Remove a member or cancel a pending invitation.")


def policy(db, workspace, limits):
    row = db.execute("SELECT imports,mcp,external_ai,ai_budget FROM workspace_policy WHERE workspace=?",
                     (workspace,)).fetchone()
    imports, mcp, external, cap = row or (1, 1, 1, None)
    return (dict(imports=bool(imports), mcp=bool(mcp), externalAI=bool(external)),
            limits.monthly_ai if cap is None else min(cap, limits.monthly_ai), cap)


def configure(db, workspace, body):
    _, limits = resolve(db, workspace)
    cap = body.get("aiBudget")
    flags = [body.get(field) for field in ("imports", "mcp", "externalAI")]
    if set(body) != {"imports","mcp","externalAI","aiBudget"} or any(type(v) is not bool for v in flags):
        raise HTTPException(400, "Provide all workspace feature settings.")
    if cap is not None and (type(cap) is not int or not 0 <= cap <= limits.monthly_ai):
        raise HTTPException(400, f"Enter a monthly request budget from 0 to {limits.monthly_ai}.")
    db.execute("""INSERT INTO workspace_policy(workspace,imports,mcp,external_ai,ai_budget) VALUES(?,?,?,?,?)
                  ON CONFLICT(workspace) DO UPDATE SET imports=excluded.imports,mcp=excluded.mcp,
                  external_ai=excluded.external_ai,ai_budget=excluded.ai_budget""", (workspace,*flags,cap))


def require_feature(db, workspace, feature):
    _, limits = resolve(db, workspace)
    features, _, _ = policy(db, workspace, limits)
    if not features[feature]:
        raise LimitReached("This feature is disabled by the workspace owner.")


class AIBudgetReached(LimitReached):
    pass


def reserve_ai(workspace):
    """One external generation attempt, including provider retries, per UTC month."""
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        _reserve_ai(db, workspace)


def company_paused(db, workspace, month):
    return bool(db.execute("""SELECT 1 FROM workspaces w JOIN company_settings c ON c.org=w.org
        WHERE w.id=? AND c.ai_limit IS NOT NULL AND c.ai_limit <= (
        SELECT COALESCE(SUM(u.requests),0) FROM workspace_ai_usage u
        JOIN workspaces sibling ON sibling.id=u.workspace WHERE sibling.org=w.org AND u.month=?)""",
        (workspace, month)).fetchone())


def provider_for_generation(workspace, actor, fallback):
    from . import vault
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        shared = db.execute("""SELECT p.* FROM company_provider p
            JOIN workspaces w ON w.org=p.org WHERE w.id=?""", (workspace,)).fetchone()
        if shared:
            key = vault.reveal("company:"+shared["org"], shared["provider"], shared["sealed"])
            provider = (shared["provider"], shared["model"], key)
        else:
            provider = fallback(actor)
        if provider:
            _reserve_ai(db, workspace)
        return provider


def _reserve_ai(db, workspace):
    month = store.now()[:7]
    if company_paused(db, workspace, month):
        raise AIBudgetReached("Monthly company AI budget reached. Use the built-in generator.")
    _, limits = resolve(db, workspace)
    features, budget, _ = policy(db, workspace, limits)
    if not features["externalAI"]:
        raise AIBudgetReached("External AI is disabled in this workspace. Use the built-in generator.")
    if not budget or not db.execute("""
        INSERT INTO workspace_ai_usage(workspace,month,requests) VALUES(?,?,1)
        ON CONFLICT(workspace,month) DO UPDATE SET requests=workspace_ai_usage.requests+1 WHERE workspace_ai_usage.requests<?
    """, (workspace, month, budget)).rowcount:
        raise AIBudgetReached("Monthly workspace AI budget reached. Use the built-in generator.")
