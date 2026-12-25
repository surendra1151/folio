"""Company management. The active workspace determines the organization."""
import base64
import re
import secrets
import sqlite3
from datetime import datetime, timezone, timedelta

import dns.resolver
from fastapi import HTTPException

from . import administration, plans, store, vault


def authorize(db, uid, workspace):
    row = db.execute("SELECT org FROM workspaces WHERE id=?", (workspace,)).fetchone()
    if not row or not administration.owns_organization(db,row[0],uid):
        raise HTTPException(403, "Ownership of all company workspaces is required.")
    return row[0]


def log(db, org, actor, action, detail):
    for w in db.execute("SELECT id FROM workspaces WHERE org=?", (org,)):
        administration.audit(db,w[0],actor,action,detail)


def dashboard(db, org):
    settings = db.execute("""SELECT o.name,c.accent,c.logo,c.ai_limit AS budget,
        c.domains_only AS domainsOnly,c.google_only AS googleOnly FROM organizations o
        LEFT JOIN company_settings c ON c.org=o.id WHERE o.id=?""", (org,)).fetchone()
    provider = db.execute("SELECT provider,model,hint FROM company_provider WHERE org=?", (org,)).fetchone()
    domains = [dict(row) for row in db.execute("""SELECT domain,verified,expires,
        CASE WHEN verified IS NULL THEN challenge END AS challenge
        FROM company_domains WHERE org=? ORDER BY domain""",(org,))]
    rows = db.execute("SELECT id,name FROM workspaces WHERE org=? ORDER BY name",(org,)).fetchall()
    spaces = []
    for row in rows:
        info = plans.describe(db,row["id"])
        spaces.append(dict(id=row["id"],name=row["name"],seats=info["seatsUsed"],
                           pending=info["seatsReserved"],systems=info["systemsUsed"],
                           requests=info["aiUsed"],budget=info["aiBudget"]))
    members = db.execute("""SELECT COUNT(DISTINCT uid) FROM workspace_members m JOIN workspaces w
                            ON w.id=m.workspace WHERE w.org=?""",(org,)).fetchone()[0]
    return {**dict(settings), "workspaces":spaces, "members":members, "domains":domains,
            "provider":dict(provider) if provider else None, "month":store.now()[:7],
            "used":sum(w["requests"] for w in spaces)}


def domain_name(value):
    domain = value.lower().strip().rstrip(".") if isinstance(value,str) else ""
    if len(domain)>235 or not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}",domain):
        raise HTTPException(400,"Enter a domain without a URL, path or wildcard.")
    return domain


def read_txt(domain):
    try:
        records = dns.resolver.resolve("_folio-verification."+domain+".","TXT",lifetime=5,search=False)
        return [b"".join(record.strings) for record in records]
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return []
    except dns.exception.DNSException as exc:
        raise HTTPException(503,"DNS lookup unavailable. Try again later.") from exc


def verify(uid, workspace, domain):
    # No network access while holding a SQLite write lock.
    with store.connect() as db:
        org = authorize(db,uid,workspace)
        row = db.execute("""SELECT challenge FROM company_domains
            WHERE org=? AND domain=? AND verified IS NULL AND expires>?""",(org,domain,store.now())).fetchone()
    if not row:
        raise HTTPException(409,"Start a new domain verification.")
    if row[0].encode() not in read_txt(domain):
        raise HTTPException(409,"The expected TXT record was not found. Check the value and allow time for DNS changes.")
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if authorize(db,uid,workspace) != org:
            raise HTTPException(403,"Workspace changed.")
        now = store.now()
        try:
            changed = db.execute("""UPDATE company_domains SET verified=?
                WHERE org=? AND domain=? AND challenge=? AND expires>? AND verified IS NULL""",
                (now,org,domain,row[0],now)).rowcount
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409,"This domain is already verified for another company.") from exc
        if not changed:
            raise HTTPException(409,"Verification changed or expired. Refresh and retry.")
        log(db,org,uid,"Domain verified",domain)
        return dashboard(db,org)


def check_admission(db, workspace, email, uid=None, *, managed_google=False):
    row = db.execute("""SELECT c.* FROM workspaces w JOIN company_settings c ON c.org=w.org
                        WHERE w.id=?""",(workspace,)).fetchone()
    if not row:
        return
    if row["domains_only"]:
        domain = email.rsplit("@",1)[-1].lower()
        if not db.execute("SELECT 1 FROM company_domains WHERE org=? AND domain=? AND verified IS NOT NULL",
                          (row["org"],domain)).fetchone():
            raise HTTPException(400,"This workspace requires a verified company email domain.")
        if uid and not db.execute("SELECT 1 FROM users WHERE id=? AND verified=1",(uid,)).fetchone():
            raise HTTPException(400,"Verify your email before joining this company.")
    if row["google_only"] and uid and not managed_google and not db.execute(
            "SELECT 1 FROM identities WHERE uid=?", (uid,)).fetchone():
        raise HTTPException(400,"This company requires a Google account to join.")


