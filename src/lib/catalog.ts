import type { ComponentReference, ImportResult, SourceBatch, SystemReference } from "./inventory"

export const libraries = [
  { id: "shadcn", label: "shadcn" },
  { id: "radix", label: "Radix" },
  { id: "base-ui", label: "Base UI" },
  { id: "material", label: "Material" },
  { id: "ant-design", label: "Ant Design" },
  { id: "none", label: "No library" },
] as const

export const styling = [
  { id: "tailwind", label: "Tailwind" },
  { id: "css-modules", label: "CSS Modules" },
  { id: "css", label: "Plain CSS" },
] as const

export type Tokens = {
  canvas: string
  surface?: string
  ink: string
  muted?: string
  accent: string
  accentInk?: string
  line: string
  radius: string
  space: string
  font: string
  headingFont?: string
}

export type System = {
  source?: SystemReference
  id: string
  name: string
  library: string
  styling: string
  tokens: Tokens
  createdAt: string
  updatedAt: string
  records?: RecordItem[]
}

export type Part = { name: string; role: string }
export type Region = { name: string; component: string; componentId?: string }
type LibraryMatch = { id: string; name: string }
export type ReuseReport = {
  matches: LibraryMatch[]
  required: LibraryMatch[]
  missing: string[]
  entries: {name: string; state: "linked" | "new" | "missing"; issue?: string | null; record: LibraryMatch | null}[]
}

export type Scene = {
  type: string
  title?: string
  note?: string
  active?: string
  kind?: string
  layout?: string
  error?: string
  items?: string[]
  columns?: string[]
  rows?: string[][]
  facts?: { label: string; value: string }[]
  children?: Scene[]
}

export type Contract = {
  parts: Part[]
  variants: string[]
  states: string[]
  regions: Region[]
  code?: string
  styles?: string
  previewHtml?: string
  scene?: Scene
}

export type DesignedPiece = {
  name: string
  description: string
  contract: Contract
}

export type OrchestratorCheck = {
  name: string
  passed: boolean
  detail: string
}

export type OrchestratorTrace = {
  steps: { stage: string; label: string; status: "passed" | "warning" | "failed"; detail: string }[]
  skills: string[]
  injectedRecords: string[]
  guardrails: { passed: boolean; checks: OrchestratorCheck[] }
  validation: { passed: boolean; score: string; checks: OrchestratorCheck[] }
}

export type DesignResult = {
  name: string
  kind: "component" | "page"
  description: string
  contract: Contract
  components: DesignedPiece[]
  source?: string
  warning?: string
  orchestrator?: OrchestratorTrace
}

export type SaveArtifact = Pick<DesignResult, "kind" | "name" | "description" | "contract" | "components"> & (
  | { systemId: string }
  | { newSystem: Pick<System, "name" | "library" | "styling"> }
)

export type GeneratedSystemResult = {
  kind: "system"
  name: string
  description: string
  library: string
  styling: string
  tokens: Tokens
  source?: string
  warning?: string
  orchestrator?: OrchestratorTrace
}

export type AiSettings = {
  configured: boolean
  provider: "openai" | "anthropic" | "gemini"
  model: string
  keyHint: string
  source: "account" | "env" | "builtin"
}

export type AiModelOption = {
  id: string
  label: string
}

export type AiModelsResponse = {
  provider: AiSettings["provider"]
  models: AiModelOption[]
  source: "live" | "fallback"
  error?: string
}

export type RecordItem = {
  source?: ComponentReference
  id: string
  systemId: string
  kind: "component" | "page"
  name: string
  description: string
  contract: Contract
  createdAt: string
  updatedAt: string
  systemName?: string
  systemLibrary?: string
  systemStyling?: string
  systemTokens?: Tokens
}

export function labelFor(options: readonly { id: string; label: string }[], id: string) {
  return options.find((item) => item.id === id)?.label ?? id
}

export function chosenUsername(account?: Account) {
  return account && account.username !== `user-${account.id}` ? account.username : ""
}

export type Account = { id: string; email: string; fullName: string; username: string; verified: number }
type AuthResult = { id?: string; workspaceId?: string; challenge?: string }

export class CatalogError extends Error {
  canFallback?: boolean
  constructor(message: string, canFallback?: boolean, readonly field?: string, readonly google = false) {
    super(message)
    this.canFallback = canFallback
  }
}

