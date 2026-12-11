import type { Density, DomainId, ExtraField, Flags, Scenario, Tone } from "./types"

const SCENARIOS: { scenario: Scenario; pattern: RegExp }[] = [
  {
    scenario: "dashboard",
    pattern:
      /\bdashboard\b|\b(list|table)\s+views?\b.*\bgrid\s+views?\b|\bgrid\s+views?\b.*\b(list|table)\s+views?\b/i,
  },
  { scenario: "dialog", pattern: /\b(dialog|modal|confirm|confirmation|discard|delete)\b/i },
  { scenario: "empty", pattern: /\b(empty state|zero state|nothing here|no saved|no results)\b/i },
  { scenario: "pricing", pattern: /\b(pricing|prices|tiers|tier|plans)\b/i },
  { scenario: "form", pattern: /\b(form|signup|sign up|sign-up|log in|login|fields)\b/i },
  { scenario: "banner", pattern: /\b(banner|callout|notice|alert)\b/i },
  { scenario: "stats", pattern: /\b(stats|statistics|metrics|kpi)\b/i },
  { scenario: "list", pattern: /\b(list|feed|activity|table|rows|timeline)\b/i },
  { scenario: "card", pattern: /\b(card|panel|tile)\b/i },
]

const DOMAINS: { domain: DomainId; pattern: RegExp }[] = [
  { domain: "billing", pattern: /\b(invoice|invoices|billing|overdue|payment|receipt)\b/i },
  { domain: "deploy", pattern: /\b(deploy|deploys|commit|shipped|release|environment|staging)\b/i },
  { domain: "support", pattern: /\b(ticket|tickets|support|inbox|conversation)\b/i },
  { domain: "team", pattern: /\b(member|members|teammate|invite|seat|colleague)\b/i },
  { domain: "design", pattern: /\b(component|components|facet|facets|token|critique|library)\b/i },
  { domain: "reading", pattern: /\b(article|articles|bookmark|bookmarks|essay|reading)\b/i },
  { domain: "projects", pattern: /\bprojects?\b/i },
]

const STOP = new Set([
  "a", "an", "the", "for", "with", "and", "or", "to", "of", "on", "in", "into",
  "from", "that", "this", "show", "include", "please", "using", "use", "its",
  "it", "be", "is", "are", "make", "me", "my", "our", "before", "after", "once",
  "create", "creating", "build", "building", "design", "designing", "render",
  "rendering", "view", "views", "functionality", "should", "have", "has",
  "feature", "features", "need", "needs", "want", "wants", "both", "also",
  "where", "when", "which", "can", "could", "would", "each", "every", "their",
  "your", "just", "only", "new", "add", "added", "search", "filter", "filters",
  "filtering", "grid",
])

function lastMatch<T>(text: string, rules: { value: T; pattern: RegExp }[]) {
  let best: { value: T; index: number } | undefined
  for (const rule of rules) {
    const match = rule.pattern.exec(text)
    if (match && (best === undefined || match.index >= best.index)) {
      best = { value: rule.value, index: match.index }
    }
  }
  return best?.value
}

export function detectScenario(text: string): Scenario | undefined {
  for (const rule of SCENARIOS) {
    if (rule.pattern.test(text)) return rule.scenario
  }
  return undefined
}

function asCards(text: string) {
  return /\b(?:as|into|to)\s+(?:a\s+)?cards?\b/i.test(text)
}

function asList(text: string) {
  if (asCards(text)) return false
  return /\b(?:as|into|to)\s+(?:a\s+)?list\b|\b(?:make|turn|change|convert)\b[^.]{0,32}\b(?:a|the)\s+list\b/i.test(text)
}

function resolveScenario(source: string, previous?: Flags): Scenario {
  const detected = detectScenario(source)
  if (!previous) {
    if (asCards(source) && /\b(list|projects?|records?|items?)\b/i.test(source)) return "dashboard"
    return detected ?? "card"
  }
  if (asCards(source) && (previous.scenario === "dashboard" || previous.scenario === "list")) {
    return "dashboard"
  }
  if (asList(source)) return "list"
  if (detected === "list" && previous.scenario === "dashboard") return "dashboard"
  return detected ?? previous.scenario
}

export function detectDomain(text: string): DomainId | undefined {
  for (const rule of DOMAINS) {
    if (rule.pattern.test(text)) return rule.domain
  }
  return undefined
}

function titleCase(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ")
}

