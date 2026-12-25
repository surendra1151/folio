# PostgreSQL cutover runbook

Local cutover is complete on the development Mac. The private server/data/postgres.enabled marker selects folio_local over the pg-local Unix socket with the folio_api login. npm run dev starts the local cluster when needed. The cluster stays up after the app exits. For manual Python CLI commands from server, set PYTHONPATH="$PWD/data/pg-runtime" and FOLIO_LOCAL_DEV=1. The pre-cutover SQLite backup and post-copy PostgreSQL dump are in server/data/cutover-backup with owner-only access. These are local files, not off-site backups. The original SQLite file is frozen. Do not run the SQLite drill as a check of current PostgreSQL data.

An explicit FOLIO_POSTGRES_DSN takes precedence. Without either configuration the default is SQLite. For local rollback follow the reconciliation steps below and disable the marker only after stopping all clients. The migration reads server/data/folio.db in read-only mode. It requires the current Folio SQLite schema and a dedicated PostgreSQL database without a folio schema. Budget enough RAM for the largest table and its comparison copy. This is an offline migration for the pilot catalog.

## Rehearsal

Install server/requirements.txt in the API environment. Run the commands below from server. Inject FOLIO_POSTGRES_DSN through the process environment using a migration role with CREATE on the target database. Keep the existing FOLIO_MASTER_KEY available through secret storage. Local development can use FOLIO_LOCAL_DEV=1 with the existing local key. Never put credentials in version control or command arguments.

1. Use a disposable test database for `python3 -m app.pg_tests`. It creates isolated schemas and removes them after the run. Run `python3 -m unittest discover -s tests` with the DSN unset for SQLite and legacy upgrade coverage.
2. Point the migration role at a fresh rehearsal database. Run `python3 -m app.migrate_postgres`. The default rolls back after checking SQLite integrity, foreign keys, columns, exact row multisets, workspace roles, organization ownership, plans and provider key readability.
3. Run `python3 -m app.migrate_postgres --commit` to persist a copy. Session rows, email codes, OAuth challenges and pending GitHub authorizations are intentionally left empty. Workspace invitations, MCP bindings, revoked states and encrypted provider values are preserved. Reusing an existing schema fails.
4. Restore a PostgreSQL backup into a separate database. Point the DSN at the restored copy and run `python3 -m app.migrate_postgres --verify` before any writes on either side. This comparison is read-only. Check sequence advancement in the disposable restore only.

## Cutover

Schedule downtime. Stop all writers including polling, webhooks, MCP and administrative jobs. Keep a protected SQLite backup and separately protected key recovery material. Re-run the migration into a fresh target, verify it and back it up. Apply app/migrations/runtime.sql as the owner after provisioning a non-owner folio_runtime role. Grant membership to the dedicated API login. Keep DDL and schema ownership out of the API role.

Configure every API and worker process with the runtime DSN and original key. Confirm readiness, test sign-in, workspace switching, denied access, audit exports and MCP isolation before accepting traffic. Require fresh sign-in. For rollback before new writes, stop PostgreSQL clients, invalidate old SQLite sessions and temporary auth state, unset the DSN and restart on the original catalog. After new writes, freeze both sides and reconcile changes before rollback. No reverse replication is provided.

Application permissions remain enforced by Folio. Database row-level policies, managed backups, hosted failover, connection pooling and load testing remain hosted gates. The compatibility layer serializes explicit write transactions with an advisory lock. The SQLite restore drill remains SQLite-specific.
