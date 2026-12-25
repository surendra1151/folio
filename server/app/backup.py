"""Local PostgreSQL custom dumps, encrypted before writing to disk."""
import argparse
import fcntl
import os
import subprocess
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from . import vault

DATA = Path(__file__).resolve().parents[1]/"data"
BIN = DATA/"pg-runtime/pgserver/pginstall/bin"
ROOT = Path.home()/"Library/Application Support/Folio/Backups"
AAD = b"folio:postgres:backup:v1"
KEEP = 14


def encrypt(data):
    key, nonce = os.urandom(32), os.urandom(12)
    return vault.wrap(key,AAD).encode()+b"\n"+nonce+AESGCM(key).encrypt(nonce,data,AAD)


def decrypt(data):
    envelope, body = data.split(b"\n",1)
    key = vault.unwrap(envelope.decode(),AAD)
    return AESGCM(key).decrypt(body[:12],body[12:],AAD)


def archives(root):
    return sorted(p for p in root.glob("folio-????????T??????Z.pgenc") if p.is_file() and not p.is_symlink())


def age(root):
    files = archives(root)
    return max(0,int(time.time()-files[-1].stat().st_mtime)) if files else None


def pg(tool, *args, data=None):
    return subprocess.run([str(BIN/tool),*args],input=data,capture_output=True,check=True,timeout=300,
        env={"PATH":"/usr/bin:/bin","PGHOST":str(DATA/"pg-local"),"PGDATABASE":"folio_local"}).stdout


def dump():
    if os.getenv("FOLIO_POSTGRES_DSN") or not (DATA/"postgres.enabled").exists():
        raise RuntimeError("The scheduled backup is for the local Folio cluster only")
    if not vault.kms.enabled():
        vault.wrapping_key()
    return pg("pg_dump","-Fc","--exclude-table-data=folio.oauth_requests","--exclude-table-data=folio.oauth_grants","--exclude-table-data=folio.session_details","--exclude-table-data=folio.sessions","--exclude-table-data=folio.mfa_sessions","--exclude-table-data=folio.email_codes",
              "--exclude-table-data=folio.directory_states","--exclude-table-data=folio.github_pending",
              "--exclude-table-data=folio.challenges")


def verified(path):
    data = decrypt(path.read_bytes())
    if not data.startswith(b"PGDMP"):
        raise ValueError("Invalid PostgreSQL archive")
    pg("pg_restore","--list",data=data)
    return data


def create(root, force=False):
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    if root.is_symlink() or root.stat().st_mode & 0o077:
        raise PermissionError("Private backup directory required")
    with (root/".lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        elapsed = age(root)
        if not force and elapsed is not None and elapsed < 86400:
            return None
        path = root/datetime.now(timezone.utc).strftime("folio-%Y%m%dT%H%M%SZ.pgenc")
        if path.exists():
            raise FileExistsError
        raw = dump()
        with tempfile.NamedTemporaryFile(dir=root,delete=False) as out:
            tmp = Path(out.name)
            out.write(encrypt(raw))
            out.flush()
            os.fsync(out.fileno())
        try:
            if verified(tmp) != raw:
                raise ValueError("Archive mismatch")
            os.replace(tmp,path)
        finally:
            tmp.unlink(missing_ok=True)
        for expired in archives(root)[:-KEEP]:
            expired.unlink()
        return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--force",action="store_true")
    parser.add_argument("--verify",action="store_true")
    parser.add_argument("--restore-drill",action="store_true")
    parser.add_argument("--compare-live",action="store_true")
    args = parser.parse_args()
    if args.restore_drill or args.verify:
        data = verified(archives(ROOT)[-1])
        if args.restore_drill:
            name = "folio_drill_"+os.urandom(8).hex()
            pg("createdb",name)
            try:
                pg("pg_restore","--exit-on-error","-d",name,data=data)
                result = pg("psql","-XAt","-v","ON_ERROR_STOP=1","-d",name,"-c",
                            "SELECT count(*) FROM folio.users; SELECT count(*) FROM folio.workspace_members; SELECT count(*) FROM folio.records;")
                print("Restored users, memberships, records",result.decode().split())
                import psycopg
                from psycopg import sql
                from collections import Counter
                from .postgres import rows
                from .store import check_postgres
                with psycopg.connect(host=str(DATA/"pg-local"),dbname=name,row_factory=rows) as restored:
                    restored.execute("SET search_path TO folio")
                    check_postgres(restored, archive=True)
                    print("Restored credential check passed")
                    if args.compare_live:
                        with psycopg.connect(host=str(DATA/"pg-local"),dbname="folio_local") as live:
                            query = "SELECT tablename FROM pg_tables WHERE schemaname='folio'"
                            tables = set(live.execute(query))
                            if not tables or tables != set(restored.execute(query)):
                                raise ValueError("Schema mismatch")
                            for (table,) in tables:
                                select = sql.SQL("SELECT * FROM folio.{}").format(sql.Identifier(table))
                                expected = [] if table in {"session_details","oauth_requests","oauth_grants","mfa_sessions","sessions","email_codes","directory_states","github_pending","challenges"} else live.execute(select)
                                if Counter(expected) != Counter(restored.execute(select)):
                                    raise ValueError("Restore differs from live catalog: "+table)
                            print("Compared",len(tables),"tables")
            finally:
                pg("dropdb",name)
        print("Archive verified")
    else:
        print("Backup verified and saved" if create(ROOT,args.force) else "Backup current")
