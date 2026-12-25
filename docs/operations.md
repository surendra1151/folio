# Phase 7 local operations

## Check health and recovery

The per-user macOS agent dev.usefolio.local-operations runs at login and every ten minutes while logged in and awake. The local PostgreSQL cluster must be running. Inspect ~/Library/Application Support/Folio/status.json for the UTC check time, alerts and counters. Investigate a stale timestamp after two missed checks. Run these commands from server with the local Python runtime.

```sh
export PYTHONPATH="$PWD/data/pg-runtime"
export FOLIO_LOCAL_DEV=1
python3 install_watchdog.py
python3 -m app.watchdog
python3 -m app.backup --verify
python3 -m app.backup --force
python3 -m app.backup --restore-drill --compare-live
```

Pause writes before forcing a backup and comparing it. Omit --compare-live for older archives. The drill creates and drops a temporary database, checks provider credentials and leaves the original database alone. Sessions, email codes, directory states, pending GitHub authorizations and challenges restore empty. Expect users to sign in again. For real recovery restore into a separate cluster with matching database roles, validate data and access before switching traffic, and preserve the existing cluster for rollback.

Backups are encrypted in memory and saved under ~/Library/Application Support/Folio/Backups every 24 hours. Keep the last 14 successful archives, including manual runs. Monitor memory as the database grows. Protect a recovery copy of ~/.config/folio/master.key separately from the archives. Database dumps exclude operator files such as the GitHub App config and local environment. Back up those files separately using approved secret storage. A lost key can make recovery impossible.

The agent reads /ready and /metrics on loopback port 3848. Metrics require a bearer secret in server/data/metrics.token locally or FOLIO_METRICS_TOKEN (32 or more random characters). Counters reset at process restart. Status records only the latest check. Investigate API and database availability, new server errors, backup failures or backup age over 26 hours. Check disk space, cluster state and key availability before retrying. No external notifications are configured.

## Managed key rollout

The local scheduler is for the default local file key only. Before changing key sources, unload the agent and move its plist out of LaunchAgents. Provision a replacement backup job using the same key configuration as the app.

```sh
launchctl bootout "gui/$(id -u)/dev.usefolio.local-operations"
```

Use a symmetric Google Cloud KMS key and a workload identity with encrypt/decrypt permission scoped to that key. Supply Application Default Credentials and set FOLIO_KMS_KEY to projects/PROJECT/locations/LOCATION/keyRings/RING/cryptoKeys/KEY. Keep the existing key accessible during migration. New writes use KMS as soon as configured. Run from server with the exact database and key environment exported.

1. Verify a fresh backup, stop writers and test in staging first.
2. Run `python3 -m app.key_admin` for a rollback-only trial.
3. Run `python3 -m app.key_admin --apply` and repeat the trial. Expect zero remaining changes. Catalog updates commit together. The local GitHub App file updates separately in local development. Retry after resolving any file failure.
4. Restart, check readiness, provider access and MCP access. Test a new restore. Keep the prior key for historical backups. If migration fails after commit, retain KMS access and pause writes before restoring the pre-change snapshot.

The migration skips already managed envelopes. Retain referenced KMS key versions. This tool does not transfer between managed keys. Production still needs off-site storage, point-in-time recovery, external monitoring and a timed recovery exercise against the production plan.

## Privileged sign-in

For an existing PostgreSQL schema at version 2, stop Folio, take and verify an encrypted backup, then run `psql -X -f app/migrations/upgrade_mfa.sql` from server as schema owner against the intended catalog. Restart with the updated Python dependencies. Fresh catalogs include schema version 3. Backups retain encrypted factors and hashed recovery codes but exclude MFA sessions. After a restore, review whether any previously consumed recovery codes or replaced authenticators were restored.

Company owners and admins must sign in again after rollout. Sign in using the usual provider, scan the locally generated QR code in an authenticator app and enter its six-digit code within ten minutes. Save the eight one-time recovery codes privately before leaving the page. Enrollment revokes other interactive sessions. Verification lasts up to eight hours. An enrolled account keeps MFA after demotion. Existing MCP and SCIM tokens remain separate.

To replace a device, sign in, select **Use a recovery code**, enter one saved code and enroll the replacement. The recovery code is consumed immediately. Finish verification before leaving the page and save the new codes. The previous factor and remaining old codes stop working when replacement completes. Password recovery preserves MFA. There is no self-service bypass for losing both the device and all codes. Keep a separately enrolled second owner available for business continuity.

## Browser sessions and security history

To upgrade a schema 4 PostgreSQL deployment, stop writers and verify an encrypted backup. Run `psql -X -f app/migrations/upgrade_security.sql` from server as the schema owner against the intended database. Restart Folio. Prior sessions lack the required device record, so everyone must sign in again. MFA enrollment is preserved. Rollback requires restoring the matching application and database versions together.

Open **Settings → Security** to review your account across workspaces. Browser and operating system labels are estimates. Multiple sessions can share a label. Use the sign-in time and last activity to distinguish them. Session identifiers displayed through the API are random management IDs separate from authentication credentials.

- Sessions expire after 12 idle hours or seven days total. SSO and completed MFA sessions retain the shorter eight-hour cap. Expired sessions are refused on the next request. A previously rendered page may remain visible until it contacts Folio again.
- Sign in again after 15 minutes to change profile, sessions, credentials, permissions, directory configuration or release approvals. Save unsent work first. The app does not automatically retry sensitive changes.
- Revoke one other session, all others, or all sessions. Sign-out covers browser access across workspaces. Revoke MCP connections separately in Integrations. Password reset also revokes MCP access.
- Review personal security history for sign-in attempts, factor changes, session revocations and account changes. Workspace administration history remains separate. Events use fixed action descriptions and coarse device labels. The PostgreSQL runtime can insert and read events only. Database owners retain maintenance access.
- Encrypted backups retain security events and omit session state. The local pilot has no automatic audit retention cutoff or external log forwarding. Define both before hosted deployment.

## Hosted startup checks

Set FOLIO_ENV explicitly to staging or production in the API deployment. An unset value defaults to development and skips the startup gate. Require the following command as a release step from server/ with the runtime identity and environment. It exits nonzero even for an unset mode and prints only check names and outcomes.

```sh
python3 -m app.readiness
```

- Set FOLIO_WEB_ORIGIN and FOLIO_MCP_URL to HTTPS origins without paths. Disable FOLIO_LOCAL_DEV and set FOLIO_LEGACY_MCP=0 after migrating token clients.
- Supply distinct random FOLIO_PROXY_KEY and FOLIO_METRICS_TOKEN values of at least 32 characters via secret management. Configure trusted ingress before testing sign-in.
- Use FOLIO_POSTGRES_DSN with an explicit DNS host and sslmode=verify-full. Install the trusted CA. Apply migrations and runtime grants separately. The probe checks transport, schema readiness, role attributes and effective table permissions on audit and migration tables.
- Set FOLIO_KMS_KEY to the Cloud KMS crypto key resource. The probe encrypts and decrypts random bytes with workload credentials. Test access to existing wrapped keys before cutover.
- Package scripts/check-instances.mjs at the repository root under scripts/ with Node and the TypeScript package resolvable by the API. A frontend-only production dependency install can omit TypeScript.

Before launch, separately exercise external alert delivery, point-in-time recovery into an isolated environment, offsite backups, enterprise identity and the public ingress. Record actual data loss and recovery time. A passing startup check does not establish these outcomes.
