"""Hosted deployment gate. Report check names only, never configuration values."""
import json
import os
import re
from urllib.parse import urlsplit

from . import kms, operations


def origin(value):
    try:
        url = urlsplit(value)
        return bool(url.scheme == "https" and url.hostname and url.username is None
                    and url.path in ("", "/") and not url.query and not url.fragment
                    and url.port != 0 and not re.search(r"[\s\\]", value))
    except ValueError:
        return False


def configuration(env):
    from psycopg.conninfo import conninfo_to_dict
    import psycopg
    try:
        db = conninfo_to_dict(env.get("FOLIO_POSTGRES_DSN", ""))
    except psycopg.Error:
        db = {}
    proxy = env.get("FOLIO_PROXY_KEY", "")
    metrics = env.get("FOLIO_METRICS_TOKEN", "")
    return {
        "hosted_mode": env.get("FOLIO_ENV") in ("staging", "production"),
        "development_disabled": env.get("FOLIO_LOCAL_DEV") != "1",
        "web_origin": origin(env.get("FOLIO_WEB_ORIGIN", "")),
        "mcp_origin": origin(env.get("FOLIO_MCP_URL", "")),
        "legacy_mcp_disabled": env.get("FOLIO_LEGACY_MCP") == "0",
        "proxy_secret": len(proxy.strip()) >= 32,
        "metrics_secret": len(metrics.strip()) >= 32 and metrics != proxy,
        "database_tls": bool(db.get("host") and not db["host"].startswith("/")
                             and db.get("sslmode") == "verify-full"),
        "cloud_key": kms.valid_resource(env.get("FOLIO_KMS_KEY", "")),
    }


def database():
    from . import postgres
    with postgres.raw() as db:
        row = db.execute("""
            SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
                AND NOT has_schema_privilege('folio','CREATE')
                AND NOT has_table_privilege('folio.security_events','UPDATE,DELETE,TRUNCATE')
                AND NOT has_table_privilege('folio.workspace_audit','UPDATE,DELETE,TRUNCATE')
                AND NOT has_table_privilege('folio.schema_versions','INSERT,UPDATE,DELETE,TRUNCATE')
                AND has_table_privilege('folio.security_events','INSERT')
                AND has_table_privilege('folio.workspace_audit','INSERT')
            FROM pg_roles WHERE rolname=current_user
        """).fetchone()
        return bool(db.pgconn.ssl_in_use and row and row[0] and operations.ready())


def key_roundtrip():
    data = os.urandom(32)
    aad = b"folio-hosted-readiness"
    return kms.transform(kms.transform(data, aad), aad, decrypt=True) == data


def check():
    checks = configuration(os.environ)
    if all(checks.values()):
        for name, probe in (("database_and_permissions", database), ("key_roundtrip", key_roundtrip)):
            try:
                checks[name] = probe()
            except Exception:
                checks[name] = False
    return checks


def enforce():
    if os.getenv("FOLIO_ENV", "development") in ("development", "test"):
        return
    failed = [name for name, ok in check().items() if not ok]
    if failed:
        raise RuntimeError("Hosted readiness failed for " + ", ".join(failed))


if __name__ == "__main__":
    results = check()
    print(json.dumps(results, sort_keys=True))
    raise SystemExit(0 if all(results.values()) else 1)
