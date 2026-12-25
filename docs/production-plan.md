# Folio enterprise production plan

**One application for the full design system lifecycle.** Teams create or connect design systems, maintain a shared library, reuse approved releases through AI agents, check changes in CI and migrate consumers. Studio, the CLI, MCP and CI use the same identities, versions, permissions and rules. This is the target product. The existing catalog and generation prototype implement only part of it.

## Delivery priorities

Lead with an audit of an existing codebase. Measure whether maintainers find useful components and reduce migration review time compared with their current combination of Storybook, lint rules and codemods. Keep Studio and MCP available throughout. These product milestones run alongside the hosted engineering phases below.

| Milestone | Deliverable | Decision to advance |
| --- | --- | --- |
| 1. Discover and audit | Local scanner, reviewable inventory, import mappings and incremental synchronization | Compare with a maintainer-labeled library. Measure component precision, missed exports, usage accuracy, grouping errors, runtime and memory. Require stable repeat scans and zero duplicate approved entries. |
| 2. Migrate and enforce | Version mappings, dry runs, proposed fixes, CI findings and regression checks | Demonstrate a reversible V1 to V2 change and no new violations in two consumers. Measure false alarms before blocking merges. |
| 3. Create and reuse | Fill gaps in Studio and expose verified implementations through MCP | Show that two clients use the same approved artifact and that failed drafts stay unpublished. |
| 4. Govern across teams | Shared policies, reporting, deployment evidence and enterprise administration | Pass the hosted security, recovery and load gates. |

## Workspace delivery plan

The first two phases ship together. One identity can belong to multiple organizations. An organization groups workspaces for administration and future billing. A workspace owns its catalog and access list. A personal workspace stays private. Signup collects the destination alongside authentication. Account creation and the selected workspace grant commit together. Returning users can switch or add workspaces later. The same onboarding choices apply to Google and password users.

| Phase | Scope | Acceptance |
| --- | --- | --- |
| 1. Workspace experience (closed locally) | Unified signup, create or join, personal access, company identity, workspace rail, mobile picker and onboarding shortcuts | A user can create a named workspace, invite colleagues, start discovery and switch without mixing drafts or results. |
| 2. Tenant isolation (closed locally) | Explicit workspace roles, invitations, scoped registry, REST and MCP enforcement | A viewer in one workspace can edit another only with a separate grant. Removal invalidates that workspace’s tokens and pending invitations from the removed member. Sibling data stays inaccessible even with a known ID. |
| 3. Feature management (closed locally) | Personal, Team and Enterprise entitlements and quotas | Enforce grants in services, MCP and jobs as well as the UI. Validate pricing with pilots. |
| 4. Company administration (closed locally) | Verified domains, brand assets, shared provider budgets, audit logs and identity policies | Verify ownership, recovery and least privilege before enrolling customers. |
| 5. Governance (closed locally) | Explicitly published shared releases, approval workflows and design policies | Sharing a release never grants access to the source workspace. |
| 6. Automation (closed locally) | Repository sync, migration batches and PR validation | Start with advisory checks and measure adoption, savings and regressions. |
| 7. Enterprise release (in progress) | SSO, SCIM, managed keys, PostgreSQL, monitoring, billing and restore tests | Meet all hosted release gates below. Pull security prerequisites forward before any external pilot. |

### Workspace acceptance record

**Phase 1 — closed for local acceptance.** The project owner confirmed successful live Google sign-in with the configured test user, workspace selection and arrival on the dashboard. In the local production build, a disposable owner registered Orchid / Design, created a viewer invitation and imported four sample components. At 390 × 844 the mobile picker switched to an empty personal overview and back to the company with all four components. A separate account joined using the invitation. The viewer could read the system, with Studio editing, imports and deletion unavailable. No browser console warnings or errors were observed. These browser checks used an isolated database with verification disabled for the fixtures. The separate proxy test exercised verification and recovery with captured mail.

**Phase 2 — closed for local acceptance.** The 52-test backend suite covers owner, admin, editor and viewer permissions, workspace-specific role changes, removed members, outstanding invitations, sibling catalog and search isolation, source imports and MCP token scope and revocation. All four scanner tests, lint, the production build and the local proxy integration test passed. These checks cover local SQLite and simulated ingress. Hosted rollout gates remain separate.

### Phase 3 — closed for local acceptance

Folio enforces provisional limits in [plans.py](../server/app/plans.py). Validate these defaults with pilot users before publishing prices or selling plans.

| Plan | Design systems | Components per import | Seats | Monthly external AI requests |
| --- | ---: | ---: | ---: | ---: |
| Personal | 10 | 25 | 1 | 100 |
| Team | 100 | 500 | 25 | 2,000 |
| Enterprise | Unlimited | 500 | 250 | 20,000 |

Private workspaces always use Personal. Organizations default to Team. An operator-managed entry in `organization_plans` grants Enterprise to all workspaces in that organization. Usage is counted separately for each workspace. No client can select its own entitlement through signup or an invitation. Existing roles still determine who may change content.

Administration displays usage. Studio and Sources check limits before submission. The registry checks capacity in the same transaction as creation, including REST, MCP and import writes. Existing systems remain readable and editable according to role at or above capacity. Deleting a system frees a slot. The import limit counts submitted components per request, including duplicates, with a parser ceiling of 500. It is independent of scanner size.

**Workspace features.** Each plan currently permits source imports, MCP and external AI. Owners can pause individual features under Administration. These switches restrict existing role permissions. Pausing MCP blocks new tokens and pauses access through existing tokens. Re-enabling restores tokens that have not been revoked. Personal AI credentials remain account-specific.

**Seats.** Each active member including the owner consumes one seat. An unexpired invitation reserves a seat for 48 hours. A replacement for the same address reuses the reservation. Acceptance replaces it with membership atomically. Expiration, cancellation and removal free seats. Only owners can manage admin invitations. Existing members retain access after a plan reduction, and new seats require available capacity.

**AI usage.** Owners may set an integer monthly budget up to the plan allowance, use zero to pause provider requests, or leave the field blank to inherit the plan allowance. A single counter per workspace and UTC calendar month covers Studio, revisions and MCP generation using any member’s provider. A reservation commits before the external generation attempt. Failures consume one request, retries within a generation share it, and built-in generation and model listing consume none. This measures attempts from activation onward and does not estimate tokens or provider charges. Saving settings never resets usage. No prompts, keys or member identities are stored in the counter.

