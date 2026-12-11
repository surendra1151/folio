"use client"

import { useMemo, useState } from "react"
import { badgeClass } from "@/lib/compose/styles"
import type { Node } from "@/lib/compose"

type BoardNode = Extract<Node, { kind: "board" }>

export function ProjectBoard({ node }: { node: BoardNode }) {
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("All")
  const [layout, setLayout] = useState<"list" | "grid">(node.initialLayout)

  const statuses = node.statuses.length ? node.statuses : ["All"]

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return node.projects.filter((project) => {
      if (status !== "All" && project.status !== status) return false
      if (!needle) return true
      return `${project.name} ${project.meta}`.toLowerCase().includes(needle)
    })
  }, [node.projects, query, status])

  function clear() {
    setQuery("")
    setStatus("All")
  }

  const filteredEmpty = node.projects.length > 0 && shown.length === 0

  return (
    <section className={node.className} aria-label={node.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-stone-600">{node.eyebrow}</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-stone-950">{node.title}</h2>
        </div>
        <button type="button" className={node.primaryClass}>
          {node.primary}
        </button>
      </div>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-700">{node.lede}</p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block min-w-0 flex-1">
          <span className="text-sm font-medium text-stone-800">{node.searchLabel}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={node.inputClass}
            placeholder={node.searchPlaceholder}
          />
        </label>
        <div className="flex shrink-0 rounded-lg bg-stone-100 p-1" role="group" aria-label="Layout">
          {(["list", "grid"] as const).map((option) => {
            const pressed = layout === option
            return (
              <button
                key={option}
                type="button"
                aria-pressed={pressed}
                className={pressed ? node.activeChipClass : node.idleChipClass}
                onClick={() => setLayout(option)}
              >
                {option === "list" ? "List" : "Grid"}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {statuses.map((option) => {
          const pressed = status === option
          return (
            <button
              key={option}
              type="button"
              aria-pressed={pressed}
              className={pressed ? node.activeChipClass : node.idleChipClass}
              onClick={() => setStatus(option)}
            >
              {option}
            </button>
          )
        })}
      </div>

      {node.projects.length === 0 ? (
        <div className="mt-6 rounded-xl bg-stone-50 px-4 py-8 text-center">
          <p className="font-semibold tracking-tight text-stone-950">{node.emptyTitle}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-stone-700">{node.emptyBody}</p>
        </div>
      ) : filteredEmpty ? (
        <div className="mt-6 rounded-xl bg-stone-50 px-4 py-8 text-center">
          <p className="font-semibold tracking-tight text-stone-950">No projects match</p>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-stone-700">
            Nothing in this workspace matches that search and status.
          </p>
          <button type="button" className={`${node.secondaryClass} mt-4`} onClick={clear}>
            Clear
          </button>
        </div>
      ) : layout === "list" ? (
        <ul className="mt-2 divide-y divide-stone-200">
          {shown.map((project) => (
            <li key={`${project.name}-${project.status}`} className="flex min-w-0 items-center gap-3 py-3">
              {node.imagePlaceholder ? (
                <div
                  role="img"
                  aria-label="Image placeholder"
                  className="grid h-12 w-16 shrink-0 place-items-center rounded-md bg-stone-200 text-[11px] font-medium text-stone-600"
                >
                  Image
                </div>
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-stone-950">{project.name}</p>
                <p className="truncate text-sm text-stone-600">{project.meta}</p>
              </div>
              <span className={badgeClass(project.kind)}>{project.status}</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 @min-[520px]:grid-cols-2">
          {shown.map((project) => (
            <li key={`${project.name}-${project.status}`} className="min-w-0 overflow-hidden rounded-xl bg-stone-50 ring-1 ring-stone-200">
              {node.imagePlaceholder ? (
                <div
                  role="img"
                  aria-label="Image placeholder"
                  className="grid aspect-[16/10] place-items-center bg-stone-200 text-xs font-medium text-stone-600"
                >
                  Image
                </div>
              ) : null}
              <div className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 font-medium text-stone-950">{project.name}</p>
                  <span className={badgeClass(project.kind)}>{project.status}</span>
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
