import { badgeClass } from "./styles"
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

  if (node.kind === "board") {
    return `${indent}null`
  }

  if (node.kind === "input") {
    const type = node.type === "email" || node.type === "tel" ? node.type : "text"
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

function emitBoard(name: string, views: Record<ViewName, Node>) {
  const board = views.default
  if (board.kind !== "board") return ""
  const empty = views.empty.kind === "board" ? views.empty : board
  const projects = board.projects.map((project) => ({
    name: project.name,
    meta: project.meta,
    status: project.status,
    badgeClass: badgeClass(project.kind),
  }))
  const data = JSON.stringify(projects, null, 2).replace(/\n/g, "\n  ")

  return `"use client"

import { useMemo, useState } from "react"

type ${name}View = "default" | "empty" | "loading" | "error"

type Project = {
  name: string
  meta: string
  status: string
  badgeClass: string
}

const PROJECTS: Project[] = ${data}

export function ${name}({ view = "default" }: { view?: ${name}View }) {
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("All")
  const [layout, setLayout] = useState<"list" | "grid">("${board.initialLayout}")
  const imagePlaceholder = ${board.imagePlaceholder ? "true" : "false"}
  const source = view === "empty" ? [] : PROJECTS
  const statuses = ${JSON.stringify(board.statuses)}
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return source.filter((project) => {
      if (status !== "All" && project.status !== status) return false
      if (!needle) return true
      return \`\${project.name} \${project.meta}\`.toLowerCase().includes(needle)
    })
  }, [source, query, status])

  if (view === "loading") {
    return (
${emit(views.loading, 3)}
    )
  }

  if (view === "error") {
    return (
${emit(views.error, 3)}
    )
  }

  const filteredEmpty = source.length > 0 && shown.length === 0

  return (
    <section className="${board.className}" aria-label={${JSON.stringify(board.title)}}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-stone-600">{${JSON.stringify(board.eyebrow)}}</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-stone-950">{${JSON.stringify(board.title)}}</h2>
        </div>
        <button type="button" className="${board.primaryClass}">{${JSON.stringify(board.primary)}}</button>
      </div>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-700">{${JSON.stringify(board.lede)}}</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1">
          <span className="text-sm font-medium text-stone-800">{${JSON.stringify(board.searchLabel)}}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="${board.inputClass}"
            placeholder={${JSON.stringify(board.searchPlaceholder)}}
          />
        </label>
        <div className="flex shrink-0 rounded-lg bg-stone-100 p-1" role="group" aria-label="Layout">
          {(["list", "grid"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={layout === option}
              className={layout === option ? "${board.activeChipClass}" : "${board.idleChipClass}"}
              onClick={() => setLayout(option)}
            >
              {option === "list" ? "List" : "Grid"}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {statuses.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={status === option}
            className={status === option ? "${board.activeChipClass}" : "${board.idleChipClass}"}
            onClick={() => setStatus(option)}
          >
            {option}
          </button>
        ))}
      </div>
      {source.length === 0 ? (
        <div className="mt-6 rounded-xl bg-stone-50 px-4 py-8 text-center">
          <p className="font-semibold tracking-tight text-stone-950">{${JSON.stringify(empty.emptyTitle)}}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-stone-700">{${JSON.stringify(empty.emptyBody)}}</p>
        </div>
      ) : filteredEmpty ? (
        <div className="mt-6 rounded-xl bg-stone-50 px-4 py-8 text-center">
          <p className="font-semibold tracking-tight text-stone-950">No projects match</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-stone-700">Nothing in this workspace matches that search and status.</p>
          <button type="button" className="${board.secondaryClass} mt-4" onClick={() => { setQuery(""); setStatus("All") }}>Clear</button>
        </div>
      ) : layout === "list" ? (
        <ul className="mt-2 divide-y divide-stone-200">
          {shown.map((project) => (
            <li key={project.name + project.status} className="flex min-w-0 items-center gap-3 py-3">
              {imagePlaceholder ? <div role="img" aria-label="Image placeholder" className="grid h-12 w-16 shrink-0 place-items-center rounded-md bg-stone-200 text-[11px] font-medium text-stone-600">Image</div> : null}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-stone-950">{project.name}</p>
                <p className="truncate text-sm text-stone-600">{project.meta}</p>
              </div>
              <span className={project.badgeClass}>{project.status}</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 @min-[520px]:grid-cols-2">
          {shown.map((project) => (
            <li key={project.name + project.status} className="min-w-0 overflow-hidden rounded-xl bg-stone-50 ring-1 ring-stone-200">
              {imagePlaceholder ? <div role="img" aria-label="Image placeholder" className="grid aspect-[16/10] place-items-center bg-stone-200 text-xs font-medium text-stone-600">Image</div> : null}
              <div className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-medium text-stone-950">{project.name}</p>
                  <span className={project.badgeClass}>{project.status}</span>
                </div>
                <p className="mt-1 text-sm text-stone-600">{project.meta}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
`
}

export function emitSource(name: string, views: Record<ViewName, Node>) {
  if (views.default.kind === "board") return emitBoard(name, views)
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