**Acceptance.** Tests cover workspace isolation, simultaneous final-slot writes, role restrictions, pending invitations, monthly rollover, provider failure and MCP suspension. The browser exercise used an isolated two-seat Team fixture with outbound email and providers disabled.

**Plan administration.** A user who owns every workspace in an organization can preview Team ↔ Enterprise changes under Administration. The preview covers seats, reservations, systems, effective AI budgets and blocked activity per workspace. Owners submit or cancel one pending request at a time. Personal libraries remain independent. To move into a company, create or join a workspace.

**Operator procedure.** Run these commands from the server directory on the trusted API host with the same SQLite database as the application. Review the organization, requester and workspace impact before choosing one decision. The CLI uses the operating system account as the operator identity. No customer-facing route grants Enterprise.

```sh
python3 -m app.plan_admin list
python3 -m app.plan_admin review REQUEST_ID
# Choose one action after review.
python3 -m app.plan_admin approve REQUEST_ID
python3 -m app.plan_admin reject REQUEST_ID
```

Approval checks ownership and the reviewed limits, workspace set, budgets and warning states again. Reject a stale request and obtain a new preview. The organization change and audit entries commit together. Refresh status in Administration after a decision. Downgrades retain data, members, usage and custom budgets. Limits apply immediately. If reserved plus occupied seats exceed capacity, free seats before accepting outstanding invitations. Invitations still expire after 48 hours. Excess custom budgets remain capped until changed or upgraded.

**Workspace history.** Owners and admins can page through recorded plan decisions, workspace creation, invitation activity, member role changes, removals, policy changes and explicit MCP token creation, replacement and revocation. The log starts at migration. SQLite triggers block normal updates and deletes. Hosted rollout still requires independently protected retention, export, operator access controls and broader security event coverage.

**Final local results.** 67 backend tests, four scanner tests, proxy integration, production build, type checks and lint passed. A browser run with a disposable company and the operator CLI verified Team → Enterprise → Team, quota updates and both audit decisions. Tests also cover stale and concurrent requests, cancellation, rejection, isolation, rollback on audit failure, split ownership and downgrades above capacity.

**Commercial and hosted follow-up.** Validate pricing and packaging with pilot customers before enabling purchases. Add billing, managed operator access and equivalent enforcement for future background jobs as those services ship. Local acceptance covers the current application only.

### Phase 4 — company administration closed locally

Owners of every workspace in a company manage its settings in Administration. Personal accounts retain personal settings. The dashboard counts distinct people and shows seats, pending invitations, systems and monthly external requests by workspace. Branding includes company name, icon color and a PNG logo up to 512 × 512 pixels and 64 KB.

- Publish the generated TXT value at `_folio-verification.<domain>` and check DNS within 48 hours. Replacing a challenge invalidates the previous value. A verified domain belongs to one company and grants no automatic membership. DNS lookup requires dnspython from the server requirements.
- Admission can require an exact verified domain with a verified email, a linked Google identity, or both. Pending invitations are checked again on acceptance. Existing members keep access. These policies do not enforce SSO on every sign-in.
- One encrypted company provider takes precedence over individual settings for Studio and MCP generation. Removing it restores individual defaults. Protect and back up the server wrapping key. A monthly UTC cap applies across workspaces even for individual keys. Zero pauses external generation. Blank retains only workspace caps. Count one attempt including retries, with no currency or token accounting.
- Workspace owners and admins export their own audit records as JSON. Company owners export all company workspace records. Company changes appear once per workspace. Downloads fetch 500 events per page and record the initial request.

Local acceptance included live usefolio.dev TXT verification and shared Gemini generation. Isolated tests covered admission restrictions, permissions, branding, audit scope, concurrent budgets and restoring the original master key after a failed startup.

Before pilot rollout, test live TXT verification, provider access and key recovery in staging. Review domain revalidation, ownership transfer, identity recovery and audit retention with pilot customers.

### Phase 5 — governance closed locally

Company workspace owners and admins can run GET `/systems/{system_id}/reference-check` against the current catalog. Each page region must link by ID and exact name to a component in that system. The report identifies missing region lists, unlinked regions, missing targets and stale names. Repeated references are valid. Zero checked references gives no evidence of reuse. This advisory check neither publishes data nor verifies runtime rendering.

The Checks dashboard now supports the company release workflow. Editors, admins and owners can submit a numbered snapshot of a system and its records. Snapshots use local item IDs and exclude repository metadata. Each submission freezes its findings and content. Fixed policies block unresolved page regions, duplicate names per item type, unsupported color formats and contrast below 4.5 to 1 on the three listed token pairs.

A separate owner or admin approves or rejects a pending version. Rejection requires a reason. An owner or admin explicitly selects other workspaces in the same company for publication. Members can inspect and download the published snapshot through Library → Company releases. Revocation removes future access for all recipients. Previously downloaded copies remain. Decisions are recorded in the source workspace audit log.

Local acceptance completed with two accounts in usefolio. Finance Product Team confirmed only v1 remained visible after v2 was published and revoked and v3 rejected. Audit records and grants matched the decisions. An isolated database copy verified snapshot immutability. Before scaling, benchmark snapshots and paginate history. Shared releases remain read-only. Studio and MCP integration, policy customization and version comparisons remain follow-ups.

### Phase 6 — automation closed locally

The first increment covers local scans, a GitHub Actions workflow, advisory named-import comparisons, reviewable migration patches and workspace report history. See [Repository automation](repository-automation.md). The mapping policy lives in version control. Reports imported by members are advisory and do not authorize publication.

Local acceptance passed for the connected company demo, advisory checks, migration comparison, selected imports and static previews. The tester verified example selection, editing and reset. The rich scan used the local checkout. Roll out the updated scanner and opt-in capture separately.

Hosted rollout and follow-up work