export function subjectFrom(prompt: string) {
  const forMatch = prompt.match(/\bfor\s+(?:an?\s+|the\s+)?([^.,\n]+)/i)
  const source = forMatch?.[1]?.replace(/\bwith\b[\s\S]*/, "") ?? prompt
  const words = source
    .replace(/[^a-zA-Z0-9\s'-]/g, " ")
    .split(/\s+/)
    .filter((word) => {
      const lower = word.toLowerCase()
      if (!lower || STOP.has(lower)) return false
      if (SCENARIOS.some((rule) => rule.pattern.test(lower))) return false
      if (DOMAINS.some((rule) => rule.pattern.test(lower))) return false
      return !/^(quiet|quieter|calm|dense|denser|compact|warm|confident|single)$/i.test(lower)
    })
  const subject = titleCase(words.slice(0, 3).join(" "))
  return subject || "Workspace"
}

const EXTRA_FIELDS: { mention: RegExp; drop: RegExp; field: ExtraField }[] = [
  {
    mention: /\b(?:phone(?:\s+numbers?)?|mobile(?:\s+numbers?)?|telephone)\b/i,
    drop: /\b(?:remove|drop|hide|without|no)\b[^.]{0,40}\b(?:phone(?:\s+numbers?)?|mobile(?:\s+numbers?)?|telephone)\b/i,
    field: {
      label: "Phone",
      placeholder: "+1 415 555 0100",
      value: "+1 415 555 0198",
      type: "tel",
    },
  },
]

function extraFieldsFrom(source: string, previous: ExtraField[] | undefined, revising: boolean) {
  const kept = revising ? [...(previous ?? [])] : []
  for (const rule of EXTRA_FIELDS) {
    const index = kept.findIndex((field) => field.label === rule.field.label)
    if (rule.drop.test(source)) {
      if (index >= 0) kept.splice(index, 1)
      continue
    }
    if (rule.mention.test(source) && index < 0) kept.push(rule.field)
  }
  return kept
}

function applyBool(current: boolean, text: string, on: RegExp, off: RegExp) {
  if (off.test(text)) return false
  if (on.test(text)) return true
  return current
}

export function readFlags(input: {
  prompt: string
  instruction?: string
  tone?: Tone
  density?: Density
  mode: "create" | "revise"
  previous?: Flags
}): Flags {
  const instruction = input.instruction?.trim() ?? ""
  const revising = input.mode === "revise" && input.previous
  const source = revising ? instruction : input.prompt

  const scenario = resolveScenario(source, revising ? input.previous : undefined)
  const domain = detectDomain(source) ?? (revising ? input.previous!.domain : "generic")

  const tone =
    lastMatch(source, [
      { value: "quiet" as const, pattern: /\b(quiet|quieter|calm|subtle|restrained)\b/i },
      { value: "warm" as const, pattern: /\b(warm|warmer|friendly|friendlier)\b/i },
      { value: "confident" as const, pattern: /\b(bold|bolder|confident|strong|loud)\b/i },
    ]) ??
    input.tone ??
    (revising ? input.previous!.tone : "quiet")

  const density =
    lastMatch(source, [
      { value: "compact" as const, pattern: /\b(dense|denser|compact|tight|tighter)\b/i },
      { value: "generous" as const, pattern: /\b(generous|spacious|roomy|airy|loose|looser)\b/i },
    ]) ??
    input.density ??
    (revising ? input.previous!.density : "regular")

  const previous = revising ? input.previous! : undefined

  return {
    scenario,
    tone,
    density,
    domain,
    hideSecondary: applyBool(
      previous?.hideSecondary ?? false,
      source,
      /(?:single|only one|one)\s+(?:primary\s+|pay\s+|main\s+)?(?:action|button)|\b(drop|remove|hide) the secondary\b/i,
      /\b(add|bring back) (?:a |the )?secondary\b/i,
    ),
    shortTitle: applyBool(previous?.shortTitle ?? false, source, /\b(shorten|shorter title|short title)\b/i, /\blonger title\b/i),
    hideMarketing: applyBool(
      previous?.hideMarketing ?? false,
      source,
      /\b(no marketing|without (?:a )?checkbox|no checkbox)\b/i,
      /\b(add|bring back) (?:a |the )?(?:marketing )?checkbox\b/i,
    ),
    hideBadge: applyBool(
      previous?.hideBadge ?? false,
      source,
      /\b(drop|remove|hide) the (?:status )?badge\b/i,
      /\b(add|bring back) the (?:status )?badge\b/i,
    ),
    cards: asList(source) ? false : asCards(source) ? true : (previous?.cards ?? false),
    imagePlaceholder: applyBool(
      previous?.imagePlaceholder ?? false,
      source,
      /\b(image|photo|picture|thumbnail)\b/i,
      /\b(remove|drop|hide) the (?:image|photo|picture|thumbnail)\b/i,
    ),
    extraFields: extraFieldsFrom(source, previous?.extraFields, Boolean(previous)),
  }
}

export function revisionNote(previous: Flags | undefined, next: Flags) {
  if (!previous) return "Read the brief and planned the component."
  const changes: string[] = []
  if (previous.scenario !== next.scenario) changes.push(`rebuilt it as a ${next.scenario}`)
  if (previous.domain !== next.domain) changes.push(`moved the subject to ${next.domain}`)
  if (previous.tone !== next.tone) changes.push(`shifted the tone to ${next.tone}`)
  if (previous.density !== next.density) changes.push(`set the density to ${next.density}`)
  if (previous.hideSecondary !== next.hideSecondary) {
    changes.push(next.hideSecondary ? "dropped the secondary action" : "brought the secondary action back")
  }
  if (!previous.shortTitle && next.shortTitle) changes.push("shortened the title")
  if (!previous.hideMarketing && next.hideMarketing) changes.push("removed the marketing checkbox")
  if (!previous.hideBadge && next.hideBadge) changes.push("removed the status badge")
  if (!previous.cards && next.cards) changes.push("showed each record as a card")
  if (previous.cards && !next.cards) changes.push("returned the records to rows")
  if (!previous.imagePlaceholder && next.imagePlaceholder) changes.push("added an image placeholder")
  if (previous.imagePlaceholder && !next.imagePlaceholder) changes.push("removed the image placeholder")
  const before = new Set(previous.extraFields.map((field) => field.label))
  const after = new Set(next.extraFields.map((field) => field.label))
  for (const label of after) {
    if (!before.has(label)) changes.push(`added a ${label.toLowerCase()} field`)
  }
  for (const label of before) {
    if (!after.has(label)) changes.push(`removed the ${label.toLowerCase()} field`)
  }
  if (!changes.length) changes.push("kept the structure and read the brief again")
  const sentence = changes.join(", ")
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + "."
}
