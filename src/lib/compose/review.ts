import { contrastRatio, formatRatio } from "./contrast"
import { badgeColors, toneButtonColors } from "./styles"
import type { Copy } from "./copy"
import type { Finding, Flags, Node } from "./types"

function walk(node: Node, visit: (node: Node) => void) {
  visit(node)
  if (node.kind === "el") node.children.forEach((child) => walk(child, visit))
}

function count(node: Node, intent: "primary" | "secondary" | "danger") {
  let total = 0
  walk(node, (item) => {
    if (item.kind === "button" && item.intent === intent) total += 1
    if (item.kind === "board" && intent === "primary" && item.primary.trim()) total += 1
  })
  return total
}

function hasText(node: Node, pattern: RegExp) {
  let found = false
  walk(node, (item) => {
    if (item.kind === "text" && pattern.test(item.text)) found = true
    if (item.kind === "button" && pattern.test(item.text)) found = true
  })
  return found
}

export function anatomyFor(node: Node) {
  const parts: { part: string; role: string }[] = []
  const seen = new Set<string>()
  const add = (part: string, role: string) => {
    if (seen.has(part)) return
    seen.add(part)
    parts.push({ part, role })
  }

  if (node.kind === "board") {
    const parts = [
      { part: "Title", role: "Names the collection. The brief is not the title." },
      { part: "Search", role: "Narrows the projects by name and owner. The label is visible." },
      { part: "Status filter", role: "All, then each status that appears on a project." },
      { part: "View toggle", role: "List and grid show the same projects. One of them is pressed." },
      { part: "Project", role: "Name, who touched it, and a status you can read without the color." },
      { part: "Primary action", role: "The only filled button. The label is a verb." },
    ]
    if (node.imagePlaceholder) {
      parts.splice(4, 0, {
        part: "Image",
        role: "A labeled placeholder. It is not a blank box with no name.",
      })
    }
    return parts
  }

  walk(node, (item) => {
    if (item.kind === "el" && item.tag === "h2") add("Title", "Names the component in text, not in a placeholder.")
    if (item.kind === "badge") add("Status", "A word for the state. Color supports it.")
    if (item.kind === "button" && item.intent === "primary") add("Primary action", "The one filled button. The label is a verb.")
    if (item.kind === "button" && item.intent === "secondary") add("Secondary action", "A quieter path that does not compete.")
    if (item.kind === "button" && item.intent === "danger") add("Destructive action", "Named as a verb, kept off the quiet button.")
    if (item.kind === "input") add("Field", "The label is visible. The placeholder is a hint.")
    if (item.kind === "check") add("Choice", "The checkbox has a name beside it.")
    if (item.kind === "el" && item.tag === "ul") add("Collection", "Rows repeat the same anatomy.")
    if (item.kind === "el" && item.tag === "form") add("Form", "The fields submit as a group.")
  })

  return parts
}

