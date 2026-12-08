export type Scenario =
  | "card"
  | "form"
  | "list"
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
      type?: "text" | "email"
    }
  | { kind: "check"; className: string; label: string; checked: boolean }
  | { kind: "badge"; className: string; text: string }
  | { kind: "skeleton"; className: string }
  | { kind: "avatar"; className: string; initials: string }

export type Flags = {
  scenario: Scenario
  tone: Tone
  density: Density
  domain: DomainId
  hideSecondary: boolean
  shortTitle: boolean
  hideMarketing: boolean
  hideBadge: boolean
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