export type Setup = { company?: string; workspace?: string; code?: string }
export type Space = { logo?: string | null; accent?: string | null; id: string; name: string; org: string | null; organization: string | null; role: string }
export type Company = {
  name: string; accent: string | null; logo: string | null; budget: number | null
  members: number; month: string; used: number; domainsOnly: number; googleOnly: number
  provider: { provider: string; model: string; hint: string } | null
  domains: { domain: string; verified: string | null; expires: string; challenge: string | null }[]
  workspaces: { id: string; name: string; seats: number; pending: number; systems: number; requests: number; budget: number }[]
}
export type WorkspacePlan = {
  sharedProvider: { provider: string; model: string } | null
  companyPaused: boolean
  name: "Personal" | "Team" | "Enterprise"
  systemsUsed: number
  systemLimit: number | null
  importLimit: number
  features: { imports: boolean; mcp: boolean; externalAI: boolean }
  seatLimit: number
  seatsUsed: number
  seatsReserved: number
  aiUsed: number
  aiMonth: string
  aiBudget: number
  customBudget: number | null
  aiLimit: number
}
export type PlanReview = {
  current: string; target: string; seats: number; systems: number | null; ai: number; imports: number
  pending: string | null; snapshot: string
  workspaces: { id: string; name: string; seats: number; systems: number; requests: number; budget: number; warnings: string[] }[]
}
export type AuditEntry = { id: number; created: string; event: string; detail: string; actor: string; username: string | null }
export type Profile = Account & { canManagePlan: boolean; plan: WorkspacePlan; pendingInvites: { email: string; role: string; expires: string }[]; active: Space; workspaces: Space[]; members: { uid: string; email: string; role: string; username: string; fullName: string }[] }

// Pin requests to this document, including saves while navigating away.
let documentWorkspace: string | null | undefined

