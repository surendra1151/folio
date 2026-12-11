import type { Copy } from "./copy"
import {
  badgeClass,
  bodyClass,
  buttonClass,
  eyebrow,
  fieldInput,
  fieldLabel,
  metaClass,
  surface,
  titleClass,
  titleSize,
} from "./styles"
import type { ButtonIntent, Flags, Node, ViewName } from "./types"

function el(
  tag: Extract<Node, { kind: "el" }>["tag"],
  className: string | undefined,
  children: Node[],
  extras?: { ariaBusy?: boolean; ariaLabel?: string },
): Node {
  return { kind: "el", tag, className, children, ...extras }
}

function text(value: string): Node {
  return { kind: "text", text: value }
}

function heading(className: string, value: string): Node {
  return el("h2", className, [text(value)])
}

function paragraph(className: string, value: string): Node {
  return el("p", className, [text(value)])
}

function button(flags: Flags, intent: ButtonIntent, label: string): Node {
  return { kind: "button", intent, className: buttonClass(flags.tone, flags.density, intent), text: label }
}

function badge(copy: Copy, flags: Flags): Node | null {
  if (flags.hideBadge) return null
  return { kind: "badge", className: badgeClass(copy.badgeKind), text: copy.badge }
}

function actionRow(copy: Copy, flags: Flags, className = "mt-5 flex flex-wrap items-center gap-2"): Node {
  const children: Node[] = [button(flags, "primary", copy.primary)]
  if (!flags.hideSecondary) children.push(button(flags, "secondary", copy.secondary))
  return el("div", className, children)
}

function shell(
  flags: Flags,
  children: Node[],
  tag: "article" | "section" | "form" | "aside" = "article",
  extra = "max-w-md",
  extras?: { ariaBusy?: boolean; ariaLabel?: string },
) {
  return el(tag, `${surface(flags.density)} ${extra}`, children, extras)
}

function titleText(copy: Copy, flags: Flags) {
  return flags.shortTitle ? copy.shortTitle : copy.title
}

function collectionTitle(copy: Copy, flags: Flags) {
  if (flags.shortTitle) return copy.shortTitle
  const named: Partial<Record<Flags["domain"], string>> = {
    billing: "Invoices",
    deploy: "Deploys",
    support: "Tickets",
    team: "People",
    design: "Components",
    reading: "Reading",
    projects: "Projects",
  }
  return named[flags.domain] ?? copy.shortTitle
}

const idleChip =
  "inline-flex h-8 items-center rounded-full bg-white px-3 text-xs font-medium text-stone-700 ring-1 ring-stone-300"
const activeChip = "inline-flex h-8 items-center rounded-full bg-stone-950 px-3 text-xs font-medium text-stone-50"

function board(copy: Copy, flags: Flags, populated: boolean): Node {
  return {
    kind: "board",
    className: `${surface(flags.density)} max-w-3xl`,
    eyebrow: copy.eyebrow,
    title: collectionTitle(copy, flags),
    lede: flags.cards
      ? `Each record is a card${flags.imagePlaceholder ? " with an image placeholder" : ""}. Search and the status filter stay.`
      : `Search ${copy.domainLabel}, filter by status, and switch between a list and a grid.`,
    primary: copy.primary,
    primaryClass: buttonClass(flags.tone, flags.density, "primary"),
    secondaryClass: buttonClass(flags.tone, flags.density, "secondary"),
    searchLabel: "Search",
    searchPlaceholder: `Search ${copy.domainLabel}`,
    statuses: ["All", ...Array.from(new Set(copy.rows.map((row) => row.status)))],
    inputClass: fieldInput,
    idleChipClass: idleChip,
    activeChipClass: activeChip,
    projects: populated
      ? copy.rows.map((row) => ({
          name: row.title,
          meta: row.meta,
          status: row.status,
          kind: row.kind,
        }))
      : [],
    emptyTitle: copy.emptyTitle,
    emptyBody: copy.emptyBody,
    initialLayout: flags.cards ? "grid" : "list",
    imagePlaceholder: flags.imagePlaceholder,
  }
}

