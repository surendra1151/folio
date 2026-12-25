"""Migrate token storage and rewrap catalog secrets in one transaction."""
import argparse
import os
import tempfile

from . import store, vault


def migrate_tokens(db):
    db.execute("UPDATE mcp_tokens SET token_value=NULL WHERE revoked_at IS NOT NULL AND token_value IS NOT NULL")
    rows = db.execute("""SELECT user_id,workspace,token_hash,token_value FROM mcp_tokens
        WHERE token_value IS NOT NULL AND revoked_at IS NULL""").fetchall()
    changed = 0
    for uid, wid, digest, value in rows:
        provider = "mcp:"+wid
        if "." in value:
            raw = vault.reveal(uid,provider,value)
        else:
            raw = value
            db.execute("UPDATE mcp_tokens SET token_value=? WHERE token_hash=?",
                       (vault.seal(uid,provider,raw),digest))
            changed += 1
        if store.secret_hash(raw) != digest:
            raise vault.VaultError("MCP token verification failed.")
    return changed


def rotate(apply=False):
    from .github_app import LOCAL_CONFIG
    if not vault.kms.enabled():
        raise vault.VaultError("Cloud KMS key required.")
    changed = 0
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        migrate_tokens(db)
        for table, identifier, field, provider, prefix in (
                ("ai_settings","user_id","api_key","provider",""),
                ("company_provider","org","sealed","provider","company:"),
                ("mcp_tokens","token_hash","token_value","workspace","")):
            rows = db.execute(f"SELECT {identifier},{field},{provider} FROM {table} WHERE {field} IS NOT NULL").fetchall()
            for pk, value, purpose in rows:
                uid = prefix+pk
                if table == "mcp_tokens":
                    uid = db.execute("SELECT user_id FROM mcp_tokens WHERE token_hash=?",(pk,)).fetchone()[0]
                    purpose = "mcp:"+purpose
                wrapped = vault.rewrap(uid,purpose,value)
                if wrapped != value:
                    db.execute(f"UPDATE {table} SET {field}=? WHERE {identifier}=?",(wrapped,pk))
                    changed += 1
        for uid, value in db.execute("SELECT uid,sealed FROM mfa_factors").fetchall():
            wrapped = vault.rewrap(uid,"totp",value)
            if wrapped != value:
                db.execute("UPDATE mfa_factors SET sealed=? WHERE uid=?", (wrapped,uid))
                changed += 1
        if not apply:
            db.rollback()
    if LOCAL_CONFIG.exists() and os.getenv("FOLIO_LOCAL_DEV") == "1":
        value = LOCAL_CONFIG.read_text()
        wrapped = vault.rewrap("local-operator","github-app",value)
        if wrapped != value:
            changed += 1
            if apply:
                with tempfile.NamedTemporaryFile(dir=LOCAL_CONFIG.parent,mode="w",delete=False) as out:
                    out.write(wrapped)
                    out.flush()
                    os.fsync(out.fileno())
                os.replace(out.name, LOCAL_CONFIG)
    return changed


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(dict(credentials=rotate(args.apply),applied=args.apply))
