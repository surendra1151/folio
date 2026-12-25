# Connect an MCP client

1. Sign in to Folio and open **Integrations** in the intended workspace. Complete privileged MFA if prompted.
2. Copy the JSON configuration into an HTTP MCP client with OAuth support. The local endpoint is `http://127.0.0.1:3848/mcp`. The client must be able to reach this machine. A hosted connector cannot reach your laptop through its own loopback address.
3. Start the connection from the client. In Folio verify your email and the callback address. App names are self-reported. Deny unexpected prompts. If asked to sign in, finish in the new tab and return to the original consent page.
4. Choose one workspace and leave only **Read catalog** selected for the first test. Ask the client to list systems. Check that it sees only that workspace and cannot save changes.
5. In Integrations, check the client name, scopes, last use and expiration. Revoke the connection and confirm another request needs authorization. A client may automatically reopen its sign-in flow.

| Scope | Tools |
| --- | --- |
| catalog:read | list_systems, get_system, list_records, search_records, get_record |
| draft:write | save_system and save_record, including updates to existing library items |
| generate | design, subject to the configured provider and workspace limits |

Permissions apply to the whole selected workspace. No MCP scope grants deletion or release approval. Only requested permissions appear. Viewers can only read. Existing role and policy checks still apply to each request.

Clients without OAuth can use **My client needs a manual bearer token** in Integrations. Choose a label and permissions, then save the one-time value in the client’s secret store. Use the Authorization header with the Bearer scheme. Never put a credential into a URL or project file. Both methods expire after one hour. Sign in again or create a new manual credential as needed. Refresh tokens are not issued.

## Operator notes

- Install server/requirements.txt. For existing PostgreSQL schema 3, stop writers, verify an encrypted backup and run `psql -X -f app/migrations/upgrade_oauth.sql` from server against the intended database as schema owner. Fresh catalogs include schema 4. Restore drills exclude temporary OAuth requests and grants. Clients must reconnect after a restore.
- Configure FOLIO_MCP_URL as the externally visible API origin and FOLIO_WEB_ORIGIN as the browser origin. Use HTTPS outside local development. Expose discovery, /oauth and /mcp on the API host. Keep query strings, fragments, credentials and request bodies out of logs.
- Public client registration accepts exact HTTP callbacks on localhost or 127.0.0.1 with a port. Additional trusted HTTPS callback URLs require a comma-separated FOLIO_MCP_REDIRECTS allowlist. Paths use alphanumerics and common unreserved characters. Callbacks with queries or fragments and custom URI schemes are unsupported.
- The resource is the full MCP endpoint. Authorization requests and exchanges must specify that resource. Consent expires after ten minutes and binds to the reviewing browser session. Codes expire after 90 seconds. Clients can revoke at /oauth/revoke using their client ID and token. The app records approvals and explicit revocations in workspace audit history.
- Previously issued secret URLs remain usable during migration with role and policy limits and no deletion. New connections use bearer headers. Verify the replacement before revoking the old URL in Integrations. Set FOLIO_LEGACY_MCP=0 to turn off the legacy route. Retire the route and remaining legacy storage before the hosted pilot.
