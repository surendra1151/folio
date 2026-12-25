# Folio application architecture

## Current application boundaries

Folio runs as a Next.js frontend and one modular FastAPI backend. A local TypeScript scanner produces metadata without executing the scanned application. Catalog ownership is scoped to the selected workspace. Each team workspace has an independent member list. Organization affiliation alone grants no catalog access. The authenticated account owns its AI credentials. Enterprise SSO, released package dependencies, CI policies and migration jobs are planned in the [production roadmap](docs/production-plan.md).

```mermaid
flowchart LR
    CLI[Local scanner] -->|Inventory v1| Sources
    Sources -->|Reviewed selection| HTTP
    Studio --> HTTP[REST adapter]
    Agents --> MCP[MCP adapter]
    HTTP --> Imports[Source import]
    HTTP --> Save[Registry save]
    MCP --> Save
    HTTP --> Generation
    MCP --> Generation
    MCP --> Discovery
    Generation --> Discovery
    Discovery --> Queries[Registry queries]
    Save --> Tx[Registry transaction]
    Imports --> Tx
    Queries --> DB[(SQLite)]
    Tx --> DB
```

| Module | Responsibility |
| --- | --- |
| [REST](server/app/main.py) and [MCP](server/app/mcp.py) | Authenticate callers and translate request and response formats. The account comes from the authenticated session or MCP token. |
| [Commands](server/app/registry/commands.py) and [contracts](server/app/registry/contracts.py) | Validate the shape of a save and normalize tokens, components and page regions. |
| [Registry service](server/app/registry/service.py) | Enforce system membership, child reuse, reference integrity at save time, retry identity and optional edit preconditions. |
| [Import service](server/app/source_import.py) | Accept only reviewed metadata. Skip existing names and never replace existing code through an import. |
| [Repository](server/app/registry/repository.py) and [queries](server/app/registry/queries.py) | Own transaction boundaries, persistence and scoped discovery reads. Existing auth, settings and some catalog CRUD still reside in [store](server/app/store.py). |
| [Generation](server/app/generation.py) | Normalize provider options and resolve the system before invoking the orchestrator. Generation does not persist a draft. |

## Saving from Studio, REST and MCP

Studio sends one `POST /registry/artifacts` through the catalog proxy. Provide either `systemId` or a `newSystem` with name, library and styling. Include the kind, name, description, contract and any required child components. The response contains the saved record and resolved child records supplied in the request. Existing REST record routes and MCP `save_record` retain their response shapes.

- Acquire the SQLite write transaction before resolving existing names. Create the optional system, resolve all page region names within it, save missing children and then the parent. Failures roll back the entire transaction.
- A direct record save updates by ID or matching kind and name. A page save reuses an existing named child unchanged. Edit the component directly to change it. Name resolution alone does not prove implementation compatibility.
- An optional `expectedUpdatedAt` rejects stale edits. Studio record editing sends this value. A `requestId` identifies a retry within one workspace. Matching retries return the current records without rewriting them. A different payload with the same ID conflicts. Receipts store a request digest and IDs and are removed with the parent record or system.
- New system creation during an artifact save is supported by the REST command. MCP clients select an existing system first. Imports have a separate skip policy.
- FastAPI runs synchronous generation and MCP dispatch in worker threads. These are in-process requests. There is no durable queue yet.

## Extension points

Checks should consume a pinned inventory and policy revision without mutating the registry. Migration planning should resolve explicit source and target releases, then submit reviewed changes through shared services. The current draft catalog has no immutable releases. Referenced components can still be renamed or deleted after save, so release integrity needs its own lifecycle checks.

## Generation pipeline

Folio generates reusable **Design Systems**, **Components**, and **Pages** through a 5-stage **Orchestrator Agent** pipeline ([`server/app/orchestrator.py`](server/app/orchestrator.py)) backed by SQLite storage and exposed to external coding tools via MCP.