1. Extend the private demo pilot to production mappings and larger repositories. Review false positives, confirm artifact access and measure scan duration. The first GitHub pilot on a React finance dashboard caught both intentional named imports. The generated patch preserved aliases, built successfully and reduced the next report to zero findings. Both downloaded reports passed an isolated Folio API import. The workflow compares the PR merge checkout with the target branch SHA.
2. [GitHub App](github-app.md) setup, authorization, workspace bindings, report sync and signed workflow notifications are implemented locally. Real demo artifacts passed isolated ingestion and replay checks with simulated provider calls. Live demo installation, authorization, sync and migration comparison passed. Verify hosted webhook delivery and uninstall behavior. Add durable retries, GitLab and monorepo ownership boundaries.
3. Extend mappings to component props, tokens and release contracts. Require type, behavior and visual checks before creating opt-in migration PRs. Track accepted migrations, rollback and regressions.
4. Recheck role boundaries and import progress on staging.

### Phase 7 — enterprise release in progress

Use GET /health for process liveness and GET /ready for read readiness on the internal API (local port 3848). A 503 means the catalog could not be opened or queried. Check the database mount and schema before routing traffic. Readiness does not test writes or external providers.

Run `cd server && python3 -m app.operations` against the small local SQLite catalog. This rehearses a backup and restore into separate memory databases, checks integrity and foreign keys, and compares schema and rows. The local demo passed with 30 tables. No persistent backup is created. The drill requires memory proportional to the catalog size.

The [PostgreSQL migration](postgresql.md) passed a local PostgreSQL 16 copy and restore rehearsal. All 29 application tables were checked, with temporary authentication state intentionally excluded. The restricted runtime role reproduced 9 allowed and 39 denied user/workspace pairs. Local development now runs on PostgreSQL with the same permission results after cutover. Complete hosted cutover, row-level policies and recovery from retained encrypted backups including key restoration. Hosted monitoring and alerts, managed keys, SSO, SCIM, billing and release gates remain open.

### Access and rollout

Only owners add workspaces and manage admins. Admins manage editors and viewers. Editors can create, import and edit. Owners and admins can delete. Viewers read. The server checks the selected workspace on each request and resolves the MCP token’s workspace independently. An account’s AI credentials stay personal. An organization name alone grants no access.

During the one-time SQLite upgrade, copy existing organization roles into each existing workspace. Review these grants with owners before rollout. Invalidate old invitations because they have no workspace target. Preserve catalog IDs and token bindings. Future workspaces start with the owner alone. Stop legacy writers before upgrading and restore a protected pre-upgrade snapshot if rollback is needed.

### Discovery implementation status