function headerBlock(copy: Copy, flags: Flags, withBadge: Node | null) {
  const identity = el("div", "min-w-0", [
    paragraph(eyebrow, copy.eyebrow),
    heading(`${titleClass} ${titleSize(flags.density)} mt-1`, titleText(copy, flags)),
  ])
  if (!withBadge) return identity
  return el("div", "flex items-start justify-between gap-3", [identity, withBadge])
}

function skeletons(lines: string[]): Node[] {
  return lines.map((className) => ({ kind: "skeleton" as const, className }))
}

function loadingShell(flags: Flags, label: string, width = "max-w-md"): Node {
  return shell(flags, [
    paragraph("text-sm font-medium text-stone-700", "Loading"),
    paragraph("mt-1 text-sm text-stone-600", label),
    ...skeletons([
      "mt-4 h-3 w-24 animate-pulse rounded bg-stone-200",
      "mt-3 h-6 w-40 animate-pulse rounded bg-stone-200",
      "mt-4 h-3 w-full animate-pulse rounded bg-stone-200",
      "mt-2 h-3 w-2/3 animate-pulse rounded bg-stone-200",
    ]),
  ], "article", width, { ariaBusy: true, ariaLabel: "Loading" })
}

function errorShell(copy: Copy, flags: Flags, width = "max-w-md"): Node {
  return shell(flags, [
    paragraph("text-[11px] font-medium uppercase tracking-[0.16em] text-rose-800", "Couldn't load"),
    heading(`${titleClass} ${titleSize(flags.density)} mt-1`, copy.errorTitle),
    paragraph(`${bodyClass} mt-2`, copy.errorBody),
    el("div", "mt-5", [button(flags, "primary", copy.errorAction)]),
  ], "article", width)
}

function emptyShell(copy: Copy, flags: Flags): Node {
  return shell(flags, [
    el("div", "mx-auto grid size-10 place-items-center rounded-full bg-stone-100 text-sm font-medium text-stone-700", [
      text("0"),
    ]),
    heading(`${titleClass} ${titleSize(flags.density)} mt-4`, copy.emptyTitle),
    paragraph(`${bodyClass} mt-2`, copy.emptyBody),
    el("div", "mt-5 flex justify-center", [button(flags, "primary", copy.emptyAction)]),
  ], "article", "max-w-md text-center")
}

function card(copy: Copy, flags: Flags): Node {
  return shell(flags, [
    headerBlock(copy, flags, badge(copy, flags)),
    ...(copy.amount ? [paragraph("mt-4 text-3xl font-semibold tracking-tight text-stone-950", copy.amount)] : []),
    paragraph(`${bodyClass} mt-2`, copy.lede),
    paragraph(`${metaClass} mt-1`, copy.meta),
    actionRow(copy, flags, "mt-5 flex flex-wrap items-center gap-2 border-t border-stone-200 pt-4"),
  ])
}

