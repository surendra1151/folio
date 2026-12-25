# Enterprise identity pilot

The local Enterprise plan is enabled for usefolio and Finance Product Team. No live provider is enrolled. Ordinary Google login and password accounts remain independent. The following setup is for a future managed Google Workspace tenant. DNS ownership alone does not supply managed users.

## Operator setup

1. Back up the database and use server/requirements.txt. For an existing PostgreSQL version 1 database, apply app/migrations/002_directory.sql inside a transaction with search_path set to folio, insert version 2 in schema_versions, and apply migrations/runtime.sql as the owner. The local database already has version 2. New migrations include both versions.
2. In Google Cloud register the exact additional redirect shown under Administration → Enterprise SSO and SCIM for the existing web OAuth client. Locally this is http://127.0.0.1:3847/api/catalog/auth/sso/callback. Keep the ordinary Google callback registered too.
3. Use a server-only file at server/data/sso.json or FOLIO_SSO_FILE with permissions 0600. Replace the example workspace ID and domain with your enrolled values.

```json
{
  "YOUR_WORKSPACE_ID": {
    "issuer": "https://accounts.google.com",
    "domain": "example.com"
  }
}
```

Google uses the server's existing OAuth configuration. For another provider use an operator-trusted HTTPS issuer with discovery, client_id and client_secret. This pilot requires RS256, client secret basic, PKCE, a single audience, verified email and an exact verified company domain. Google must also return the matching hd claim. The first successful sign-in binds the subject. Sessions last eight hours. Test with a new managed address. Existing accounts cannot be merged or claimed. Keep independent owners available.

## Provisioning

Owners of every company workspace can create, rotate or revoke a bearer token under Administration for the active workspace. Save it once in your provisioning service. Connect a compatible SCIM client to /api/catalog/scim/v2 on a reachable HTTPS origin. The Users subset supports creation, list with pagination, equality filtering by userName or externalId, get, updates to active and displayName, and deletion. It does not implement SCIM Groups, bulk, schema discovery or full PUT replacement. Deactivation removes workspace membership, issued workspace invitations, sessions and MCP tokens. Reactivation starts at viewer. Delete retires the login and retains catalog data. Token revocation stops that client's provisioning, not existing logins.

For Google Workspace the optional operator command reads direct group members and uses the same provisioning logic locally. It does not depend on a Google catalog connector. Configure group_id (stable group ID), delegated_admin and credentials_path (outside the repository) in the workspace entry. Authorize the service account for only https://www.googleapis.com/auth/admin.directory.group.member.readonly via the Workspace administrator. Use the same backend configuration as the server. From server run `python3 -m app.google_directory WORKSPACE_ID` first. Review counts before repeating with --apply. This is manual. Missing or suspended members in that group's managed set will be deactivated, including all if the group is empty. Use an isolated group for acceptance.

## Remaining acceptance

Test the hosted callback, directory pagination and group changes with a managed tenant. Confirm inactive users lose access, replay is rejected and unrelated accounts remain usable. Review identity reassignment, retention and downgrade behavior before production. The current gate disables directory operations when plan or verified-domain eligibility is lost. Deprovision users before removing eligibility. No production identity enforcement or live Google Workspace synchronization is enabled.
