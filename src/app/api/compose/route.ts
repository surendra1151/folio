import { composeFacet, type Density, type Flags, type Tone } from "@/lib/compose"
import { NextResponse } from "next/server"

const TONES = new Set<Tone>(["quiet", "confident", "warm"])
const DENSITIES = new Set<Density>(["compact", "regular", "generous"])
const SCENARIOS = new Set<Flags["scenario"]>([
  "card",
  "form",
  "list",
  "dashboard",
  "pricing",
  "empty",
  "dialog",
  "stats",
  "banner",
])
const DOMAINS = new Set<Flags["domain"]>([
  "billing",
  "deploy",
  "support",
  "team",
  "design",
  "reading",
  "projects",
  "generic",
])

function flag(value: unknown, allowed: Set<string>) {
  return typeof value === "string" && allowed.has(value) ? value : undefined
}

function readPrevious(value: unknown): Flags | undefined {
  if (!value || typeof value !== "object") return undefined
  const record = value as Record<string, unknown>
  const scenario = flag(record.scenario, SCENARIOS) as Flags["scenario"] | undefined
  const tone = flag(record.tone, TONES) as Tone | undefined
  const density = flag(record.density, DENSITIES) as Density | undefined
  const domain = flag(record.domain, DOMAINS) as Flags["domain"] | undefined
  if (!scenario || !tone || !density || !domain) return undefined
  return {
    scenario,
    tone,
    density,
    domain,
    hideSecondary: record.hideSecondary === true,
    shortTitle: record.shortTitle === true,
    hideMarketing: record.hideMarketing === true,
    hideBadge: record.hideBadge === true,
    cards: record.cards === true,
    imagePlaceholder: record.imagePlaceholder === true,
    extraFields: readExtraFields(record.extraFields),
  }
}

function readExtraFields(value: unknown): Flags["extraFields"] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const field = item as Record<string, unknown>
    const label = typeof field.label === "string" ? field.label.trim() : ""
    if (!label || label.length > 40) return []
    const type = field.type === "email" || field.type === "tel" || field.type === "text" ? field.type : "text"
    return [{
      label,
      placeholder: typeof field.placeholder === "string" ? field.placeholder.slice(0, 80) : "",
      value: typeof field.value === "string" ? field.value.slice(0, 80) : "",
      type: type as "text" | "email" | "tel",
    }]
  }).slice(0, 6)
}

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site")
  if (site && site !== "same-origin" && site !== "none") {
    return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Send the brief as JSON." }, { status: 400 })
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Send the brief as JSON." }, { status: 400 })
  }

  const record = body as Record<string, unknown>
  const prompt = typeof record.prompt === "string" ? record.prompt.trim() : ""
  const instruction = typeof record.instruction === "string" ? record.instruction.trim() : ""

  if (prompt.length < 8) {
    return NextResponse.json({ error: "Describe the component in a sentence." }, { status: 400 })
  }
  if (prompt.length > 800) {
    return NextResponse.json({ error: "Keep the brief under 800 characters." }, { status: 400 })
  }
  if (instruction.length > 400) {
    return NextResponse.json({ error: "Keep the revision under 400 characters." }, { status: 400 })
  }

  const tone = flag(record.tone, TONES) as Tone | undefined
  const density = flag(record.density, DENSITIES) as Density | undefined
  const mode = record.mode === "revise" ? "revise" : "create"
  const previous = readPrevious(record.previous)

  if (mode === "revise" && instruction.length < 3) {
    return NextResponse.json({ error: "Say what should change in this revision." }, { status: 400 })
  }

  const facet = composeFacet({
    prompt,
    instruction,
    tone,
    density,
    mode: mode === "revise" && previous ? "revise" : "create",
    previous,
  })

  return NextResponse.json({ facet })
}
