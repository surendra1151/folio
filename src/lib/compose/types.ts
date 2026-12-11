export type Scenario =
  | "card"
  | "form"
  | "list"
  | "dashboard"
  | "pricing"
  | "empty"
  | "dialog"
  | "stats"
  | "banner"

export type Tone = "quiet" | "confident" | "warm"
export type Density = "compact" | "regular" | "generous"
export type ViewName = "default" | "empty" | "loading" | "error"
export type BadgeKind = "neutral" | "warn" | "good" | "bad"
export type DomainId =
  | "billing"
  | "deploy"
  | "support"
  | "team"
  | "design"
  | "reading"
  | "projects"
  | "generic"

export type ButtonIntent = "primary" | "secondary" | "danger"

export type AllowedTag =
  | "div"
  | "article"
  | "section"
  | "ul"
  | "li"
  | "form"
  | "header"
  | "footer"
  | "p"
  | "h2"
  | "h3"
  | "span"
  | "label"
  | "aside"

export type Node =
  | {
      kind: "el"
      tag: AllowedTag
      className?: string
      ariaBusy?: boolean
      ariaLabel?: string
      children: Node[]
    }
  | { kind: "text"; text: string }
  | { kind: "button"; intent: ButtonIntent; className: string; text: string }
  | {
      kind: "input"
      className: string
      label: string
      labelClassName: string
      placeholder: string
      value?: string
      type?: "text" | "email" | "tel"
    }
  | { kind: "check"; className: string; label: string; checked: boolean }
  | { kind: "badge"; className: string; text: string }
  | { kind: "skeleton"; className: string }
  | { kind: "avatar"; className: string; initials: string }
  | {
      kind: "board"
      className: string
      eyebrow: string
      title: string
      lede: string
      primary: string
      primaryClass: string
      secondaryClass: string
      searchLabel: string
      searchPlaceholder: string
      statuses: string[]
      inputClass: string
      idleChipClass: string
      activeChipClass: string
      projects: { name: string; meta: string; status: string; kind: BadgeKind }[]
      emptyTitle: string
      emptyBody: string
      initialLayout: "list" | "grid"
      imagePlaceholder: boolean
    }

export type ExtraField = {
  label: string
  placeholder: string
  value: string
  type?: "text" | "email" | "tel"
}

export type Flags = {
  scenario: Scenario
  tone: Tone
  density: Density
  domain: DomainId
  hideSecondary: boolean
  shortTitle: boolean
  hideMarketing: boolean
  hideBadge: boolean
  cards: boolean
  imagePlaceholder: boolean
  extraFields: ExtraField[]
}

export type Finding = {
  title: string
  detail: string
  level: "pass" | "note" | "warn"
}

export type Facet = {
  id: string
  name: string
  prompt: string
  revisionNote: string
  summary: string
  flags: Flags
  views: Record<ViewName, Node>
  source: string
  anatomy: { part: string; role: string }[]
  critique: Finding[]
  a11y: Finding[]
  model: string
}

export type ComposeInput = {
  prompt: string
  instruction?: string
  tone?: Tone
  density?: Density
  mode: "create" | "revise"
  previous?: Flags
}