```mermaid
flowchart LR
    U["User Brief + Target System"] --> G1["1. Input Guardrails\n(guardrails.py)"]
    G1 -->|"Safe"| MCP["2. MCP & Skills Injector\n(skills.py + store.py)"]
    G1 -->|"Blocked"| E1["400 Guardrail Error"]
    MCP --> GEN["3. Generator Agent\n(ai.py: OpenAI / Anthropic / Gemini\nor built-in fallback)"]
    GEN -->|"Provider Failure"| E2["502 Provider Error\n(with Built-in Fallback Option)"]
    GEN --> G2["4. Output Guardrails\n(guardrails.py)"]
    G2 -->|"Unsafe Code"| E3["400 Output Blocked"]
    G2 --> VAL["5. Validation & Sample Tests\n(validator.py)"]
    VAL --> OUT["Preview + TSX Code + Styles +\nContract + Validation Report"]
```

## Pipeline Stages

1. **Input Guardrails ([`server/app/guardrails.py`](server/app/guardrails.py))**
   - Enforces brief length bounds (4–4,000 characters).
   - Blocks prompt-injection phrases (`ignore previous instructions`), credential exfiltration requests, `<script>` tags, and `javascript:` URIs before any model or generator runs.

2. **MCP & Skills Injection ([`server/app/skills.py`](server/app/skills.py))**
   - Reads the target **Design System** (library, styling, tokens) and existing **Components/Pages** stored in SQLite ([`server/app/store.py`](server/app/store.py)) — the exact same catalog exposed over MCP ([`server/app/mcp.py`](server/app/mcp.py)).
   - Selects domain UI skills (`reuse-design-system`, `dashboard-grid-list`, `accessible-form`, `navigation-shell`, `dropdown-combobox`, `data-card`) based on the prompt.
   - Injects the serialized MCP records and skill rules into the Generator Agent's context so generated UI reuses existing tokens and components.

3. **Generator Agent ([`server/app/ai.py`](server/app/ai.py))**
   - **External LLM mode:** Calls the user's configured provider (**OpenAI**, **Anthropic**, or **Google Gemini**) using the account's persisted API key and selected frontier model. With strict provider selection, if the provider fails (for example, `HTTP 402` depleted credits or `401` invalid key), `POST /design` returns an explicit `502` error (`canFallback: true`) so the UI surfaces the failure instead of silently hiding it, while allowing one-click fallback to the built-in template generator.
   - **Built-in mode:** Uses [`server/app/design.py`](server/app/design.py) + `ai.builtin_generate()` to emit structured contracts, React/TSX code, CSS variables, and token-styled HTML specimens.

4. **Output Guardrails ([`server/app/guardrails.py`](server/app/guardrails.py))**
   - Scans generated TSX and CSS for unsafe APIs (`<script>`, `eval()`, `new Function()`, `dangerouslySetInnerHTML`, `document.cookie`, `javascript:` URIs).
   - Sanitizes preview HTML (which also renders inside a `sandbox=""` iframe in [`live-preview.tsx`](src/components/catalog/live-preview.tsx)).

5. **Validation & Sample Testing ([`server/app/validator.py`](server/app/validator.py))**
   - **Design Systems:** Verifies valid library/styling values, 6-digit hex color tokens, and distinct canvas/ink contrast.
   - **Components & Pages:** Runs `contract_structure`, `tsx_code_validation` (exported component + balanced delimiters + no `TODO`/`FIXME` stubs), `design_token_binding` (`--folio-` CSS variables), `preview_render_smoke` (real sample content), and `sample_requirement_coverage` (verifies requested brief features like `search`, `filter`, `grid`, `list`, `email`, `phone`, `address`, `submit` appear in the generated artifact).

## Session Persistence
- **MCP connections** use OAuthLib authorization codes with S256 PKCE or a one-time display of a manual bearer token. Only digests are retained for new codes and tokens. Workspace roles, plan policy and the grant scopes constrain tool access. See [MCP OAuth](docs/mcp-oauth.md).
- **AI Provider Settings** (`provider`, `model`, `api_key`) are persisted per user in `ai_settings`. The key is encrypted using a fresh AES-256-GCM data key wrapped by a separate master key. Both layers authenticate the account, provider and format version.
