"""Personal workspace IDs preserve existing catalog ownership and receipt keys."""
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from . import administration, company, plans, security, store, vault
from .administration import audit


def migrate(db):
    db.commit()
    db.execute("PRAGMA foreign_keys=OFF")
    try:
        db.executescript("""
        BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS organizations(id TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS company_settings(
          org TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
          accent TEXT, logo TEXT, domains_only INTEGER NOT NULL DEFAULT 0,
          google_only INTEGER NOT NULL DEFAULT 0, ai_limit INTEGER CHECK(ai_limit>=0));
        CREATE TABLE IF NOT EXISTS company_domains(
          org TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
          domain TEXT NOT NULL, challenge TEXT NOT NULL, expires TEXT NOT NULL, verified TEXT,
          PRIMARY KEY(org,domain));
        CREATE UNIQUE INDEX IF NOT EXISTS domain_owner ON company_domains(domain) WHERE verified IS NOT NULL;
        CREATE TABLE IF NOT EXISTS company_provider(
          org TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
          provider TEXT NOT NULL, model TEXT NOT NULL, sealed TEXT NOT NULL, hint TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS organization_plans(
          org TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
          plan TEXT NOT NULL CHECK(plan IN ('Team','Enterprise')));
        CREATE TABLE IF NOT EXISTS workspaces(
          id TEXT PRIMARY KEY, name TEXT NOT NULL, org TEXT REFERENCES organizations ON DELETE CASCADE,
          personal TEXT UNIQUE REFERENCES users ON DELETE CASCADE,
          CHECK ((org IS NULL) != (personal IS NULL)), UNIQUE(org,name));
        CREATE TABLE IF NOT EXISTS plan_requests(
          id TEXT PRIMARY KEY, org TEXT NOT NULL REFERENCES organizations(id),
          requester TEXT NOT NULL REFERENCES users(id), original TEXT NOT NULL, target TEXT NOT NULL,
          impact TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled')),
          created TEXT NOT NULL, resolved TEXT, reviewer TEXT);
        CREATE UNIQUE INDEX IF NOT EXISTS one_plan_request ON plan_requests(org) WHERE status='pending';
        CREATE TABLE IF NOT EXISTS workspace_audit(
          id INTEGER PRIMARY KEY AUTOINCREMENT, workspace TEXT NOT NULL, actor TEXT NOT NULL,
          event TEXT NOT NULL, detail TEXT NOT NULL, created TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS audit_by_workspace ON workspace_audit(workspace,id);
        CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON workspace_audit
          BEGIN SELECT RAISE(ABORT,'Append-only audit'); END;
        CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON workspace_audit
          BEGIN SELECT RAISE(ABORT,'Append-only audit'); END;
        CREATE TABLE IF NOT EXISTS workspace_policy(
          workspace TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
          imports INTEGER NOT NULL DEFAULT 1, mcp INTEGER NOT NULL DEFAULT 1,
          external_ai INTEGER NOT NULL DEFAULT 1, ai_budget INTEGER CHECK(ai_budget>=0));
        CREATE TABLE IF NOT EXISTS workspace_ai_usage(
          workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          month TEXT NOT NULL, requests INTEGER NOT NULL CHECK(requests>=0),
          PRIMARY KEY(workspace,month));
        CREATE TABLE IF NOT EXISTS github_pending(
          state TEXT PRIMARY KEY, uid TEXT NOT NULL, workspace TEXT NOT NULL, repo TEXT NOT NULL,
          branch TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS github_sources(
          id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          repo TEXT NOT NULL COLLATE NOCASE, repo_id INTEGER NOT NULL, installation INTEGER NOT NULL,
          branch TEXT NOT NULL, connected TEXT NOT NULL, connected_by TEXT NOT NULL, synced TEXT, inventory TEXT, last_run INTEGER,
          UNIQUE(workspace,repo_id,branch));
        CREATE TABLE IF NOT EXISTS github_imports(
          workspace TEXT NOT NULL, repo_id INTEGER NOT NULL, run INTEGER NOT NULL, migration INTEGER NOT NULL,
          PRIMARY KEY(workspace,repo_id,run));
        CREATE TABLE IF NOT EXISTS migration_runs(
          id INTEGER PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          repository TEXT NOT NULL, revision TEXT NOT NULL, created TEXT NOT NULL,
          files INTEGER NOT NULL, total INTEGER NOT NULL, added INTEGER, patched INTEGER NOT NULL,
          warnings INTEGER NOT NULL, rules TEXT NOT NULL, findings TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS migration_history ON migration_runs(workspace,id);
        CREATE TABLE IF NOT EXISTS design_releases(
          id TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
          system TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL,
          author TEXT NOT NULL, created TEXT NOT NULL, snapshot TEXT NOT NULL, findings TEXT NOT NULL,
          state TEXT NOT NULL CHECK(state IN ('blocked','pending','approved','rejected','published','revoked')),
          reviewer TEXT, note TEXT, UNIQUE(workspace,system,version));
        CREATE TRIGGER IF NOT EXISTS frozen_release BEFORE UPDATE OF
          id,workspace,system,version,name,author,created,snapshot,findings ON design_releases
          BEGIN SELECT RAISE(ABORT,'Immutable release'); END;
        CREATE TABLE IF NOT EXISTS release_grants(
          recipient TEXT REFERENCES workspaces(id), release TEXT REFERENCES design_releases(id),
          PRIMARY KEY(recipient,release));
        CREATE TABLE IF NOT EXISTS workspace_members(
          workspace TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE,
          uid TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
          role TEXT NOT NULL CHECK(role IN ('owner','admin','editor','viewer')), PRIMARY KEY(workspace,uid));
        CREATE INDEX IF NOT EXISTS member_workspaces ON workspace_members(uid,workspace);
        CREATE TABLE IF NOT EXISTS workspace_invites(
          digest TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE,
          email TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','editor','viewer')),
          expires TEXT NOT NULL, issuer TEXT NOT NULL REFERENCES users, UNIQUE(workspace,email));
        CREATE TABLE IF NOT EXISTS auth_limits(bucket TEXT PRIMARY KEY, hits INTEGER, expires INTEGER);
        CREATE INDEX IF NOT EXISTS auth_limits_expiry ON auth_limits(expires);
        CREATE TABLE IF NOT EXISTS email_codes(email TEXT, purpose TEXT, digest TEXT, expires REAL, PRIMARY KEY(email,purpose));
        CREATE TABLE IF NOT EXISTS identities(subject TEXT PRIMARY KEY, uid TEXT UNIQUE REFERENCES users ON DELETE CASCADE);
        CREATE TABLE IF NOT EXISTS challenges(
          state TEXT PRIMARY KEY, browser TEXT, nonce TEXT, verifier TEXT, expires TEXT);
        INSERT OR IGNORE INTO workspaces(id,name,personal) SELECT id,'Personal',id FROM users;
        """)
        if not db.execute("SELECT 1 FROM pragma_table_info('users') WHERE name='username'").fetchone():
            db.execute("ALTER TABLE users ADD COLUMN full_name TEXT NOT NULL DEFAULT ''")
            db.execute("ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE")
            db.execute("ALTER TABLE users ADD COLUMN verified INTEGER NOT NULL DEFAULT 0")
            db.execute("UPDATE users SET username='user-' || id, verified=id IN (SELECT uid FROM identities)")
            db.execute("CREATE UNIQUE INDEX unique_username ON users(username)")
        if not db.execute("SELECT 1 FROM pragma_table_info('challenges') WHERE name='setup'").fetchone():
            db.execute("ALTER TABLE challenges ADD COLUMN setup TEXT")
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='memberships'").fetchone():
            db.execute("""INSERT INTO workspace_members SELECT w.id,m.uid,m.role
                          FROM memberships m JOIN workspaces w ON w.org=m.org""")
            db.execute("DROP TABLE IF EXISTS invites")
            db.execute("DROP TABLE memberships")
        if not db.execute("SELECT 1 FROM pragma_table_info('mcp_tokens') WHERE name='workspace'").fetchone():
            db.execute("ALTER TABLE mcp_tokens ADD COLUMN workspace TEXT REFERENCES workspaces ON DELETE CASCADE")
            db.execute("UPDATE mcp_tokens SET workspace=user_id")
        # Rebuild both owning FKs together, preserving dependent records and receipts.
        for table in ("systems", "registry_receipts"):
            if any(row[2] == 'workspaces' for row in db.execute(f"PRAGMA foreign_key_list({table})")):
                continue
            fields = ("id,name,library,styling,tokens,created_at,updated_at,source" if table == "systems"
                      else "request_id,fingerprint,system_id,record_id,child_ids")
            schema = ("id TEXT PRIMARY KEY,name TEXT NOT NULL,library TEXT NOT NULL,styling TEXT NOT NULL,"
                      "tokens TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,source TEXT"
                      if table == "systems" else
                      "request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,system_id TEXT NOT NULL REFERENCES systems ON DELETE CASCADE,"
                      "record_id TEXT NOT NULL REFERENCES records ON DELETE CASCADE,child_ids TEXT NOT NULL,PRIMARY KEY(owner_id,request_id)")
            db.execute(f"CREATE TABLE scoped(owner_id TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE,{schema})")
            db.execute(f"INSERT INTO scoped SELECT owner_id,{fields} FROM {table}")
            db.execute(f"DROP TABLE {table}")
            db.execute(f"ALTER TABLE scoped RENAME TO {table}")
        db.execute("CREATE INDEX IF NOT EXISTS systems_scope ON systems(owner_id)")
        if not db.execute("SELECT 1 FROM pragma_table_info('ai_settings') WHERE name='version'").fetchone():
            db.execute("ALTER TABLE ai_settings ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
            for row in db.execute("SELECT * FROM ai_settings").fetchall():
                encrypted = vault.seal(row['user_id'], row['provider'], row['api_key'])
                db.execute("UPDATE ai_settings SET api_key=? WHERE user_id=?", (encrypted, row['user_id']))
        if not db.execute("SELECT 1 FROM pragma_table_info('ai_settings') WHERE name='hint'").fetchone():
            db.execute("ALTER TABLE ai_settings ADD COLUMN hint TEXT")
        for row in db.execute("SELECT * FROM ai_settings").fetchall():
            if row['version'] != 1:
                raise vault.VaultError("Unknown key version.")
            value = vault.reveal(row['user_id'], row['provider'], row['api_key'])
            if not row['hint']:
                db.execute("UPDATE ai_settings SET hint=? WHERE user_id=?", (store.key_hint(value),row['user_id']))
        for row in db.execute("SELECT org,provider,sealed FROM company_provider"):
            vault.reveal("company:"+row["org"], row["provider"], row["sealed"])
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise RuntimeError("Invalid workspace migration")
        db.commit()
    finally:
        db.rollback()
        db.execute("PRAGMA foreign_keys=ON")


def spaces(db, uid):
    return [dict(row) for row in db.execute("""
        SELECT w.id,w.name,w.org,c.logo,c.accent,o.name AS organization,coalesce(m.role,'owner') AS role
        FROM workspaces w LEFT JOIN organizations o ON o.id=w.org
        LEFT JOIN company_settings c ON c.org=w.org
        LEFT JOIN workspace_members m ON m.workspace=w.id AND m.uid=?
        WHERE w.personal=? OR m.uid IS NOT NULL ORDER BY o.name,w.name""", (uid,uid))]


def resolve(db, uid, target):
    for space in spaces(db, uid):
        if space["id"] == (target or uid):
            return space
    raise HTTPException(403, "Workspace unavailable. Switch workspaces.")


def overview(uid, target):
    with store.connect() as db:
        db.execute("BEGIN")
        items = spaces(db, uid)
        active = next((w for w in items if w['id'] == target), items[0])
        members = [dict(r) for r in db.execute("""SELECT uid,email,role,full_name AS fullName,username FROM workspace_members
            JOIN users ON uid=id WHERE workspace=? ORDER BY email""", (active['id'],))]
        pending = []
        if active["role"] in ("admin", "owner"):
            pending = [dict(r) for r in db.execute("""SELECT email, role, expires FROM workspace_invites
                WHERE workspace=? AND expires>? ORDER BY expires""", (active["id"],store.now()))]
        return dict(active=active, workspaces=items, members=members, pendingInvites=pending,
                    canManagePlan=administration.owns_organization(db,active["org"],uid),
                    plan=plans.describe(db, active["id"]))


def create_organization(db, uid, company, workspace="Main"):
    org, wid = store.new_id(), store.new_id()
    db.execute("INSERT INTO organizations VALUES(?,?)", (org, company))
    db.execute("INSERT INTO workspaces VALUES(?,?,?,NULL)", (wid, workspace, org))
    db.execute("INSERT INTO workspace_members VALUES(?,?,'owner')", (wid, uid))
    audit(db,wid,uid,"Company created","First workspace created")
    return wid


def apply_setup(db, uid, email, setup):
    """Apply the selected destination in the account creation transaction."""
    if "company" in setup:
        return create_organization(db, uid, setup["company"], setup["workspace"])
    if "digest" in setup:
        row = db.execute("""DELETE FROM workspace_invites WHERE digest=? AND expires>? AND email=?
                            RETURNING workspace,role""", (setup["digest"], store.now(), email)).fetchone()
        if not row:
            raise HTTPException(400, "Invalid or expired code for this email.")
        # Consuming the invite frees its reservation in the same transaction.
        company.check_admission(db, row["workspace"], email, uid)
        plans.check_seat(db, row["workspace"])
        db.execute("INSERT INTO workspace_members VALUES(?,?,?) ON CONFLICT DO NOTHING", (row["workspace"],uid,row["role"]))
        audit(db,row["workspace"],uid,"Invitation accepted",row["role"])
        return row["workspace"]
    return uid


def change(user, target, action, body):
    uid = user['id']
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if action in ("accept","organization") and db.execute(
                "SELECT 1 FROM directory_users WHERE uid=?", (uid,)).fetchone():
            raise HTTPException(403,"Managed accounts cannot join other organizations.")
        if action == "accept":
            return dict(id=apply_setup(db, uid, user["email"], {
                "digest": store.secret_hash(str(body.get("code", "")).strip())
            }))
        space = resolve(db, uid, target)
        org, role = space['org'], space['role']
        if action in ("request-plan","cancel-plan"):
            if not org or role != "owner":
                raise HTTPException(403,"Company owner required.")
            if action == "request-plan":
                return administration.request_change(db,space,uid,body)
            rid = body.get("requestId")
            if not isinstance(rid,str):
                raise HTTPException(400,"Select a request.")
            return administration.decide(db,rid,"cancelled",uid,cancel_org=org)
        if action == "policy":
            if role != "owner":
                raise HTTPException(403, "Only workspace owners can change feature settings.")
            previous = plans.describe(db,space["id"])
            plans.configure(db, space["id"], body)
            changes = [f"{k} {'on' if body[k] else 'off'}" for k,v in previous["features"].items() if body[k]!=v]
            if previous["customBudget"] != body["aiBudget"]:
                old_cap, cap = previous["customBudget"], body["aiBudget"]
                changes.append(f"AI budget {old_cap if old_cap is not None else 'default'} → {cap if cap is not None else 'default'}")
            if changes:
                audit(db,space["id"],uid,"Workspace settings updated"," · ".join(changes))
            return dict(ok=True)
        if action != "organization" and (not org or role not in ('owner','admin')):
            raise HTTPException(403, "Workspace administrator required.")
        if action in ("organization","workspace"):
            name = str(body.get("name") or "").strip()
            if not 1 <= len(name) <= 80:
                raise HTTPException(400,"Enter a name up to 80 characters.")
            if action == "organization":
                first = str(body.get("workspace", "Main")).strip()
                if not 1 <= len(first) <= 80:
                    raise HTTPException(400, "Enter a workspace name up to 80 characters.")
                return dict(id=create_organization(db, uid, name, first))
            if role != "owner":
                raise HTTPException(403, "Only owners can add workspaces.")
            wid = store.new_id()
            if not db.execute("INSERT INTO workspaces VALUES(?,?,?,NULL) ON CONFLICT DO NOTHING", (wid,name,org)).rowcount:
                raise HTTPException(409,"Workspace already exists.")
            db.execute("INSERT INTO workspace_members VALUES(?,?,'owner')", (wid, uid))
            audit(db,wid,uid,"Workspace created","Owner assigned")
            return dict(id=wid)
        wid = space["id"]
        allowed = ['viewer','editor'] + (['admin'] if role == 'owner' else [])
        if action == "cancel-invite":
            email = body.get("email")
            if not isinstance(email, str):
                raise HTTPException(400, "Select an invitation.")
            invite = db.execute("SELECT role FROM workspace_invites WHERE workspace=? AND email=?", (wid,email)).fetchone()
            if not invite or invite[0] not in allowed:
                raise HTTPException(403, "Cannot cancel this invitation.")
            db.execute("DELETE FROM workspace_invites WHERE workspace=? AND email=?", (wid,email))
            audit(db,wid,uid,"Invitation cancelled",invite[0])
            return dict(ok=True)
        new = body.get('role')
        if action != "remove" and new not in allowed:
            raise HTTPException(403,"Role unavailable.")
        if action == "invite":
            email = str(body.get('email','')).strip().lower()
            if '@' not in email or len(email)>254:
                raise HTTPException(400,"Enter an email address.")
            if db.execute("SELECT 1 FROM workspace_members JOIN users ON uid=id WHERE workspace=? AND email=?", (wid,email)).fetchone():
                raise HTTPException(409,"Already a member.")
            company.check_admission(db, wid, email)
            previous = db.execute("SELECT role FROM workspace_invites WHERE workspace=? AND email=? AND expires>?",
                                  (wid,email,store.now())).fetchone()
            if previous and previous[0] not in allowed:
                raise HTTPException(403, "Only owners can replace an admin invitation.")
            if not previous:
                plans.check_seat(db, wid)
            code = secrets.token_urlsafe(32)
            expiry = (datetime.now(timezone.utc)+timedelta(days=2)).isoformat()
            db.execute("INSERT INTO workspace_invites VALUES(?,?,?,?,?,?) ON CONFLICT(workspace,email) DO UPDATE SET digest=excluded.digest,role=excluded.role,expires=excluded.expires,issuer=excluded.issuer",
                       (store.secret_hash(code),wid,email,new,expiry,uid))
            audit(db,wid,uid,"Invitation replaced" if previous else "Invitation created",new)
            return dict(code=code)
        member = str(body.get('uid',''))
        old = db.execute("SELECT role FROM workspace_members WHERE workspace=? AND uid=?", (wid,member)).fetchone()
        if not old or old[0] not in allowed or action not in ('remove','role'):
            raise HTTPException(403,"Cannot change this member.")
        if action == "role" and old[0] == new:
            return dict(ok=True)
        count = db.execute("DELETE FROM workspace_invites WHERE issuer=? AND workspace=?", (member,wid)).rowcount
        if count:
            audit(db,wid,uid,"Pending invitations revoked",f"{count} issued by {member}")
        if action == "remove":
            db.execute("DELETE FROM workspace_members WHERE workspace=? AND uid=?", (wid,member))
            if db.execute("UPDATE directory_users SET active=0 WHERE uid=? AND workspace=?", (member,wid)).rowcount:
                db.execute("DELETE FROM sessions WHERE user_id=?", (member,))
                db.execute("DELETE FROM oauth_grants WHERE uid=?", (member,))
                db.execute("DELETE FROM mcp_tokens WHERE user_id=?", (member,))
            security.event(db, member, "Workspace membership removed")
            audit(db,wid,uid,"Member removed",f"{member} · {old[0]}")
            db.execute("DELETE FROM oauth_grants WHERE uid=? AND workspace=?",(member,wid))
            db.execute("DELETE FROM mcp_tokens WHERE user_id=? AND workspace=?",(member,wid))
        else:
            db.execute("UPDATE workspace_members SET role=? WHERE workspace=? AND uid=?", (new,wid,member))
            security.event(db, member, f"Workspace role changed · {old[0]} → {new}")
            if new == "admin":
                db.execute("DELETE FROM sessions WHERE user_id=?", (member,))
                security.event(db, member, "Admin promotion · sign in again")
            audit(db,wid,uid,"Member role changed",f"{member} · {old[0]} → {new}")
        return dict(ok=True)
