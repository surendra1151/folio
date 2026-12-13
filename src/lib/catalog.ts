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
  ink: string
  accent: string
  line: string
  radius: string
  space: string
  font: string
}

export type System = {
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
export type Region = { name: string; component: string }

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
  scene?: Scene
}

export type DesignedPiece = {
  name: string
  description: string
  contract: Contract
}

export type DesignResult = {
  name: string
  kind: "component" | "page"
  description: string
  contract: Contract
  components: DesignedPiece[]
}

export type RecordItem = {
  id: string
  systemId: string
  kind: "component" | "page"
  name: string
  description: string
  contract: Contract
  createdAt: string
  updatedAt: string
}

export function labelFor(options: readonly { id: string; label: string }[], id: string) {
  return options.find((item) => item.id === id)?.label ?? id
}

export type Account = { id: string; email: string }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = typeof body.detail === "string" ? body.detail : "The catalog could not complete that."
    throw new Error(detail)
  }
  return body as T
}

export const api = {
  me: () => request<Account>("/api/catalog/auth/me"),
  register: (email: string, password: string) =>
    request<Account>("/api/catalog/auth/register", { method: "POST", body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) =>
    request<Account>("/api/catalog/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<{ ok: boolean }>("/api/catalog/auth/logout", { method: "POST", body: "{}" }),
  tokenStatus: () => request<{ active: boolean; createdAt: string | null }>("/api/catalog/auth/token"),
  issueToken: () => request<{ url: string }>("/api/catalog/auth/token", { method: "POST", body: "{}" }),
  revokeToken: () => request<{ active: boolean }>("/api/catalog/auth/token", { method: "DELETE" }),
  systems: () => request<System[]>("/api/catalog/systems"),
  system: (id: string) => request<System>(`/api/catalog/systems/${id}`),
  createSystem: (input: { name: string; library: string; styling: string }) =>
    request<System>("/api/catalog/systems", { method: "POST", body: JSON.stringify(input) }),
  updateSystem: (id: string, patch: Partial<Pick<System, "name" | "library" | "styling" | "tokens">>) =>
    request<System>(`/api/catalog/systems/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteSystem: (id: string) => request<{ deleted: boolean }>(`/api/catalog/systems/${id}`, { method: "DELETE" }),
  record: (id: string) => request<RecordItem>(`/api/catalog/records/${id}`),
  saveRecord: (systemId: string, input: { kind: "component" | "page"; name: string; description: string; contract?: Contract }) =>
    request<RecordItem>(`/api/catalog/systems/${systemId}/records`, { method: "POST", body: JSON.stringify(input) }),
  updateRecord: (id: string, input: { name: string; description: string; contract: Contract }) =>
    request<RecordItem>(`/api/catalog/records/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteRecord: (id: string) => request<{ deleted: boolean }>(`/api/catalog/records/${id}`, { method: "DELETE" }),
  design: (brief: string, instruction = "") =>
    request<DesignResult>("/api/catalog/design", { method: "POST", body: JSON.stringify({ brief, instruction }) }),
}
