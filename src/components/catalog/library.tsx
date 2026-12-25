"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowUpRight, Code2, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { LivePreview } from "@/components/catalog/live-preview"
import { SystemPreview } from "@/components/catalog/system-preview"
import { api, labelFor, libraries, styling, type RecordItem, type System, type Tokens } from "@/lib/catalog"


const fallbackTokens: Tokens = {
  canvas: "#0b0d12",
  surface: "#141821",
  ink: "#f3f4f6",
  muted: "#9ca3af",
  accent: "#6366f1",
  accentInk: "#ffffff",
  line: "#232938",
  radius: "10px",
  space: "4px",
  font: "Geist",
  headingFont: "Geist",
}

function shortDate(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso))
}

export function LibraryView() {
  const router = useRouter()
  const pathname = usePathname()
  const [systems, setSystems] = useState<System[] | null>(null)
  const [records, setRecords] = useState<RecordItem[] | null>(null)
  const type = useSearchParams().get("type")
  const filter = type === "system" || type === "component" || type === "page" ? type : "all"
  const [query, setQuery] = useState("")
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    if (pathname !== "/library") return
    let active = true
    Promise.all([api.systems(), api.allRecords()])
      .then(([nextSystems, nextRecords]) => {
        if (!active) return
        setSystems(nextSystems)
        setRecords(nextRecords)
      })
      .catch((cause) => {
        if (!active) return
        if (cause instanceof Error && cause.message === "Sign in.") {
          router.replace("/login")
          return
        }
        setSystems([])
        setRecords([])
        setError(cause instanceof Error ? cause.message : "Could not load library.")
      })
    return () => {
      active = false
    }
  }, [router, pathname])

  const needle = query.trim().toLowerCase()

  const filteredSystems = useMemo(() => {
    if (!systems) return []
    if (filter !== "all" && filter !== "system") return []
    if (!needle) return systems
    return systems.filter(
      (s) =>
        s.name.toLowerCase().includes(needle) ||
        s.library.toLowerCase().includes(needle) ||
        s.styling.toLowerCase().includes(needle),
    )
  }, [systems, filter, needle])

  const filteredRecords = useMemo(() => {
    if (!records) return []
    if (filter === "system") return []
    return records.filter((r) => {
      if (filter !== "all" && r.kind !== filter) return false
      if (!needle) return true
      return (
        r.name.toLowerCase().includes(needle) ||
        r.description.toLowerCase().includes(needle) ||
        (r.systemName ?? "").toLowerCase().includes(needle)
      )
    })
  }, [records, filter, needle])

  async function copyPrompt(id: string, prompt: string) {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopiedId(id)
      window.setTimeout(() => setCopiedId(null), 1500)
    } catch {
      setError("Could not copy to clipboard.")
    }
  }

  return (
    <div className="min-h-full bg-[#09090c] text-white">

      <main className="mx-auto max-w-[1440px] px-5 pt-12 pb-20 sm:px-10">
        <div className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-medium tracking-tight">Library</h1>
            <Link href="/checks#shared" className="text-sm text-violet-200 hover:underline">Company releases ↗</Link>
          </div>
          <p className="mt-3 max-w-xl text-sm text-zinc-400">
            Browse saved systems and components or <Link href="/sources" className="text-violet-300 underline underline-offset-4">import a source scan</Link>.
          </p>
        </div>

        <div className="mb-8 flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter library">
            {(
              [
                { id: "all", label: "All" },
                { id: "system", label: "Design Systems" },
                { id: "component", label: "Components" },
                { id: "page", label: "Pages" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => router.replace(item.id === "all" ? "/library" : "/library?type=" + item.id, {scroll: false})}
                className={
                  filter === item.id
                    ? "rounded-full bg-white px-3.5 py-1 text-xs font-medium text-black"
                    : "rounded-full border border-white/10 bg-[#141416] px-3.5 py-1 text-xs text-zinc-400 transition-colors hover:border-white/25 hover:text-white"
                }
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 size-3.5 text-zinc-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="What are you looking for?"
                className="h-8 w-full border-b border-white/15 bg-transparent pr-2 pl-8 text-xs text-white outline-none placeholder:text-zinc-500 focus:border-white/50 sm:w-64"
              />
            </label>
            <Button
              type="button"
              size="xs"
              className="bg-white text-black hover:bg-zinc-200"
              onClick={() => router.push("/studio")}
            >
              + Create
            </Button>
          </div>
        </div>

        {error ? <p className="mb-6 text-sm font-medium text-rose-400" role="alert">{error}</p> : null}

        {systems === null || records === null ? (
          <p className="text-sm text-zinc-500">Opening catalog...</p>
        ) : (
          <div className="grid gap-14">
            {filter === "all" || filter === "system" ? (
              <section className="grid gap-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm font-medium text-zinc-300">
                    Design Systems <span className="ml-1.5 font-mono text-xs text-zinc-500">{filteredSystems.length}</span>
                  </h2>
                  <Link href="/studio?kind=system" className="text-xs text-zinc-400 hover:text-white">
                    + Generate system
                  </Link>
                </div>

                {filteredSystems.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-[#0e0e10] px-6 py-10">
                    <p className="text-lg font-medium text-white">No design systems yet.</p>
                    <p className="mt-1.5 text-sm text-zinc-400">
                      Generate a design system on the Create tab and save it here.
                    </p>
                  </div>
                ) : (
                  <ul className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filteredSystems.map((system) => {
                      const count = (records ?? []).filter((r) => r.systemId === system.id).length
                      return (
                        <li
                          key={system.id}
                          className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0e0e10] transition-colors hover:border-white/25"
                        >
                          <Link href={`/systems/${system.id}`} className="relative block aspect-[4/3] overflow-hidden">
                            <SystemPreview
                              name={system.name}
                              library={labelFor(libraries, system.library)}
                              styling={labelFor(styling, system.styling)}
                              tokens={system.tokens}
                              compact
                            />
                            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/85 via-black/15 to-transparent p-3.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <div className="flex justify-end">
                                <span className="inline-flex size-6 items-center justify-center rounded-full bg-black/70 text-white">
                                  <ArrowUpRight className="size-3.5" />
                                </span>
                              </div>
                              <div className="flex items-end justify-between gap-2">
                                <span className="truncate text-sm font-medium text-white">{system.name}</span>
                                <span className="rounded-full border border-white/20 bg-black/70 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                                  {count} items
                                </span>
                              </div>
                            </div>
                          </Link>
                          <div className="grid gap-2.5 p-3.5">
                            <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                              <span className="truncate">
                                {shortDate(system.updatedAt)} · <span className="text-zinc-300">{system.name}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void copyPrompt(
                                    system.id,
                                    `Use the "${system.name}" design system from Folio (get_system) and reuse its tokens, components, and pages.`,
                                  )
                                }
                                className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
                              >
                                <Code2 className="size-3" />
                                {copiedId === system.id ? "Copied" : "MCP"}
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              <span className="rounded-full border border-white/10 bg-[#18181b] px-2.5 py-0.5 text-[11px] text-zinc-300">
                                system
                              </span>
                              <span className="rounded-full border border-white/10 bg-[#18181b] px-2.5 py-0.5 text-[11px] text-zinc-400">
                                {system.library}
                              </span>
                              <span className="rounded-full border border-white/10 bg-[#18181b] px-2.5 py-0.5 text-[11px] text-zinc-400">
                                {system.styling}
                              </span>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            ) : null}

            {filter !== "system" ? (
              <section className="grid gap-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-sm font-medium text-zinc-300">
                    {filter === "component" ? "Components" : filter === "page" ? "Pages" : "Components & Pages"}{" "}
                    <span className="ml-1.5 font-mono text-xs text-zinc-500">{filteredRecords.length}</span>
                  </h2>
                  <Link href={filter === "page" ? "/studio?kind=page" : "/studio?kind=component"} className="text-xs text-zinc-400 hover:text-white">
                    + Generate {filter === "page" ? "page" : "component"}
                  </Link>
                </div>

                {filteredRecords.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-[#0e0e10] px-6 py-10">
                    <p className="text-lg font-medium text-white">No saved components or pages yet.</p>
                    <p className="mt-1.5 text-sm text-zinc-400">
                      Create a component or page with AI and save it into a design system to reuse across apps.
                    </p>
                  </div>
                ) : (
                  <ul className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filteredRecords.map((item) => (
                      <li
                        key={item.id}
                        className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0e0e10] transition-colors hover:border-white/25"
                      >
                        <Link
                          href={`/systems/${item.systemId}/records/${item.id}`}
                          className="relative block aspect-[4/3] overflow-hidden"
                        >
                          <LivePreview
                            title={item.name}
                            contract={item.contract}
                            tokens={item.systemTokens ?? fallbackTokens}
                            compact
                          />
                          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/85 via-black/15 to-transparent p-3.5 opacity-0 transition-opacity group-hover:opacity-100">
                            <div className="flex justify-end">
                              <span className="inline-flex size-6 items-center justify-center rounded-full bg-black/70 text-white">
                                <ArrowUpRight className="size-3.5" />
                              </span>
                            </div>
                            <div className="flex items-end justify-between gap-2">
                              <span className="truncate text-sm font-medium text-white">{item.name}</span>
                              {item.contract.code ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/70 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                                  &lt;/&gt; Code
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </Link>

                        <div className="grid gap-2.5 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              href={`/systems/${item.systemId}/records/${item.id}`}
                              className="truncate text-sm font-medium text-white hover:underline"
                            >
                              {item.name}
                            </Link>
                            <button
                              type="button"
                              onClick={() =>
                                void copyPrompt(
                                  item.id,
                                  `Reuse the "${item.name}" ${item.kind} from "${item.systemName ?? ""}" in Folio (get_record).`,
                                )
                              }
                              className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
                            >
                              <Code2 className="size-3" />
                              {copiedId === item.id ? "Copied" : "MCP"}
                            </button>
                          </div>
                          <p className="truncate text-xs text-zinc-500">
                            {shortDate(item.updatedAt)} in <span className="text-zinc-300">{item.systemName ?? "System"}</span>
                          </p>

                          <div className="flex flex-wrap gap-1.5">
                            <span className="rounded-full border border-white/10 bg-[#18181b] px-2.5 py-0.5 text-[11px] text-zinc-300">
                              {item.kind}
                            </span>
                            {item.systemLibrary ? (
                              <span className="rounded-full border border-white/10 bg-[#18181b] px-2.5 py-0.5 text-[11px] text-zinc-400">
                                {item.systemLibrary}
                              </span>
                            ) : null}
                            {(item.contract.parts?.slice(0, 2) ?? []).map((part) => (
                              <span
                                key={part.name}
                                className="rounded-full border border-white/10 bg-[#18181b] px-2.5 py-0.5 text-[11px] text-zinc-400"
                              >
                                {part.name.toLowerCase()}
                              </span>
                            ))}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
          </div>
        )}
      </main>
    </div>
  )
}