The [local scanner](../scripts/discovery/scan.mjs) outputs a versioned metadata inventory. See the [CLI instructions](../README.md#local-component-discovery). It identifies exported React components, links static JSX uses and suggests system boundaries from package-level signals. Confidence labels summarize evidence only. Opening a JSON report in Sources is local and read-only. Users can explicitly import a candidate system or selected component references. Imports are atomic and skip names already present in the destination. The default scan is metadata only. [Optional source capture](github-app.md) includes shared UI declarations, static previews, literal usage examples and selected CSS values.

Next, review the inventory alongside a manually labeled pilot library. Add a source ID and revision to the import envelope, handle unresolved exports, collect prop and variant metadata, then extend the Sources review screen to support idempotent draft synchronization across revisions. Track moved files and aliases explicitly. Require approval for uncertain matches. A usage count of zero cannot justify deletion.

## One workspace, three ways to start

| Starting point | First action | Result in the library |
| --- | --- | --- |
| New product | In Studio, choose a framework, define or generate semantic tokens and themes, author component variants and states, then compose a page template. | Tested drafts become versioned releases after maintainer approval. |
| Existing products | Connect authorized repositories, packages, token files and Storybook. Scan for systems, components, dependencies and consumers. | Maintainers review proposed groupings and link approved entries to their original source. |
| Mixed portfolio | Connect legacy libraries, select or create a target system and map equivalent components. | Missing replacements open Studio drafts with the legacy requirements attached. Approved replacements unlock migration batches. |

### Workspace shell status

All nine modules have routes under a shared responsive layout. Overview and Insights read workspace-scoped catalog metadata. Studio, Library and Sources retain their creation and review tools. Integrations manages MCP and Administration manages AI providers. Checks and Migrations are planning pages. Unified onboarding, workspace switching, workspace roles, scoped invitation codes and scoped MCP access are available locally. Google login requires OAuth configuration. Hosted identity and key management gates remain open.

### Shared product experience

- **Library** groups systems, themes, components, pages and templates. A component detail page shows its source, props, variants, preview, versions, consumers, checks and migration history.
- **Studio** supports manual editing and optional AI generation. Search before creating. Offer reuse, composition or a new draft. Preview and test the exact implementation being released. A page references component releases and records layout and behavior.
- **Sources** shows connected repositories, scan coverage, pending imports, conflicts and last successful synchronization. Configure paths and ownership per source.
- **Checks** shows PR findings and scheduled audits by system, release and repository. Each finding links to the relevant library entry and remediation.
- **Migrations** shows mappings, blocked consumers, proposed patches and verified progress. New releases trigger impact analysis. Teams can continue using a supported older release during rollout.
- **Administration** controls membership, publishing, integrations, AI providers, audit history and policy exceptions across all modules.

### Automatic discovery and synchronization

1. Scan authorized paths locally on connection, on relevant default-branch changes and periodically for reconciliation. Use static analysis first. Index metadata and source references by default. Keep private source in the repository unless explicitly approved for transfer.
2. Detect candidate systems from package boundaries, shared token and theme definitions, Storybook configuration and repeated component imports. Show evidence, confidence and unresolved exports. Support multiple systems per monorepo and a single system spanning repositories.
3. Match components by stable source identity, package and export path. Keep release versions and source revisions separately. Upsert candidates on repeat scans. Suggest links for aliases, renames and duplicates. Never merge by display name alone.
4. Let maintainers approve, split, merge or dismiss candidates. Automatically sync known entries into draft revisions. Flag conflicts and missing sources for review. A scan cannot overwrite published releases, erase manual annotations or grant approval.
5. For linked entries the repository owns implementation changes. Studio proposes a patch and waits for the merged revision. For Folio-authored entries Studio owns the draft and publishes through the team's configured package workflow. Both paths require a verified artifact before MCP recommends an installable release.

### Shared registry and enforcement

An organization contains workspaces and versioned systems. Each entry has a stable ID, owner, origin and revision history. Each immutable release pins its system and token versions, dependency references, source digest, usage contract, approval and test evidence. Track consumer sightings by repository, commit and resolved release. Link mappings to explicit source and target versions.

The same policy evaluator drives Studio preflight, release approval, MCP advice, PR checks and scheduled scans. Distribute a pinned policy and registry snapshot to local runners. Record its revision with results. A stale, incomplete or unavailable snapshot cannot establish compliance. Keep human review for uncertain matches. External agents receive recommendations through MCP. CI verifies the code they actually submit.

## First integrated pilot

Use one React and TypeScript library, two consumer repositories and a Button migration from V1 to V2. Local scans and checks can run without a hosted account or AI key. The enterprise pilot connects them to Studio and the shared registry after the hosted security gates pass.

1. Detect the legacy system and Button in fixtures. Review the import and rescan without duplicates.
2. Create the target system in Studio with two themes. Define Button states and a sample page. Reject an invalid draft, then approve a tested V2 release.
3. Retrieve V2 through MCP. Confirm Studio, MCP and CI resolve the same release ID, tokens and implementation digest.
4. Flag a new V1 use in a PR. Migrate one consumer with a reviewed patch and verify the other still appears as pending.
5. Rescan after merge and show the change on the component detail page. Verify the same policy result locally and in CI. Confirm a second workspace cannot read or modify this system.

## How a team migrates a design system

**Inventory.** Read package exports, TypeScript symbols, re-exports, JSX references and resolved dependency versions. Record package, export, version, repository and source locations. Distinguish approved, deprecated, missing mapping, unused and unresolved usage. Track wrappers and dynamic imports that need review. An unused export still needs library checks.

**Policy.** Maintainers version the supported packages, components, props, variants, tokens, deprecations, replacement rules and exceptions alongside the library. Pin the approved policy revision for each run. Compare base and head under the same trusted policy. Review policy updates separately and show their impact before adopting them.

**Example.** A team approves moving Button from @acme/ui-v1 to @acme/ui-v2 and changing variant="primary" to intent="brand". Resolve the actual imported symbol, including aliases. Transform only approved literal cases with compatible target versions. Leave spread props, computed variants and ambiguous wrappers for manual review. Preserve unrelated local Button components.

| When CI runs | What it checks | Decision |
| --- | --- | --- |
| Library pull request | Inventory every public export. Check changed components and dependents for API compatibility, approved tokens, documented states, accessibility, interactions and visual changes. | Report affected consumers and require a migration note or approved mapping for breaking changes. |
| Application pull request | Compare usage against the baseline. Check new legacy imports, unsupported props, incompatible versions and regressions in affected flows. | Annotate the exact file, rule, current usage, suggested fix and evidence. Keep unchanged debt visible without failing unrelated work. |
| Shared token, dependency, policy or export graph change | Expand to all affected components and consumers. Run a full scan when impact is uncertain. | Report missing coverage separately from passing checks. |
| Scheduled and release runs | Scan the full library and all registered consumer repositories. Run the complete configured component test matrix. | Reconcile outstanding uses, stale scans, missing tests and expired exceptions by component and repository. |

**Enforcement.** Begin with reports. Enable required checks per rule after maintainer sign-off. Block confirmed new violations and incomplete required checks. Keep inferred duplicates and uncertain mappings advisory. Require a reason, owner, scope and expiry for exceptions. Report newly introduced uses even when a different old use was removed. Never silently update visual baselines.

**Migration batches.** Group findings by component, dependency order, risk and owning team. Start with a dry run, then produce a small reversible patch per batch. Require a clean second run with no further edits. Run type checks, builds, interaction tests, accessibility and before/after screenshots against trusted fixtures. Have maintainers approve intended visual changes. Prepare PR drafts only when authorized. Keep write credentials out of checks running proposed code.

**Progress.** Track total exports, exports with required checks, migrated usage sites, remaining legacy sites, unresolved references, regressions and exceptions. Distinguish removed usage from verified replacements. Count a migration as merged only after rescanning the default branch. Include scan commit and policy revision in each report.

### Migration and CI acceptance tests

- An aliased legacy Button is detected in both consumers. A local namesake is ignored. A dynamic wrapper is marked unresolved.
- A new legacy use fails an enabled rule. An unrelated edit passes despite existing debt. Removing one old use cannot hide a new violation elsewhere.
- A shared token change exercises dependent components. A missing story or failed test runner cannot yield a full-coverage pass.
- A safe replacement passes the behavior suite and produces no second diff. An incompatible version or unknown prop is left untouched with an explanation.
- After merging one batch, the report shows the verified replacement and the remaining work in the other repository. Compare review time and false alarms with the team's current workflow.

## Hosted platform roadmap

This is a delivery plan. The controls below still need implementation. Treat the current SQLite application as a local prototype. Do not onboard external customers or collect their production keys until the private pilot checks pass.

## Hosted application priorities

| Priority | Evidence in this checkout | First outcome |
| --- | --- | --- |
| P0 | AI keys use envelope encryption with an external wrapping key. MCP tokens remain recoverable. | Restrict key use by owner and provider, encrypt AI credentials, retire recoverable MCP tokens |
| P0 | Sessions use Secure when the configured origin is HTTPS. Google sign-in needs live verification. Password hashes use PBKDF2. | Secure production sessions, verified email, recovery, Google sign-in and stronger password hashing |
| P0 | Workspace membership controls REST and MCP access. Finer agent permissions are pending. | Workspace isolation, permissions and scoped agent access |
| P1 | server/app/discovery.py scans metadata and returns up to 12 keyword matches. Preview HTML is separate from TSX. | Indexed discovery and tested reuse of a specific release |

## Product direction and competitive baseline

Start with teams that already maintain a React package and Storybook across multiple repositories. Import their existing package exports, versions, types and stories with permission. Preserve source links and ownership. Allow maintainers to approve mappings without rebuilding the library in Studio.

**Pilot hypothesis** — Given a brief, Folio can select the approved component compatible with each consumer, show what the agent actually used, and catch unapproved substitutions before merge. Test whether this saves review time over the team's current setup. MCP access alone cannot enforce what external agents write.

| Existing option | What the pilot must account for |
| --- | --- |
| [Storybook MCP](https://storybook.js.org/docs/ai/reference/mcp-server/) and [shadcn MCP](https://ui.shadcn.com/docs/mcp) | Agents can already consult stories, run tests and discover registry components. Use the team's current tools as the baseline. |
| [Figma Code Connect](https://www.figma.com/mcp/) and [Builder](https://www.builder.io/enterprise/) | Teams can already connect designs and generation to real code. Preserve their existing mappings. |
| [Modeinspect](https://modeinspect.com/design-systems) | Agents can use real components in a pull request workflow. Compare how teams detect incompatible versions and handle exceptions. |
| [Supernova](https://www.supernova.io/design-system-management), [Knapsack](https://docs.knapsack.cloud/intelligent-tools/mcp-server) and [zeroheight](https://zeroheight.com/features/mcp/) | Design system context and governance are established offerings. [Supernova also measures repository adoption](https://learn.supernova.io/latest/design-systems/features/design-system-adoption/overview-wqxlHIYf). Compare results on individual changes. |

These are documented capabilities, not hands-on comparisons. Validate the hypothesis with maintainers before funding broad framework support.

[Codemod](https://docs.codemod.com/introduction) supports multi-repository migrations. [Fidel](https://usefidel.com/) and [Supernova](https://www.supernova.io/mcp/skills/ds-pr-review) address PR checks. Benchmark the combined workflow from identifying a legacy consumer to verifying its replacement after merge.

## 0. Establish shared application services

**Implemented foundation.** [Registry commands and transactions](../ARCHITECTURE.md) now coordinate Studio and MCP saves, source imports share the persistence boundary, and both generation adapters call the same application service. Regression tests cover atomic saves, owner isolation, revision conflicts, concurrent retries and catalog reads during generation. Remaining work includes organization-scoped policy, standalone system and deletion services, PostgreSQL persistence, durable jobs and immutable releases.

Keep Next.js and FastAPI. Evolve the backend into a modular monolith. Start containment in step 1 immediately alongside this work. Move one workflow at a time and preserve existing clients through adapters.

- **Interfaces.** Studio calls REST. REST and MCP translate inputs into the same typed commands with caller identity and scope from verified credentials. Generate frontend types from API schemas. Split Studio state, preview and save handling as each command moves.
- **Modules.** Source connectors propose registry revisions. Migration planning owns mappings and batches. The policy evaluator checks releases and consumer changes. Identity and workspaces own permissions. Credentials own secret access. Registry owns releases and dependencies. Discovery ranks authorized candidates. Generation owns jobs and provider adapters. Validation produces evidence. Publishing checks that evidence. Keep SQL behind repositories and keep policy in shared services.
- **First migration.** Keep page and child saves atomic as new adapters are added. Extend revision guards to standalone system edits and protect released dependency references from deletion.
- **Execution.** Keep interactive reads independent of blocking provider calls. Move long work into durable jobs before shared use. Run generation workers separately from isolated preview workers. Establish CI for existing tests, adapter parity, migrations, types and builds. Defer physical repository moves and service splits until operational evidence warrants them.

**Exit** — Both interfaces enforce the same save rules, failed writes leave no partial records, and a slow fake provider does not stall unrelated catalog reads.

## 1. Protect credentials before expanding access

Ship these changes in order. Use synthetic secrets in all tests.

1. **Containment.** Make provider changes require a matching credential. Reject blank replacements across providers before writing or making an outbound call. Disable implicit environment-key fallback in production. Allow only configured provider endpoints. Keep settings reads metadata-only. Exclude credentials, headers, cookies, OAuth codes, prompts and request bodies from logs, analytics, traces and error responses. Disable caching for authenticated responses. Start redacting legacy MCP paths at the first proxy immediately.
2. **Storage.** Introduce provider_credentials with owner ID, provider, credential ID, encrypted payload, wrapped data key, key version, format version, timestamps and optional display suffix. Enforce one active credential per owner and provider. Use a maintained envelope encryption SDK backed by a managed KMS. Use authenticated encryption such as AES-256-GCM with fresh randomness managed by the SDK. Bind owner, provider, credential ID and format version as authenticated context. Keep wrapping keys outside the database. Separate development, staging and production keys and workload identities. Keep service secrets such as the Google client secret in a managed secret store.
3. **Use.** Authorize the caller and provider before decrypting inside the provider adapter for generation and model listing. Jobs receive credential IDs only. Never expose plaintext to the browser after submission, MCP, model prompts or preview workers. Recheck access at job start. Fail closed on missing keys, invalid ciphertext or KMS outages. Return an actionable error without switching providers. Audit changes and usage without key material.
4. **Migration.** Inventory live data, logs and backups without printing secrets. For disposable development data prefer revocation and re-entry. For retained data pause legacy writers, take a restricted encrypted snapshot, deploy encrypted writes, then run a resumable migration in batches. Verify decryption in memory and reconcile counts before removing plaintext columns and legacy readers. Rebuild SQLite files where retained and retire old copies, journals and backups under a defined retention policy. Rotate provider keys that may have been exposed. Rewrapping a data key does not revoke a provider credential.
5. **Recovery.** Rehearse KMS rotation, restore and revocation. Keep prior wrapping key versions available for authorized restores until backups expire. If migration fails, pause credential use and resume from verified checkpoints. Never downgrade to plaintext writes.

**Acceptance** — Save, restart, list models, generate, replace and delete with a fake provider. Assert no test secret appears in database exports, settings responses, MCP payloads or captured logs. Verify provider mismatch, owner mismatch, unavailable KMS and modified ciphertext all stop before outbound requests. Re-run migration twice and restore a backup.

See [OWASP cryptographic storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html).

## 2. Establish the production database and identity boundary

- Adopt versioned migrations and managed PostgreSQL before adding shared users. Preserve user, system and record IDs. Create a personal workspace per existing user, backfill ownership and enforce foreign keys and workspace-scoped uniqueness. Migrate only encrypted credentials. Invalidate existing sessions at cutover.
- Rehearse on a sanitized copy. Freeze writes, reconcile counts, owner mappings and sampled record checksums, then switch traffic. Before accepting writes, revert routing if reconciliation fails. After writes resume, use a forward fix or reconcile new writes before restoring. Avoid two writable databases.
- Route browser requests through one HTTPS origin. Expose explicit auth routes and keep the internal API private. The existing Next.js catalog proxy follows redirects and only forwards selected headers. Route Google start and callback directly through the ingress to FastAPI, preserving redirects and cookies. Keep FastAPI as the sole issuer of Folio sessions.

### Sign in with Google

1. Register separate Google clients and exact callback URLs per environment. Use a maintained OpenID Connect library with authorization code flow, PKCE S256, short-lived single-use state and nonce bound to the browser. Request only openid, email and profile if needed. Allow only local return paths.
2. Validate signature, issuer, audience, expiration, nonce and verified email server-side. Store a unique identity by normalized issuer and subject linked to an internal user ID. Discard Google tokens after login. Google-only users need no password.
3. If an email matches an existing account, require proof of control of that account before linking. Require recent authentication to link or unlink and preserve a working login method. Workspace access requires an invitation or explicit policy. A matching email domain alone never grants access.
4. Test new and returning users, concurrent signup, cancellation, expired callbacks, duplicate email, linking, unlinking and logout. Verify the real redirect flow in staging before enabling the button.

See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

### Email, recovery and sessions

Implemented locally: editable full names and unique usernames, username or email login, Google profile names, SMTP verification and recovery codes, account throttling, legacy PBKDF2 upgrades and session plus MCP revocation on password reset. Delivery tests use a mock. Verify real mail delivery and provider callbacks in staging. Local mode skips verification without SMTP.

Remaining hosted release gates follow.

- Preserve existing PBKDF2 verification. Rehash on successful login with Argon2id using a maintained library and tuned parameters. Hash passwords one way. Add network-level throttling, asynchronous delivery and recovery monitoring. Require MFA for privileged users before the pilot.
- Retain opaque sessions with hashed server-side tokens. Use host-only Secure, HttpOnly, SameSite=Lax cookies on HTTPS. Rotate on login and privilege changes. Start with a 12-hour idle and 7-day absolute expiry. Require recent authentication for sensitive changes. Support session listings and revoke-all. Invalidate sessions after reset.
- Validate origins and CSRF tokens on cookie-authenticated mutations at the API boundary. Forward required headers through the proxy. Exercise reset expiry, revoked sessions, CSRF rejection and rate limits in browser tests.

See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## 3. Secure shared workspaces and MCP

- Define owner, admin, editor and viewer roles. Owners manage ownership, admins manage members and releases, editors propose drafts and viewers read published content. Separate AI spending permission from catalog writes. Authorize every API request, MCP tool, background job, cache lookup and object download. Record actor, workspace, action, resource, time and outcome.
- Use one policy layer for HTTP and MCP. Enforce workspace filters in queries and add PostgreSQL row-level policies as defense in depth. Test two organizations with overlapping names, removed members, invitations and read-only users across all tools.
- Implement MCP OAuth with an established authorization server, protected resource metadata, audience checks and short-lived access tokens. Separate Google login from agent consent. Scope access to a workspace and optionally a system. Default to catalog read. Require explicit draft-write and generation grants. Keep destructive operations disabled for pilot agents.
- Where clients require a manual token, offer expiring, scoped, high-entropy bearer tokens shown once and stored as hashes. Display labels, last use and revocation controls on later visits. Keep credentials in client secret storage. Replace token URLs in account setup, API responses, README and examples. Validate new connections, revoke legacy tokens, remove the URL endpoint and purge token_value before pilot. Existing clients must reconnect.
- Verify discovery and retrieval with a real MCP client, then test revoked grants, expired tokens, incorrect audience and denied writes. Follow the [MCP authorization specification](https://modelcontextprotocol.io/specification/latest/basic/authorization).

## 4. Prove reuse and safe rendering

1. Publish immutable releases with stable IDs, versions, typed props, tokens, dependencies, source digest, import path, examples and validation evidence. Keep editable drafts separate. Start with one framework and one private package distribution path.
2. Index names and descriptions with PostgreSQL full-text search and targeted trigram indexes. Filter by workspace and system before ranking. Evaluate retrieval on labeled briefs before adding embeddings. Return release and import details so agents can reuse code directly.
3. Run compilation, rendering and interaction tests in disposable isolated workers with no ambient credentials, no default network access, approved dependencies and CPU, memory and time limits. Serve previews from a separate origin. Keep untrusted scripts out of the app origin. Block publishing on failed checks.
4. Test one dashboard in two repositories. Verify both import the same ProjectCard release, preview the same source digest and create no duplicate. Publish a compatible update, upgrade one consumer and roll it back independently.

## 5. Make generation reliable across models

Define the specification, test fixtures and evaluation baseline in phase 0. Ship orchestration incrementally once the registry can resolve releases. A weaker model can fail more often. Every published artifact must pass the same required checks for its kind.

### Workflow and model selection

1. Convert the brief into a versioned, typed specification of requirements, layout, behaviors, token references, component IDs, version constraints and acceptance tests. Flag ambiguous or unsupported requirements for review. Validate all model outputs against the schema.
2. Resolve permitted releases against consumer dependencies. Prefer exact reuse, then composition, then a proposed extension or new draft. Pin resolved versions and hashes. Compile known layouts deterministically. Compare OpenUI with a small native renderer on equivalent fixtures before adopting either.
3. Keep a versioned capability registry per provider and model revision covering structured output, tools, context limits, vision, quality, latency and cost. Route by task benchmarks and workspace policy. Give smaller models short steps with constrained choices. If no authorized model qualifies, return the unmet requirement. Never silently change providers.
4. Persist job state, stage inputs by reference, attempts, cancellation and deadlines. Use typed provider adapters and versioned prompts and skills. Keep routing, permissions, release resolution, budgets and publish decisions in application code.
5. Run schema, dependency, token, type, build, browser interaction, accessibility, viewport and visual checks against the pinned artifact in isolation. Set required checks by artifact kind before generation. Require maintainer review for new designs and visual exceptions. Treat model critique as advisory.
6. Supply sanitized diagnostics and failing requirement IDs to a repair step. Limit it to the draft, with at most three attempts plus cost and time limits. Protect tests and policy from edits. Run the full required suite after repairs. Stop on repeated failures or budget exhaustion and retain the failed draft for review. Any source or dependency change invalidates old evidence.
7. Record model, prompt, skill, schema, release, policy and test versions, artifact digest, timings, cost and failure categories against a trace ID. Enable replay with sanitized fixtures. Restrict artifact access and set retention limits. Record external agent versions only when known.

### Evaluation and rollout

Start with a small fixed smoke suite in CI, then grow to 130 labeled briefs across basic components (25), interactive components (25), pages (20), tokens (10), reuse (20), repair (15) and guardrails (15). Include missing matches, deprecated versions, incompatible dependencies, malformed output and budget exhaustion. Keep a held-out set. Use mock providers on pull requests and approved live models in scheduled runs with synthetic data.

Repeat the same briefs across model tiers and compare first-pass and repaired success, approved imports, unnecessary duplicates, false blocks, latency and cost per accepted result. Count failed and abandoned jobs. Freeze baseline thresholds before rollout. Block promotion on any invalid publication or authorization regression. Canary changes to models, prompts, skills and schemas and retain the previous qualified configuration.

### Later experiment for AI-assisted reuse

Run 20 labeled tasks across two repositories with two agent clients, with existing tooling and with Folio on clean branches. Counterbalance run order. Include 12 exact reuse cases, four incompatible or deprecated releases and four genuine gaps. Compare like-for-like client and model settings.

- A repository CI check resolves actual imports and lockfile versions against the approved dependency graph. Attach expected and observed releases, evidence and actionable corrections to the commit. Flag unresolved wrappers for review. Verify usage with a rendered behavior test. Count a release as shipped only with deployment evidence.
- Start in report-only mode. Require explicit maintainer approval for exceptions with a reason and expiration. Enable blocking only for verified policy violations after measuring false positives.
- Proposed pilot bar per client across both repositories is at least 22 of 24 exact reuse opportunities, all eight incompatible cases flagged, zero unauthorized publishes and lower median review time than baseline. Record setup effort and false alarms. If the baseline already matches Folio, revisit the product hypothesis with users before expanding scope.

## 6. Scale and release gates

Treat these numbers as proposed engineering targets until real usage is measured.

| Gate | Evidence required |
| --- | --- |
| Internal staging | CI runs migrations, backend, types, lint, build and browser tests. Separate environments, secret redaction and credential migration rehearsed. Google login works over HTTPS. |
| Invited pilot | Steps 0–5 pass in staging using fixtures. Verify tenant isolation, MFA, consent, revocation, quotas and the two-repository demo. Document what code goes to each AI provider and obtain workspace approval. |
| Wider release | Review the pilot results against the agreed bar. Benchmark 100,000 records in one workspace plus a separate tenant, 50 concurrent readers for 30 minutes. Target p95 search under 500 ms and under 1% server errors. Record dataset, hardware, cache state and query mix. Measure exact-name recall and relevant top-five matches against labeled briefs. |
| Operational readiness | Restore an encrypted backup in staging. Target at most 15 minutes of data loss and 4 hours to recover. Rehearse a failed deploy and provider outage. Assign incident owners and exercise credential revocation. |

Run stateless API replicas behind a load balancer with bounded database pools. Move generation to durable jobs with idempotency keys, bounded retries, cancellation, per-workspace concurrency and spend limits. Store release artifacts in private object storage. Scale workers on queue age. Track search latency, job failures, KMS errors, provider spend, reuse rate and duplicate creation without recording source or secrets.

## Unified implementation sequence

1. Deliver the read-only local scanner and measure it against fixtures. In parallel, contain existing web credentials immediately and capture REST and MCP behavior before refactoring.
2. Add source review and transactional draft imports through shared services. Establish encrypted storage, PostgreSQL, workspace isolation, Google sign-in and scoped MCP before connecting external customers.
3. Build the migration and PR pilot with trusted policies, pinned releases, isolated tests and impact analysis. Start in advisory mode.
4. Connect Studio creation, release validation and MCP reuse to the same registry. Demonstrate the integrated pilot internally. Add generation workers, evaluation and bounded repair.
5. Verify hosted release gates before inviting customers. Expand integrations and framework coverage based on pilot evidence.

Before deploying, choose the hosting region and KMS provider, configure the production domain, Google client and transactional email, and name the pilot owner. Keep deployment blocked until those decisions and release checks are recorded.

### Membership lookup performance

Registration uses exact unique indexes for usernames and emails. Debounce public username and email checks by 400 ms and enforce uniqueness again on insert. Send existing-account guidance privately. Email availability reveals account existence publicly. Return only availability and keep sign-in methods private. See the deployment instructions below for per-client limits.

### Authentication ingress

For a single host with Nginx terminating HTTPS directly, bind Next.js and Uvicorn privately on 127.0.0.1 ports 3847 and 3848 respectively. Start Uvicorn with `--no-proxy-headers`. Set `FOLIO_WEB_ORIGIN=https://usefolio.dev`. Generate a separate random 32-byte hex secret in the deployment secret manager as `FOLIO_PROXY_KEY` for Nginx, Next.js and FastAPI. Never expose it to browser code or log request headers.

Render [the Nginx include](../deploy/auth-proxy.conf.template) with `envsubst '${FOLIO_PROXY_KEY}'` using a restricted file outside the repo. Require a nonempty 64-character hex value before rendering. Include it in the HTTPS server block, validate with `nginx -t`, reload and restart both services together. Keep the normal site proxy for other paths. If Cloudflare or another load balancer fronts Nginx, first configure real IP restoration limited to that provider's trusted networks and block direct origin access. Otherwise clients share the upstream IP.

With a configured key, the five limited routes return 503 on missing or invalid trusted metadata. Without the key the local fallback uses the API peer, shared behind Next.js. Check that a public username request succeeds and an internal request lacking ingress metadata returns 503 before enabling traffic.

Fixed windows per IP allow 120 username checks and 20 email checks per minute and 20 registration, 40 login and 10 recovery submissions per ten minutes, counting code submissions too. Existing account, verification and global mail limits still apply. Clients sharing NAT share a budget. Responses include Retry-After in seconds. Workers must share the same SQLite database. Move counters to a shared atomic store before deploying independent replicas.

Run `npm run build` then `python3 server/test_auth_proxy.py` from the repo root. This exercises Next.js and FastAPI with simulated ingress headers and captured SMTP messages on isolated loopback services.

Benchmark repository synchronization before adopting a Bloom filter. Measure missing fingerprint lookups, database time, memory and rebuild cost per workspace. Only consider a filter if negative lookups dominate. Scope it by workspace and revision, rebuild after gaps, and always verify positive matches in the registry. Never use a probabilistic result to authorize access or enforce uniqueness.

### Phase 7 identity pilot

[Enterprise identity setup](enterprise-identity.md) covers optional OpenID Connect login for managed users, workspace-scoped SCIM Users and a manual Google Group reconciliation command. Local fixture tests passed on PostgreSQL and SQLite. The local company plan is Enterprise. Live managed Google Workspace acceptance remains pending.

See [Phase 7 local operations](operations.md) for local backup drills, monitoring and managed key rollout.

### Phase 7 MFA acceptance

Local automated tests passed. The user confirmed live MFA worked on the tested account. Follow [Privileged sign-in](operations.md#privileged-sign-in) for each of the two privileged accounts, one at a time.

- [x] First account MFA worked in live testing, confirmed by the user.
- [ ] Confirm recovery codes were saved privately and a fresh sign-in prompts again.
- [ ] Repeat for the second account and confirm both accounts retain their expected workspace roles.
- [ ] On a disposable admin account, verify that a recovery code allows authenticator replacement and cannot be used twice.

Record the date and outcome only. Keep QR images, setup keys and codes out of the test record.

### Phase 7 MCP acceptance

The [OAuth connection guide](mcp-oauth.md) covers setup and migration. The official MCP Python SDK completed local discovery, registration, authorization with simulated browser consent, initialization, catalog retrieval and revocation on a disposable catalog.

- [ ] After personal MFA enrollment, verify the consent page and read-only tool list in the intended desktop client.
- [ ] Confirm the replacement works in the correct workspace before revoking the legacy URL. Disable legacy access before the hosted pilot.

### Phase 7 session management and security auditing

Local acceptance passed for account-scoped session listings, idle and absolute timeouts, recent sign-in checks, remote and bulk sign-out, and security history. Two isolated Chrome contexts verified desktop and mobile layouts, remote revocation on refresh and sign-out everywhere. PostgreSQL runtime permissions and a 40-table restore were verified. See [the session runbook](operations.md#browser-sessions-and-security-history).

### Phase 8 initial generation checks

For provider-backed page generation, try “Reuse FinancialSummaryCard for Revenue, Expenses and Net Profit.” The selected component must have a discoverable primitive prop schema including label, title, heading or name. Folio sends a structured list of expected instances and checks the returned TSX syntax, imports, regions, explicit tags, labels and literal types after binding model data. Studio and MCP use the same generation path. A failed check returns a diagnostic without another model call.

From server/ run `python3 -m unittest discover -s tests -p test_instances.py` after installing Node dependencies. Coverage uses synthetic responses. The initial matcher handles short explicit English lists. General prose, mapped data, full TypeScript type checking, runtime reachability and financial arithmetic still need separate evaluation. Keep the existing dynamic rendering path for briefs outside this pattern.

### Phase 8 local quality pipeline

Studio and MCP apply these checks to provider-generated components and pages. Page retrieval prioritizes explicit names in the selected design system, then ranks matching metadata and related terms. Only prop summaries and catalog metadata enter the library prompt. The compiler reads the selected implementations locally. Built-in generation keeps its existing validation path.

The API needs Node, scripts/compile-artifact.mjs, scripts/check-instances.mjs, TypeScript, React types, csstype and lucide-react. The compiler uses an in-memory project with predefined declarations. It checks TSX and imported modules without running generated code. Unresolved imports or incompatible props block generation. Repairs include missing imports, omitted regions, token aliases, simple search and time filter labels and missing instance labels where the brief supplies an explicit list. The arithmetic check covers literal revenue, nonnegative expenses and net profit in the same currency with at most two decimals. Dynamic values and custom financial formulas need separate review.

The live React frame reports empty output, horizontal overflow, repeated defaults, unrendered links and possible control labeling issues at the current width. These are heuristics. Full accessibility and visual fidelity still require review.

#### Local regression procedure

Run from the repository root with server dependencies installed and Playwright available to Node, including Chrome. The directory fixture uses a simulated response. It makes no provider request.

```sh
node scripts/build-preview.mjs
PYTHONPATH=server:server/tests python3 -m unittest test_instances test_quality
mkdir -p .folio
PYTHONPATH=server python3 - <<'PY' >.folio/directory-preview.json
import json
from app import benchmark, store
print(json.dumps(dict(page=benchmark.directory_fixture(), tokens=store.DEFAULT_TOKENS,
                      lib={k:benchmark.LIBRARY[k] for k in benchmark.CASES["team"][1]},
                      expected=["Active","Away","People"])))
PY
node --experimental-strip-types scripts/visual-check.mjs .folio/directory-preview.json
```

Only run live cases with explicit provider budget approval. From server/ use `python3 -m app.benchmark --workspace WORKSPACE_ID --live team` to run the remaining directory case. Each distinct case reserves one workspace generation and uses a single provider attempt. The synthetic finance and form outputs passed after local replay. The first live directory attempt yielded no usable provider result. Browser tests covered 375, 768 and 1280 pixels with a simulated directory.

#### Deferred Gemini acceptance test

- [ ] Retry the employee directory case after quota is available and fresh approval is given for a paid request. The additional Gemini attempt returned HTTP 429. No automatic retries are scheduled.
- [ ] Verify TeamHeader and StatusBadge reuse, distinct Active and Away labels, working search, and responsive rendering at 375, 768 and 1280 pixels using the live result. Only the offline directory fixture has passed so far.

This item can remain open during infrastructure setup.
