export type UsageExample = { file: string; line: number; props: Record<string,string> }
export type SourceComponent = {
  snapshot?: {examples?: UsageExample[]; code: string; previewHtml?: string}
  id: string
  name: string
  file: string
  line: number
  exports: { file: string; name: string }[]
  uses: { file: string; line: number }[]
}

export type SourceSystem = {
  name: string
  root: string
  version: string | null
  values?: Record<string,string>
  tokens: string[]
  evidence: string[]
  confidence: string
  componentIds: string[]
}

export type Inventory = {
  schemaVersion: number
  sourceFiles: number
  systems: SourceSystem[]
  components: SourceComponent[]
  warnings: { file: string; reason: string }[]
  unresolved: { file: string; line: number; specifier: string }[]
}

export type ComponentReference = Omit<SourceComponent, "uses"> & { uses: number; examples?: UsageExample[] }
export type SystemReference = Omit<SourceSystem, "componentIds" | "confidence">
export type SourceBatch = {
  systemId?: string
  name?: string
  library?: "shadcn" | "none"
  candidate?: SystemReference
  components: ComponentReference[]
}
export type ImportResult = { systemId: string; added: string[]; skipped: string[] }

const text = (v: unknown): v is string => typeof v === "string" && !!v.trim() && v.length <= 1024
const strings = (v: unknown) => Array.isArray(v) && v.every(text)
const line = (n: number) => Number.isSafeInteger(n) && n > 0

export function readInventory(raw: string): Inventory {
  // Parse only the CLI's v1 metadata. The import request separately allowlists fields.
  try {
    const scan: Inventory = JSON.parse(raw)
    if (scan.schemaVersion !== 1 || !Number.isSafeInteger(scan.sourceFiles) || scan.sourceFiles < 0) throw Error()
    const ids = new Set<string>()
    for (const c of scan.components) {
      if (c.snapshot !== undefined && (!c.snapshot || typeof c.snapshot.code !== "string"
        || c.snapshot.code.length > 40000 || (c.snapshot.previewHtml !== undefined &&
          (typeof c.snapshot.previewHtml !== "string" || c.snapshot.previewHtml.length > 80000)))) throw Error()
      if (!text(c.id) || ids.has(c.id) || !text(c.name) || !text(c.file) || !line(c.line)
        || !c.exports.every(e => text(e.file) && text(e.name))
        || !c.uses.every(u => text(u.file) && line(u.line))) throw Error()
      ids.add(c.id)
    }
    if (!Array.isArray(scan.components) || !scan.systems.every(s =>
      text(s.name) && text(s.root) && (s.version === null || text(s.version)) && text(s.confidence)
      && (s.values === undefined || !!s.values && typeof s.values === "object" && !Array.isArray(s.values)
        && Object.values(s.values).every(text))
      && strings(s.tokens) && strings(s.evidence) && strings(s.componentIds) && s.componentIds.every(id => ids.has(id))
    ) || !scan.warnings.every(w => text(w.file) && text(w.reason))
      || !scan.unresolved.every(u => text(u.file) && line(u.line) && text(u.specifier))) throw Error()
    return scan
  } catch {
    throw new Error("Choose a valid Folio v1 scan. Run the CLI with --silent and --json to create one.")
  }
}