export function switchWorkspace(id: string, path = "/") {
  sessionStorage.setItem("folio.workspace", id)
  window.location.assign(path)
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (documentWorkspace === undefined) documentWorkspace = sessionStorage.getItem("folio.workspace")
  const workspace = documentWorkspace
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: { ...(workspace ? { "x-folio-workspace": workspace } : {}), "content-type": "application/json", ...(init?.headers ?? {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (path === "/api/catalog/design") window.dispatchEvent(new Event("folio:refresh-profile"))
  if (!response.ok) {
    if (response.status === 401 && body.detail === "Sign in.") window.location.replace("/login")
    if (response.status === 403 && body.detail === "Sign in again to confirm this change.") {
      window.dispatchEvent(new Event("folio:reauthenticate"))
    }
    if (response.status === 403 && body.detail === "MFA required.") window.location.replace("/mfa")
    const detail = typeof body.detail === "string" ? body.detail : "The catalog could not complete that."
    throw new CatalogError(detail, Boolean(body.canFallback), body.field, body.google === true)
  }
  if (path === "/api/catalog/auth/logout") sessionStorage.removeItem("folio.workspace")
  if (path === "/api/catalog/auth/me" && workspace && body.active.id !== workspace) {
    switchWorkspace(body.active.id)
  }
  return body as T
}

export type WorkspaceEntry = {
  id: string
  name: string
  kind: "system" | "component" | "page"
  systemId: string
  systemName: string
  updatedAt: string
}

export type WorkspaceData = {
  counts: { systems: number; components: number; pages: number; imported: number }
  recent: WorkspaceEntry[]
  usage: { id: string; name: string; systemId: string; systemName: string; uses: number }[]
}

type ReleaseSummary = { id: string; name: string; version: number }
export type Release = ReleaseSummary & {
  state: "blocked" | "pending" | "approved" | "rejected" | "published" | "revoked"
  created: string; findings: string[]; recipients: string[]; mine: number
  author: string | null; reviewer: string | null; note: string | null
}
export type Governance = { personal: true } | {
  personal?: false; admin: boolean; viewer: boolean; releases: Release[]
  shared: (ReleaseSummary & { publisher: string })[]
  systems: { id: string; name: string }[]; targets: { id: string; name: string }[]
}
export type Snapshot = Pick<System, "name" | "library" | "styling" | "tokens"> & {
  records: Pick<RecordItem, "id" | "name" | "kind" | "description" | "contract">[]
}

export type MappingRule = { from: string; legacy: string; to: string; replacement: string }
export type MigrationRun = {
  githubRun?: number | null
  id: number; repository: string; revision: string; created: string; files: number
  total: number; added: number | null; patched: number; warnings: number; rules: MappingRule[]
}
export type MigrationHistory = { canImport: boolean; runs: MigrationRun[] }
export type MigrationFinding = { file: string; line: number; rule: number; patched: boolean; added: boolean }

export type GitHubSource = {
  id: string; repo: string; branch: string; synced: string | null; lastRun: number | null
}
export type GitHubStatus = {
  sources: GitHubSource[]; polling: boolean; webhooks: boolean; enabled: boolean; ready: boolean; admin: boolean; slug: string | null; callback: string
}

export type DirectoryStatus = { workspace:string; domain:string|null; token:string|null; created:string|null; base:string; callback:string }
export type AccountSecurity = {
  sessions: { id: string; device: string; method: string; started: number; lastSeen: number; expires: number; current: boolean }[]
  events: { id: string; occurred: string; event: string; device: string }[]
  more: boolean
}

export const api = {
  security: (before?: string) => request<AccountSecurity>("/api/catalog/auth/security" + (before ? "?before=" + encodeURIComponent(before) : "")),
  endSessions: (id: string) => request("/api/catalog/auth/sessions/" + encodeURIComponent(id), { method: "DELETE" }),
  directory: (action: "status"|"rotate"|"revoke") => request<DirectoryStatus>("/api/catalog/directory/"+action, {method:"POST"}),
  sso: (workspace:string) => request<{url:string}>("/api/catalog/auth/sso/start", {method:"POST",body:JSON.stringify({workspace})}),
  github: () => request<GitHubStatus>("/api/catalog/github"),
  githubConnect: (repo: string, branch: string) => request<{url: string}>("/api/catalog/github/connect",
    { method: "POST", body: JSON.stringify({repo, branch}) }),
  githubSync: (id: string) => request<{imported: number}>("/api/catalog/github/" + id + "/sync", {method:"POST"}),
  githubInventory: (id: string) => request<{scan: string}>("/api/catalog/github/" + id + "/inventory"),
  githubDisconnect: (id: string) => request("/api/catalog/github/" + id, {method:"DELETE"}),
  migrationHistory: () => request<MigrationHistory>("/api/catalog/automation"),
  importReport: (body: string) => request<MigrationHistory>("/api/catalog/automation", { method: "POST", body }),
  findings: (id: number) => request<MigrationFinding[]>("/api/catalog/automation/" + id),
  governance: () => request<Governance>("/api/catalog/governance"),
  release: (id: string) => request<Snapshot>("/api/catalog/governance/" + encodeURIComponent(id)),
  decide: (action: string, id: string, data: object) =>
    request<Governance>("/api/catalog/governance", { method: "POST", body: JSON.stringify({ action, id, ...data }) }),
  workspace: () => request<WorkspaceData>("/api/catalog/workspace"),
  search: (query: string, signal: AbortSignal) =>
    request<WorkspaceEntry[]>("/api/catalog/workspace/search?q=" + encodeURIComponent(query), { signal }),
  importSource: (input: SourceBatch) =>
    request<ImportResult>("/api/catalog/sources/import", { method: "POST", body: JSON.stringify(input) }),
  google: (setup?: Setup) => request<{ url: string }>("/api/catalog/auth/google/start", { method: "POST", body: JSON.stringify(setup) }),
  company: () => request<Company>("/api/catalog/company"),
  changeCompany: (action: string, data: object) =>
    request<Company>("/api/catalog/company/" + action, { method: "POST", body: JSON.stringify(data) }),
  exportAudit: (scope: string, before?: number) =>
    request<{ events: (Omit<AuditEntry, "username"> & {workspace: string; name: string})[]; more: boolean }>(
      "/api/catalog/audit/export", { method: "POST", body: JSON.stringify({ scope, before }) }),
  planReview: () => request<PlanReview>("/api/catalog/team/plan"),
  audit: (before?: number) => request<{ events: AuditEntry[]; more: boolean }>(
    "/api/catalog/team/audit" + (before ? "?before=" + before : "")),
  setPolicy: (data: WorkspacePlan["features"] & { aiBudget: number | null }) =>
    request<{ ok: boolean }>("/api/catalog/team/policy", { method: "POST", body: JSON.stringify(data) }),
  team: (action: string, data: Record<string, string>) =>
    request<{ id?: string; code?: string }>(`/api/catalog/team/${action}`, { method: "POST", body: JSON.stringify(data) }),
  me: () => request<Profile>("/api/catalog/auth/me"),
  emailAvailable: (email: string, signal: AbortSignal) =>
    request<{ available: boolean }>("/api/catalog/auth/email", { method: "POST", body: JSON.stringify({ email }), signal }),
  usernameAvailable: (username: string, signal: AbortSignal) =>
    request<{ available: boolean }>("/api/catalog/auth/username", { method: "POST", body: JSON.stringify({ username }), signal }),
  authenticate: (action: "register" | "login" | "recover", data: Record<string, string | undefined>) =>
    request<AuthResult>(`/api/catalog/auth/${action}`, { method: "POST", body: JSON.stringify(data) }),
  updateProfile: (fullName: string, username: string) =>
    request<Account>("/api/catalog/auth/profile", { method: "PATCH", body: JSON.stringify({ fullName, username }) }),
  logout: () => request<{ ok: boolean }>("/api/catalog/auth/logout", { method: "POST", body: "{}" }),
  tokenStatus: () => request<{ active: boolean; endpoint: string; items: {
    id: string; label: string; scopes: string; kind: string; expires: number; last_used: number | null
  }[] }>("/api/catalog/auth/token"),
  issueToken: (label: string, scopes: string[]) => request<{ token: string }>("/api/catalog/auth/token", {
    method: "POST", body: JSON.stringify({ label, scopes }),
  }),
  disconnect: (id: string) => request("/api/catalog/auth/token/" + id, { method: "DELETE" }),
  revokeToken: () => request<{ active: boolean }>("/api/catalog/auth/token", { method: "DELETE" }),
  aiSettings: () => request<AiSettings>("/api/catalog/ai/settings"),
  saveAiSettings: (input: { provider: string; model: string; apiKey: string }) =>
    request<AiSettings>("/api/catalog/ai/settings", { method: "PUT", body: JSON.stringify(input) }),
  deleteAiSettings: () => request<{ configured: boolean }>("/api/catalog/ai/settings", { method: "DELETE" }),
  aiModels: (provider: AiSettings["provider"], apiKey = "") =>
    request<AiModelsResponse>("/api/catalog/ai/models", {
      method: "POST",
      body: JSON.stringify({ provider, apiKey }),
    }),
  systems: () => request<System[]>("/api/catalog/systems"),
  system: (id: string) => request<System>(`/api/catalog/systems/${id}`),
  createSystem: (input: { name: string; library: string; styling: string; tokens?: Tokens }) =>
    request<System>("/api/catalog/systems", { method: "POST", body: JSON.stringify(input) }),
  updateSystem: (id: string, patch: Partial<Pick<System, "name" | "library" | "styling" | "tokens">>) =>
    request<System>(`/api/catalog/systems/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteSystem: (id: string) => request<{ deleted: boolean }>(`/api/catalog/systems/${id}`, { method: "DELETE" }),
  allRecords: (kind?: "component" | "page", q?: string) => {
    const params = new URLSearchParams()
    if (kind) params.set("kind", kind)
    if (q) params.set("q", q)
    const suffix = params.toString() ? `?${params.toString()}` : ""
    return request<RecordItem[]>(`/api/catalog/records${suffix}`)
  },
  record: (id: string) => request<RecordItem>(`/api/catalog/records/${encodeURIComponent(id)}`, {cache:"no-store"}),
  saveArtifact: (input: SaveArtifact & { requestId: string; createOnly?: boolean }) =>
    request<{ record: RecordItem; components: RecordItem[] }>("/api/catalog/registry/artifacts", {
      method: "POST", body: JSON.stringify(input),
    }),
  saveRecord: (systemId: string, input: { kind: "component" | "page"; name: string; description: string; contract?: Contract }) =>
    request<RecordItem>(`/api/catalog/systems/${systemId}/records`, { method: "POST", body: JSON.stringify(input) }),
  updateRecord: (id: string, input: { name: string; description: string; contract: Contract; syncScene?: boolean; components?: DesignedPiece[]; expectedUpdatedAt?: string }) =>
    request<RecordItem>(`/api/catalog/records/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteRecord: (id: string) => request<{ deleted: boolean }>(`/api/catalog/records/${id}`, { method: "DELETE" }),
  reuse: (systemId: string, brief: string, regions: Region[] = [], children: string[] = [], code?: string) =>
    request<ReuseReport>("/api/catalog/design/reuse", {
      method: "POST", body: JSON.stringify({systemId: systemId === "new" ? "" : systemId, brief, regions, children, code}),
    }),
  design: (
    brief: string,
    instruction = "",
    current?: DesignResult | GeneratedSystemResult | null,
    options?: {
      kind?: "system" | "component" | "page"
      systemId?: string
      useBuiltin?: boolean
      strictProvider?: boolean
    },
  ) =>
    request<DesignResult | GeneratedSystemResult>("/api/catalog/design", {
      method: "POST",
      body: JSON.stringify({
        brief,
        instruction,
        kind: options?.kind,
        systemId: options?.systemId,
        useBuiltin: options?.useBuiltin,
        strictProvider: options?.strictProvider,
        current: current ?? undefined,
      }),
    }),
  syncScene: (kind: "component" | "page", name: string, contract: Contract) =>
    request<{ scene: Scene }>("/api/catalog/design/sync", { method: "POST", body: JSON.stringify({ kind, name, contract }) }),
}
