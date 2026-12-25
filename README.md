# Folio

Folio is a design catalog. You describe a component or a page, see it, and save it into a design system. Cursor and Claude read and update that catalog through an OAuth connection scoped to one workspace. There is no component library to install, and the catalog is not copied into a skill.

See the [current architecture](./ARCHITECTURE.md) and [enterprise roadmap](./docs/production-plan.md).

## Use it

1. Sign in to **Overview** for library totals, recent edits and shortcuts. Use the sidebar or press Cmd/Ctrl + K to find a module, system, component or page.
2. Open **Sources** to review a local scan, or use **Studio** to create a system, component or page. Save selections to **Library**.
3. Open **Insights** for static JSX usage counts from imported references. **Checks** and **Migrations** describe planned workflows.
4. Configure AI providers in **Administration**. In **Integrations**, copy the MCP configuration into your client. Review the workspace and permissions in Folio.

## Company onboarding

[Create your account](http://127.0.0.1:3847/register) by selecting Personal, Create team or Join team on the registration form. Successful signup opens the selected workspace directly. Google users see the same choices. Use the left rail or mobile picker to switch. The plus button opens [onboarding](http://127.0.0.1:3847/onboarding). Owners can add sibling workspaces in Administration.

Each team workspace has its own member list. Viewers can read. Editors can generate, import and edit. Admins can delete and manage editors and viewers. Owners also manage admins. Create an invitation in the target workspace’s Administration screen and share the code privately. The recipient signs in with the matching email and enters the code within 48 hours. Workspace invitations are shared manually. Folio does not verify company domains.

The one-time upgrade copies previous organization roles to each existing workspace. Review memberships after upgrading. Reissue pending organization invitations for the intended workspace. New workspaces start with only the owner.

## Accounts and recovery

Email signup collects a full name and a unique, case-insensitive username. Sign in with email or username. Google imports the profile name and assigns a handle. Existing accounts also receive a generated handle. Change both fields under Administration → Your profile.

For email verification and password recovery, set `FOLIO_SMTP_HOST`, `FOLIO_MAIL_FROM`, and, when required, `FOLIO_SMTP_USER` and `FOLIO_SMTP_PASSWORD` in the backend environment. Use `FOLIO_SMTP_SECURITY=tls` with `FOLIO_SMTP_PORT=465` for implicit TLS or `starttls` with port 587. Verification codes expire after ten minutes. Password resets revoke all Folio sessions and MCP grants and legacy URLs for the account.

Outside local development, password signup and first login on an unverified account require working email delivery. Local development without SMTP skips ownership verification and disables password recovery. Configure a test mailbox before testing real delivery. Google-only accounts use Google for recovery.

## Server configuration

For local development, use `server/.env.local` with permissions 0600. Enter one literal KEY=value per line without quotes. The API reads this file only in local mode. Exported variables take precedence. Run `npm run auth:check` to check for missing values without sending email or printing credentials. Restart `npm run dev` after edits. Use the exact configured origin when opening the app so the Google callback can access the initiating browser cookie. Hosted environments should inject settings directly via a secrets manager.

- Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `FOLIO_WEB_ORIGIN` in the API process environment before starting. Register the exact callback `http://127.0.0.1:3847/api/catalog/auth/google/callback` for local use. Use your HTTPS origin with the same path when hosted. Google sign-in uses the Google subject ID and refuses email collisions with existing password accounts.
- Supply `FOLIO_MASTER_KEY` as 32 random bytes encoded in standard base64 through a server secret manager. Keep it stable, backed up separately and out of source control. Local `npm run dev` enables a fallback key file at `~/.config/folio/master.key` with permissions 0600. Never enable `FOLIO_LOCAL_DEV` on a hosted server. Local mode also permits shared environment provider keys.
- Before upgrading retained data, stop older writers and take a protected backup. Startup migrates personal catalogs, scopes existing MCP tokens to personal workspaces and encrypts legacy AI keys in SQLite. Rotate credentials previously stored in plaintext and secure historical files and backups. Never run an older plaintext writer against a migrated database.
- Use Python 3.11+ with SQLite 3.35+ and Node 22 matching the installed native dependencies. Redact OAuth query strings and MCP token URLs from all logs.

## Run it locally

```bash
npm install
npm run dev
```

That starts the catalog API on port 3848 and the web app on port 3847.

For a local OAuth client, use the following server configuration.

```json
{
  "mcpServers": {
    "folio": {
      "type": "http",
      "url": "http://127.0.0.1:3848/mcp"
    }
  }
}
```

See the [MCP connection guide](docs/mcp-oauth.md) for consent, manual bearer tokens, and migration. New installations use SQLite until [PostgreSQL](docs/postgresql.md) is configured.

```bash
npm run lint
npm run build
```

## Find reusable components through MCP

1. Call `list_systems` to select the design system.
2. Call `search_records` with `{"systemId":"<id>","query":"project cards","kind":"component"}`. Omit `kind` to include pages.
3. Pass a matching result's `id` to `get_record` as `recordId`. Check the contract and any saved source before generating a new component.

Search ranks up to 12 matches by keywords in names and descriptions, prioritizing exact names. The generator uses the same ranking for its catalog context. Search scans the selected system's metadata on each request and can miss synonyms.

## Local component discovery

Run from Folio after installing development dependencies. The default scan reads this checkout. Pass a directory to scan another local React project.

```bash
npm run scan
npm run scan -- ../my-react-project
npm run --silent scan -- ../my-react-project --json > /tmp/folio-inventory.json
npm run test:scan
```

The CLI uses the TypeScript compiler to read JS, JSX, TS and TSX without executing the target project or sending files to a service. It does not change your catalog. Review the report before sharing it since paths, identifiers and package names can be private.

- JSON v1 includes components with relative source IDs, export aliases and JSX locations, suggested systems with evidence and CSS property names, unresolved relative modules and scan warnings.
- Grouping uses the nearest package boundary and signals such as Storybook, shadcn, UI package names and a shared components/ui folder. A candidate requires human confirmation. Tokens are package-wide CSS property names, not validated design tokens.
- Counts reflect static JSX references. Dynamic imports, custom wrappers, external packages, complex workspace exports, inherited TypeScript settings and framework-specific patterns can be missed. File IDs change on rename. This is an inventory, not a compliance or unused-code check.
- Scope the directory explicitly. The scanner skips symlink entries, hidden directories except .storybook, common build and dependency folders, and files above 2 MB. It does not interpret .gitignore. Tests and stories are excluded from normal compilation roots. Syntax/configuration warnings and oversized files yield a partial report and exit 1. Unresolved relative modules are advisory.

### Review and import

Sign in and open **Sources**. The initial report is a labeled Folio snapshot. Choose **Open scan** to load your own JSON report (up to 16 MB) in this tab, or use **Paste JSON** with the CLI output. Inspect the detection evidence, CSS names, exports and JSX usage locations. Select **All components** to include exports outside the suggested groups. The header checkbox selects the current page. Changing groups clears selections.

Use **Import system only** to create a system without components, or select up to 500 components and choose a new or existing system. Confirm to save metadata. A new system uses default Folio token values. CSS property names are references only. Imports include file paths, export names and use counts, without implementation code, preview HTML or individual usage locations. Existing same-name components are skipped. Reports are not automatically synchronized.