function listed(labels: string[]) {
  const names = labels.map((label) => label.toLowerCase())
  if (names.length <= 1) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`
}

function form(copy: Copy, flags: Flags, blank: boolean): Node {
  const seen = new Set(copy.fields.map((field) => field.label.toLowerCase()))
  const fields = [
    ...copy.fields,
    ...flags.extraFields.filter((field) => !seen.has(field.label.toLowerCase())),
  ]
  const formCopy =
    flags.domain === "design"
      ? {
          ...copy,
          eyebrow: "Account",
          title: "Join the critique",
          shortTitle: "Join",
          lede: flags.extraFields.length
            ? `${listed(fields.map((field) => field.label)).replace(/^./, (letter) => letter.toUpperCase())}.`
            : "Name, work email, and the role you ship in.",
          primary: "Create account",
          secondary: "Cancel",
          fields,
        }
      : { ...copy, fields }
  const inputs = formCopy.fields.map((field) => ({
    kind: "input" as const,
    className: fieldInput,
    label: field.label,
    labelClassName: fieldLabel,
    placeholder: field.placeholder,
    value: blank ? "" : field.value,
    type: field.type,
  }))
  const children: Node[] = [
    headerBlock(formCopy, flags, null),
    paragraph(`${bodyClass} mt-2`, formCopy.lede),
    el("div", "mt-4 grid gap-3", inputs),
  ]
  if (!flags.hideMarketing) {
    children.push({
      kind: "check",
      className: "mt-4 flex items-center gap-2 text-sm text-stone-700",
      label: formCopy.checkLabel,
      checked: !blank,
    })
  }
  children.push(actionRow(formCopy, flags))
  return shell(flags, children, "form")
}

function list(copy: Copy, flags: Flags): Node {
  const items = copy.rows.map((row) =>
    el("li", "flex min-w-0 items-center gap-3 py-3", [
      { kind: "avatar", className: "grid size-8 shrink-0 place-items-center rounded-full bg-stone-200 text-xs font-medium text-stone-800", initials: row.initials },
      el("div", "min-w-0 flex-1", [
        paragraph("truncate text-sm font-medium text-stone-950", row.title),
        paragraph("truncate text-sm text-stone-600", row.meta),
      ]),
      { kind: "badge", className: badgeClass(row.kind), text: row.status },
    ]),
  )
  return shell(flags, [
    el("div", "min-w-0", [
      paragraph(eyebrow, copy.eyebrow),
      heading(`${titleClass} ${titleSize(flags.density)} mt-1`, `${copy.rows.length} in this list`),
    ]),
    paragraph(`${bodyClass} mt-2`, copy.lede),
    el("ul", "mt-2 divide-y divide-stone-200", items),
    actionRow(copy, flags),
  ], "section", "max-w-lg")
}

function pricing(copy: Copy, flags: Flags): Node {
  const cards = copy.plans.map((plan) => {
    const featured = plan.featured
    const intent: ButtonIntent = featured ? "primary" : "secondary"
    return el(
      "article",
      featured
        ? `${surface(flags.density)} ring-2 ring-stone-950`
        : surface(flags.density),
      [
        el("div", "flex items-center justify-between gap-2", [
          paragraph(eyebrow, plan.name),
          ...(featured ? [{ kind: "badge" as const, className: badgeClass("neutral"), text: "Emphasized" }] : []),
        ]),
        paragraph("mt-3 text-3xl font-semibold tracking-tight text-stone-950", plan.price),
        paragraph(`${metaClass} mt-1`, plan.cadence),
        paragraph(`${bodyClass} mt-3`, plan.detail),
        el("ul", "mt-3 grid gap-1.5", plan.features.map((feature) =>
          el("li", "text-sm text-stone-700", [text(feature)]),
        )),
        el("div", "mt-5", [button(flags, intent, featured ? "Choose this" : "Choose")]),
      ],
    )
  })
  return el("section", "@container w-full min-w-0 max-w-3xl", [
    el("div", "max-w-xl", [
      paragraph(eyebrow, copy.eyebrow),
      heading(`${titleClass} ${titleSize(flags.density)} mt-1`, flags.shortTitle ? copy.shortTitle : `${copy.componentBase} plans`),
      paragraph(`${bodyClass} mt-2`, "One tier is emphasized. The others stay readable."),
    ]),
    el("div", "mt-5 grid grid-cols-1 gap-3 @min-[540px]:grid-cols-3", cards),
  ])
}

function dialog(copy: Copy, flags: Flags): Node {
  const buttons: Node[] = []
  if (!flags.hideSecondary) buttons.push(button(flags, "secondary", copy.cancel))
  buttons.push(button(flags, "danger", copy.confirm))
  return el("div", "w-full min-w-0 max-w-lg rounded-2xl bg-stone-900/50 p-4 sm:p-8", [
    el("div", `${surface(flags.density)} mx-auto max-w-sm shadow-2xl`, [
      paragraph(eyebrow, copy.dialogEyebrow),
      heading(`${titleClass} ${titleSize(flags.density)} mt-1`, copy.dialogTitle),
      paragraph(`${bodyClass} mt-2`, copy.dialogBody),
      el("div", "mt-5 flex flex-wrap justify-end gap-2", buttons),
    ]),
  ])
}

function stats(copy: Copy, flags: Flags): Node {
  const cards = copy.stats.map((stat) =>
    el("article", surface(flags.density), [
      paragraph(eyebrow, stat.label),
      paragraph("mt-2 text-3xl font-semibold tracking-tight text-stone-950", stat.value),
      paragraph(`${metaClass} mt-1`, stat.hint),
    ]),
  )
  return el("section", "@container w-full min-w-0 max-w-3xl", [
    el("div", "max-w-xl", [
      paragraph(eyebrow, copy.eyebrow),
      heading(`${titleClass} ${titleSize(flags.density)} mt-1`, titleText(copy, flags)),
      paragraph(`${bodyClass} mt-2`, copy.lede),
    ]),
    el("div", "mt-5 grid grid-cols-1 gap-3 @min-[480px]:grid-cols-3", cards),
  ])
}

function banner(copy: Copy, flags: Flags): Node {
  const children: Node[] = []
  if (!flags.hideBadge) {
    children.push({ kind: "badge", className: badgeClass(copy.badgeKind), text: copy.badge })
  }
  children.push(el("div", "min-w-0 flex-1", [
    heading("text-sm font-semibold tracking-tight text-stone-950", copy.bannerTitle),
    paragraph(`${bodyClass} mt-1`, copy.bannerBody),
  ]))
  children.push(button(flags, "primary", copy.primary))
  return el("aside", "flex w-full min-w-0 max-w-2xl flex-col items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-stone-900/10 sm:flex-row sm:items-center", children)
}

function defaultView(copy: Copy, flags: Flags): Node {
  switch (flags.scenario) {
    case "form":
      return form(copy, flags, false)
    case "list":
      return list(copy, flags)
    case "dashboard":
      return board(copy, flags, true)
    case "pricing":
      return pricing(copy, flags)
    case "empty":
      return emptyShell(copy, flags)
    case "dialog":
      return dialog(copy, flags)
    case "stats":
      return stats(copy, flags)
    case "banner":
      return banner(copy, flags)
    default:
      return card(copy, flags)
  }
}

function emptyView(copy: Copy, flags: Flags): Node {
  if (flags.scenario === "dashboard") return board(copy, flags, false)
  if (flags.scenario === "form") return form(copy, flags, true)
  if (flags.scenario === "empty") {
    return shell(flags, [
      el("div", "mx-auto grid size-10 place-items-center rounded-full bg-stone-100 text-sm font-medium text-stone-700", [text("0")]),
      heading(`${titleClass} ${titleSize(flags.density)} mt-4`, "Nothing in the archive either"),
      paragraph(`${bodyClass} mt-2`, "Cleared items don't collect in a second list. Start a new one when you're ready."),
      el("div", "mt-5 flex justify-center", [button(flags, "primary", copy.emptyAction)]),
    ], "article", "max-w-md text-center")
  }
  return emptyShell(copy, flags)
}

export function buildViews(copy: Copy, flags: Flags): Record<ViewName, Node> {
  const label = `${copy.domainLabel} is on its way`
  const width = flags.scenario === "dashboard" ? "max-w-3xl" : "max-w-md"
  return {
    default: defaultView(copy, flags),
    empty: emptyView(copy, flags),
    loading: loadingShell(flags, label.charAt(0).toUpperCase() + label.slice(1) + ".", width),
    error: errorShell(copy, flags, width),
  }
}

export function summaryFor(copy: Copy, flags: Flags) {
  const tone = flags.tone === "quiet" ? "Quiet" : flags.tone === "warm" ? "Warm" : "Confident"
  const kind: Record<Flags["scenario"], string> = {
    card: "card",
    form: "form",
    list: "list",
    dashboard: "dashboard",
    pricing: "pricing set",
    empty: "empty state",
    dialog: "dialog",
    stats: "stat group",
    banner: "banner",
  }
  const action = flags.scenario === "dialog"
    ? flags.hideSecondary
      ? "There is no cancel."
      : "Cancel stays quieter than the destructive action."
    : flags.scenario === "dashboard"
      ? flags.cards
        ? `Each record is a card${flags.imagePlaceholder ? " with an image placeholder" : ""}. Search and the status filter stay.`
        : "Search, a status filter, and a list or grid of the same records."
    : flags.scenario === "empty"
      ? "The empty state offers one next step."
      : flags.scenario === "form" && flags.extraFields.length
      ? `Includes ${listed(flags.extraFields.map((field) => field.label))}. ${flags.hideSecondary ? "One action." : "A primary action and a quieter second choice."}`
    : flags.hideSecondary
        ? "One action."
        : "A primary action and a quieter second choice."
  return `${tone}, ${flags.density} ${kind[flags.scenario]} for ${copy.domainLabel}. ${action}`
}