def logo_data(value):
    if value is None:
        return None
    prefix = "data:image/png;base64,"
    if not isinstance(value,str) or not value.startswith(prefix) or len(value)>88000:
        raise HTTPException(400,"Choose a PNG logo up to 64 KB.")
    try:
        raw = base64.b64decode(value[len(prefix):],validate=True)
    except ValueError:
        raw = b""
    if (len(raw)>65536 or raw[:16]!=b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            or any(not 1<=int.from_bytes(raw[i:i+4],"big")<=512 for i in (16,20))
            or not raw.endswith(b"\x00\x00\x00\x00IEND\xaeB\x60\x82")):
        raise HTTPException(400,"Choose a PNG logo up to 512 × 512 pixels and 64 KB.")
    return value


def change(uid, workspace, action, body):
    if action == "verify":
        return verify(uid,workspace,domain_name(body.get("domain")))
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        org = authorize(db,uid,workspace)
        db.execute("INSERT INTO company_settings(org) VALUES(?) ON CONFLICT DO NOTHING",(org,))
        if action == "brand":
            name, color = body.get("name"), body.get("accent")
            if not isinstance(name,str) or not 1<=len(name.strip())<=80 or not isinstance(color,str) or not re.fullmatch("#[a-fA-F0-9]{6}",color):
                raise HTTPException(400,"Enter a company name and a six-digit hex color.")
            db.execute("UPDATE organizations SET name=? WHERE id=?", (name.strip(),org))
            db.execute("UPDATE company_settings SET accent=?,logo=? WHERE org=?", (color,logo_data(body.get("logo")),org))
            log(db,org,uid,"Branding updated","Company name, logo and accent")
        elif action == "domain":
            domain = domain_name(body.get("domain"))
            expires = (datetime.now(timezone.utc)+timedelta(hours=48)).isoformat()
            token = "folio-verification="+secrets.token_urlsafe(32)
            if not db.execute("""INSERT INTO company_domains VALUES(?,?,?,?,NULL)
                ON CONFLICT(org,domain) DO UPDATE SET challenge=excluded.challenge,expires=excluded.expires
                WHERE company_domains.verified IS NULL""",(org,domain,token,expires)).rowcount:
                raise HTTPException(409,"Domain already verified.")
            log(db,org,uid,"Domain verification started",domain)
        elif action == "remove-domain":
            domain = domain_name(body.get("domain"))
            if not db.execute("DELETE FROM company_domains WHERE org=? AND domain=?",(org,domain)).rowcount:
                raise HTTPException(404,"Domain unavailable.")
            if db.execute("""SELECT 1 FROM company_settings WHERE org=? AND domains_only=1 AND NOT EXISTS
                (SELECT 1 FROM company_domains WHERE org=? AND verified IS NOT NULL)""",(org,org)).fetchone():
                raise HTTPException(409,"Disable the domain requirement before removing your last verified domain.")
            log(db,org,uid,"Domain removed",domain)
        elif action == "identity":
            domains, google = body.get("domainsOnly"), body.get("googleOnly")
            if type(domains) is not bool or type(google) is not bool:
                raise HTTPException(400,"Provide both identity settings.")
            if domains and not db.execute("SELECT 1 FROM company_domains WHERE org=? AND verified IS NOT NULL",(org,)).fetchone():
                raise HTTPException(409,"Verify a company domain first.")
            db.execute("UPDATE company_settings SET domains_only=?,google_only=? WHERE org=?", (domains,google,org))
            log(db,org,uid,"Admission policy updated",f"Company domain {domains} · Google {google}")
        elif action == "budget":
            budget = body.get("budget")
            if "budget" not in body or (budget is not None and (type(budget) is not int or not 0<=budget<=1000000000)):
                raise HTTPException(400,"Use a non-negative monthly request limit or leave it blank.")
            db.execute("UPDATE company_settings SET ai_limit=? WHERE org=?", (budget,org))
            log(db,org,uid,"Company AI budget updated",str(budget) if budget is not None else "Workspace limits only")
        elif action == "provider":
            provider, model, key = body.get("provider"),body.get("model"),body.get("key")
            if not isinstance(provider,str) or provider not in store.AI_PROVIDERS or not isinstance(model,str) or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,80}",model):
                raise HTTPException(400,"Choose a supported provider and enter a model ID.")
            key = key.strip().strip("\ufeff\u200b").strip() if isinstance(key, str) else ""
            if not key:
                raise HTTPException(400, "Paste your API key before saving.")
            if not key.isascii() or not key.isprintable() or " " in key:
                raise HTTPException(400, "The API key contains spaces or unsupported characters. Copy the key directly from your provider.")
            if not 8 <= len(key) <= 4096:
                raise HTTPException(400, "The API key must contain 8 to 4096 characters. Copy the complete key.")
            db.execute("INSERT INTO company_provider VALUES(?,?,?,?,?) ON CONFLICT(org) DO UPDATE SET provider=excluded.provider,model=excluded.model,sealed=excluded.sealed,hint=excluded.hint",
                       (org,provider,model,vault.seal("company:"+org,provider,key),store.key_hint(key)))
            log(db,org,uid,"Company provider saved",provider)
        elif action == "remove-provider":
            db.execute("DELETE FROM company_provider WHERE org=?",(org,))
            log(db,org,uid,"Company provider removed","Personal provider settings apply again")
        else:
            raise HTTPException(404,"Unknown company action.")
        return dashboard(db,org)
