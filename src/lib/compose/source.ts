import type { Node, ViewName } from "./types"

function pad(depth: number) {
  return "  ".repeat(depth)
}

function attr(name: string, value: string | undefined) {
  if (!value) return ""
  return ` ${name}="${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

function emit(node: Node, depth: number): string {
  const indent = pad(depth)

  if (node.kind === "text") {
    return `${indent}{${JSON.stringify(node.text)}}`
  }

  if (node.kind === "skeleton") {
    return `${indent}<div className="${node.className}" />`
  }

  if (node.kind === "avatar") {
    return `${indent}<span aria-hidden="true" className="${node.className}">{${JSON.stringify(node.initials)}}</span>`
  }

  if (node.kind === "badge") {
    return `${indent}<span className="${node.className}">{${JSON.stringify(node.text)}}</span>`
  }

  if (node.kind === "button") {
    return `${indent}<button type="button" className="${node.className}">{${JSON.stringify(node.text)}}</button>`
  }

  if (node.kind === "check") {
    const checked = node.checked ? " defaultChecked" : ""
    return [
      `${indent}<label className="${node.className}">`,
      `${pad(depth + 1)}<input type="checkbox"${checked} className="size-4 accent-stone-950" />`,
      `${pad(depth + 1)}{${JSON.stringify(node.label)}}`,
      `${indent}</label>`,
    ].join("\n")
  }

  if (node.kind === "input") {
    const type = node.type === "email" ? "email" : "text"
    const value = node.value ? ` defaultValue={${JSON.stringify(node.value)}}` : ""
    return [
      `${indent}<label className="block">`,
      `${pad(depth + 1)}<span className="${node.labelClassName}">{${JSON.stringify(node.label)}}</span>`,
      `${pad(depth + 1)}<input type="${type}" className="${node.className}" placeholder={${JSON.stringify(node.placeholder)}}${value} />`,
      `${indent}</label>`,
    ].join("\n")
  }

  const aria = [
    node.ariaBusy ? " aria-busy={true}" : "",
    node.ariaLabel
      ? /^[A-Za-z0-9 .]+$/.test(node.ariaLabel)
        ? ` aria-label="${node.ariaLabel}"`
        : ` aria-label={${JSON.stringify(node.ariaLabel)}}`
      : "",
  ].join("")
  const open = `<${node.tag}${attr("className", node.className)}${aria}>`
  const onlyText = node.children.length === 1 && node.children[0]?.kind === "text"
  if (onlyText && node.children[0]?.kind === "text") {
    const single = `${indent}<${node.tag}${attr("className", node.className)}${aria}>{${JSON.stringify(node.children[0].text)}}</${node.tag}>`
    if (single.length < 120) return single
  }

  const inner = node.children.map((child) => emit(child, depth + 1)).join("\n")
  return `${indent}${open}\n${inner}\n${indent}</${node.tag}>`
}

export function emitSource(name: string, views: Record<ViewName, Node>) {
  const block = (view: ViewName, depth: number) => emit(views[view], depth)
  return `type ${name}View = "default" | "empty" | "loading" | "error"

export function ${name}({ view = "default" }: { view?: ${name}View }) {
  if (view === "loading") {
    return (
${block("loading", 3)}
    )
  }

  if (view === "empty") {
    return (
${block("empty", 3)}
    )
  }

  if (view === "error") {
    return (
${block("error", 3)}
    )
  }

  return (
${block("default", 2)}
  )
}
`
}