export function critiqueFor(copy: Copy, flags: Flags, node: Node): Finding[] {
  const findings: Finding[] = []
  const primary = count(node, "primary")
  const secondary = count(node, "secondary")

  if (flags.scenario === "dialog" && flags.hideSecondary) {
    findings.push({
      title: "No way back",
      detail: "The destructive action is the only button. Put cancel back before this ships.",
      level: "warn",
    })
  } else if (flags.scenario === "dialog") {
    findings.push({
      title: "Cancel stays quiet",
      detail: "The destructive verb is filled. Cancel does not use the same weight.",
      level: "pass",
    })
  }

  if (flags.scenario === "dashboard") {
    findings.push({
      title: "Search, filter, and both layouts",
      detail: flags.cards
        ? `The records open as cards${flags.imagePlaceholder ? ", each with a labeled image placeholder" : ""}. Search, status, and the list view are still there.`
        : "The same records can be read as a list or a grid. Status is a word, and the search field has a visible label.",
      level: "pass",
    })
    findings.push({
      title: "One filled action",
      detail: `${copy.primary} is the only filled button. The view toggle and the status chips stay quiet.`,
      level: "pass",
    })
  }

  if (flags.scenario !== "pricing" && flags.scenario !== "dialog" && flags.scenario !== "dashboard") {
    if (primary > 1) {
      findings.push({
        title: "More than one filled action",
        detail: "Two primary buttons ask the eye to choose twice. Keep one.",
        level: "warn",
      })
    } else if (primary === 1) {
      findings.push({
        title: "One filled action",
        detail: flags.hideSecondary
          ? "The secondary action is gone. Make sure that path still exists somewhere else in the flow."
          : "The second choice is an outline, so the filled button stays the decision.",
        level: flags.hideSecondary ? "note" : "pass",
      })
    }
  }

  if (flags.scenario === "pricing") {
    findings.push({
      title: "One tier carries the weight",
      detail: "The middle plan is emphasized. The others keep their own action and stay at full contrast.",
      level: "pass",
    })
  }

  if (flags.scenario === "form") {
    findings.push({
      title: "Labels sit above the fields",
      detail: flags.hideMarketing
        ? "The marketing checkbox is gone. What remains is the data the form actually needs."
        : "Placeholder text is a hint. The name of the field is the label.",
      level: "pass",
    })
    if (flags.density === "compact" && copy.fields.length + flags.extraFields.length > 3) {
      findings.push({
        title: "Tight for this many fields",
        detail: "Compact density with a long form makes the labels collide. Regular density will scan better.",
        level: "warn",
      })
    }
  }

  if (flags.scenario === "empty" || flags.scenario === "card") {
    findings.push({
      title: flags.scenario === "empty" ? "The empty state has a next step" : "The figure leads",
      detail: flags.scenario === "empty"
        ? "An empty view that only says nothing happened is a dead end. This one offers the next action."
        : "Status is a word next to the title. The eye lands on the figure, then the verb.",
      level: "pass",
    })
  }

  if (flags.scenario === "list") {
    findings.push({
      title: "Every row can be read without its color",
      detail: "Status is a word at the end of the row. The initials are decorative because the name is in the text.",
      level: "pass",
    })
  }

  if (secondary === 0 && flags.scenario === "banner") {
    findings.push({
      title: "The banner asks for one thing",
      detail: "A notice with two buttons becomes a second page. One action is enough.",
      level: "pass",
    })
  }

  if (flags.density === "compact") {
    findings.push({
      title: "Compact targets",
      detail: "Buttons are 36 pixels tall. Fine beside other compact controls, short of the 44 pixel comfort target.",
      level: "warn",
    })
  }

  if (!findings.length) {
    findings.push({
      title: "Structure holds",
      detail: `The ${flags.scenario} keeps a single reading order for ${copy.domainLabel}.`,
      level: "pass",
    })
  }

  return findings
}

export function accessFor(copy: Copy, flags: Flags, views: { default: Node; loading: Node }): Finding[] {
  const button = toneButtonColors(flags.tone)
  const badge = badgeColors(copy.badgeKind)
  const pairs = [
    { check: "Body text on white", fg: "#44403c", bg: "#ffffff" },
    { check: "Secondary text on white", fg: "#57534e", bg: "#ffffff" },
    { check: "Filled button label", fg: button.fg, bg: button.bg },
    { check: "Status badge", fg: badge.fg, bg: badge.bg },
  ]

  const findings: Finding[] = pairs.map((pair) => {
    const ratio = contrastRatio(pair.fg, pair.bg)
    const pass = ratio >= 4.5
    return {
      title: pair.check,
      detail: `${formatRatio(ratio)}. ${pass ? "Clears the 4.5:1 text threshold." : "Below 4.5:1. Darken the text or lighten the fill."}`,
      level: pass ? "pass" as const : "warn" as const,
    }
  })

  const unlabeled = (() => {
    let missing = false
    walk(views.default, (item) => {
      if (item.kind === "input" && !item.label.trim()) missing = true
      if (item.kind === "button" && !item.text.trim()) missing = true
    })
    return missing
  })()

  findings.push({
    title: "Names on controls",
    detail: unlabeled
      ? "A control is missing its label."
      : flags.scenario === "dashboard"
        ? "Search has a visible label. The filter chips and the view toggle are named, and the filled button is a verb."
        : "Every field has a visible label, and every button has a verb.",
    level: unlabeled ? "warn" : "pass",
  })

  findings.push({
    title: "Loading is named",
    detail: hasText(views.loading, /loading/i)
      ? "The loading view says Loading in text, not only in a pulse."
      : "The loading view is only a skeleton. Add the word Loading.",
    level: hasText(views.loading, /loading/i) ? "pass" : "warn",
  })

  if (flags.scenario === "dialog") {
    findings.push({
      title: "Focus when this opens",
      detail: "This specimen does not trap focus. When you mount it as a real dialog, move focus to the title and return it on close.",
      level: "note",
    })
  }

  if (flags.density === "compact") {
    findings.push({
      title: "Target size",
      detail: "36 pixel buttons. Passable in a dense tool, worth raising to 44 if this is the only control in the region.",
      level: "warn",
    })
  } else {
    findings.push({
      title: "Target size",
      detail: "Primary actions are at least 44 pixels tall.",
      level: "pass",
    })
  }

  return findings
}
