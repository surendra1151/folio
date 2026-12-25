"use client"

import { useWorkspaceAccess } from "../catalog/workspace-access"

import { useRef, useState } from "react"
import { ArrowUpRight, Box, ChevronRight, FileJson, FolderGit2, Layers, Search, Upload } from "lucide-react"
import { readInventory, type Inventory } from "@/lib/inventory"
import { ImportDialog } from "./import-dialog"
import { GitHubSources } from "./github-sources"
import { Signal } from "./signal"
import sample from "./folio-sample.json"

const secondary = "inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-medium transition-colors hover:bg-white/10"
const micro = "text-xs font-medium text-zinc-400"
const panel = "min-w-0 rounded-2xl border border-white/10 bg-[#101014]"
const command = "npm run --silent scan -- ../my-project --json > inventory.json"

export function Sources() {
  const [source, setSource] = useState<{scan: Inventory; file: string; revision: number}>()
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const paste = useRef<HTMLDialogElement>(null)
  const [pasteError, setPasteError] = useState("")
  const scan = source?.scan ?? sample
  function load(raw: string, file: string) {
    const scan = readInventory(raw)
    setSource(previous => ({ scan, file, revision: (previous?.revision ?? 0) + 1 }))
    setError("")
  }

  async function open(file: File) {
    setError("")
    setLoading(true)
    try {
      if (file.size > 16 * 1024 * 1024) throw Error("Scans must be under 16 MB. Try scanning a smaller package.")
      load(await file.text(), file.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to read the scan.")
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="min-h-full text-white">
      <main className="mx-auto max-w-[1300px] px-4 pt-8 pb-16 sm:px-10 sm:pt-11">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-4xl font-medium tracking-[-.05em]">Sources</h1>
            <p className="mt-2 text-sm text-zinc-400">Review detected systems and choose what belongs in your library.</p>
          </div>
          <div className="flex items-center gap-4">
            <button className="text-sm text-zinc-300 hover:text-white" disabled={loading} onClick={() => { setPasteError(""); paste.current?.showModal() }}>Paste JSON</button>
            <label className={secondary+" relative cursor-pointer focus-within:ring-2 focus-within:ring-violet-300"}>
              <Upload size={16}/>{loading ? "Reading…" : "Open scan"}
              <input aria-label="Open scan" type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" accept=".json,application/json" disabled={loading}
                onChange={e => {
                  const file = e.currentTarget.files?.[0]
                  if (file) void open(file)
                  e.currentTarget.value = ""
                }}/>
            </label>
          </div>
          <dialog ref={paste} aria-labelledby="paste-title" className="m-auto w-[min(92vw,540px)] rounded-2xl border border-white/15 bg-[#131318] p-6 text-white backdrop:bg-black/70">
            <form className="grid gap-4" onSubmit={e => {
              e.preventDefault()
              const form = e.currentTarget
              try {
                load(String(new FormData(form).get("report")), "Pasted inventory")
                form.reset()
                paste.current?.close()
              } catch (cause) {
                setPasteError(cause instanceof Error ? cause.message : "Invalid JSON")
              }
            }}>
              <h2 id="paste-title" className="text-xl font-medium">Paste a Folio scan</h2>
              <code className="break-all text-xs text-violet-200 select-all">npm run --silent scan -- ../my-project --json</code>
              <textarea name="report" aria-label="Scan JSON" required maxLength={16000000} rows={8} placeholder="Paste the JSON output here" className="w-full rounded-lg border border-white/15 bg-black/40 p-3 font-mono text-xs"/>
              {pasteError && <p role="alert" className="text-sm text-rose-300">{pasteError}</p>}
              <div className="flex justify-end gap-4 text-sm">
                <button type="button" onClick={() => paste.current?.close()}>Cancel</button>
                <button className={secondary}>Review scan</button>
              </div>
            </form>
          </dialog>
        </header>
        <GitHubSources load={load} />
        {error && <p role="alert" className="mb-4 text-sm text-rose-300">{error} The previous report is still open.</p>}
        <div className="relative isolate overflow-hidden rounded-2xl border border-violet-300/20 bg-[radial-gradient(ellipse_at_75%_80%,#352568_0%,#191631_39%,#111119_82%)] p-6 sm:p-8">
          <Signal />
          <div className="relative md:max-w-[53%]">
            <div className="flex items-center gap-2 text-xs font-medium text-violet-200">
              <FolderGit2 size={16}/>{source ? "Local inventory" : "Sample scan"}
            </div>
            <h2 className="mt-3 truncate text-2xl font-medium tracking-tight" title={source?.file}>{source?.file ?? "Folio / React"}</h2>
            <dl className="mt-6 flex flex-wrap gap-x-7 gap-y-3 sm:gap-x-10">
              {[[scan.sourceFiles,"Source files"], [scan.systems.length, "Systems"], [scan.components.length, "Components"]].map(([n, label]) => (
                <div key={label} className="flex flex-col-reverse gap-1">
                  <dt className="text-xs text-zinc-300">{label}</dt><dd className="text-3xl tracking-tight tabular-nums">{n}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <details className="my-4 text-xs leading-6 text-zinc-400">
          <summary className="cursor-pointer hover:text-white">How to scan your project</summary>
          <p>From Folio’s directory, replace ../my-project with your React project path. Choose Open scan and select inventory.json. Review happens in this tab until you import.</p>
          <code className="block break-all text-violet-200 select-all">{command}</code>
          {source && <button className="underline" onClick={() => { setSource(undefined); setError("") }}>Return to sample</button>}
        </details>
        <Review key={source?.revision ?? 0} scan={scan} />
      </main>
    </div>
  )
}

function Review({scan}: {scan: Inventory}) {
  const { canEdit, plan } = useWorkspaceAccess()
  const batchLimit = plan?.importLimit ?? 0
  const [group, setGroup] = useState(scan.systems.length ? 0 : -1)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(new Set<string>())
  const [focus, setFocus] = useState("")
  const [page, setPage] = useState(0)
  const [importing, setImporting] = useState(false)
  const candidate = scan.systems[group]
  const ids = new Set(candidate?.componentIds)
  const matches = scan.components.filter(c => !candidate || ids.has(c.id))
  const filtered = matches.filter(c => (c.name + " " + c.file).toLowerCase().includes(query.toLowerCase().trim()))
  const rows = filtered.slice(page*25, page*25+25)
  const current = rows.find(c => c.id === focus) ?? rows[0]
  const chosen = matches.filter(c => selected.has(c.id))
  const checked = rows.length > 0 && rows.every(c => selected.has(c.id))
  const issues = scan.warnings.length + scan.unresolved.length
  function toggle(keys: string[], add: boolean) {
    const next = new Set(selected)
    for (const id of keys) {
      if (add) next.add(id)
      else next.delete(id)
    }
    setSelected(next)
  }

  return (
    <section className="motion-safe:animate-in motion-safe:duration-500 motion-safe:fade-in motion-safe:slide-in-from-bottom-2">
      {issues > 0 && <details className="mb-4 max-h-48 overflow-auto rounded-lg bg-amber-300/5 p-3 text-xs leading-6 text-amber-200">
        <summary className="cursor-pointer">{issues} scan issues · coverage may be incomplete</summary>
        {scan.warnings.map((w,i) => <p className="break-all" key={i}>{w.file} — {w.reason}</p>)}
        {scan.unresolved.map((u,i) => <p className="break-all" key={i}>{u.file}:{u.line} — unresolved {u.specifier}</p>)}
      </details>}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-0 items-center gap-2 text-sm text-zinc-300">
          <Layers size={17} className="shrink-0 text-violet-300"/>
          <span className="hidden sm:inline">Design system</span>
          <select aria-label="Design system" className="min-w-0 max-w-[60vw] rounded-lg border border-white/15 bg-[#141419] px-3 py-2 text-white sm:max-w-xs" value={group}
            onChange={e => { setGroup(Number(e.target.value)); setSelected(new Set()); setFocus(""); setQuery(""); setPage(0) }}>
            {scan.systems.map((s,i) => <option key={i} value={i}>{s.name} {s.root === "." ? "" : "· " + s.root} ({s.componentIds.length})</option>)}
            <option value={-1}>All components ({scan.components.length})</option>
          </select>
        </label>
        <div className="flex items-center gap-3">
          {selected.size > 0 && <button className={micro+" hover:text-white"} onClick={() => setSelected(new Set())}>Clear {selected.size}</button>}
          <button className="flex items-center gap-2 rounded-lg bg-violet-200 px-4 py-2.5 text-sm font-medium text-[#191130] transition-colors hover:bg-violet-100 disabled:opacity-45"
            disabled={!plan?.features.imports || !canEdit || (!selected.size && !candidate) || selected.size > batchLimit} onClick={() => setImporting(true)}>
            {!canEdit ? "Editor access required" : !plan?.features.imports ? "Imports paused" : selected.size > batchLimit ? `Select up to ${batchLimit}` : selected.size ? `Import selected (${selected.size})` : "Import system only"}<ArrowUpRight size={16}/>
          </button>
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)]">
        <div className={panel+" overflow-hidden"}>
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <h2 className="font-medium">Components <span className="ml-1 text-sm text-zinc-500">{filtered.length}</span></h2>
            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-zinc-400 focus-within:border-violet-300/60">
              <Search size={15}/><input type="search" aria-label="Search components" placeholder="Search name or file" value={query} onChange={e => { setQuery(e.target.value); setPage(0); setFocus("") }} className="w-40 bg-transparent text-xs text-white outline-none"/>
            </label>
          </div>
          <div className="flex items-center gap-4 border-y border-white/10 bg-white/2 px-5 py-3 text-xs text-zinc-400">
            <input type="checkbox" aria-label="Select visible components" checked={checked} disabled={!rows.length} ref={el => { if (el) el.indeterminate = !checked && rows.some(c => selected.has(c.id)) }}
              onChange={e => toggle(rows.map(c => c.id),e.target.checked)} className="size-4 accent-violet-300"/>
            <span>Component</span><span className="mr-7 ml-auto">JSX uses</span>
          </div>
          {rows.map(c => (
            <div key={c.id} className={`flex items-center gap-4 border-b border-white/6 px-5 transition-colors last:border-b-0 ${current === c ? "bg-violet-400/10" : "hover:bg-white/4"}`}>
              <input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.has(c.id)} onChange={e => toggle([c.id],e.target.checked)} className="size-4 shrink-0 accent-violet-300"/>
              <button onClick={() => setFocus(c.id)} aria-pressed={current === c} className="flex min-w-0 flex-1 items-center gap-3 py-4 text-left">
                <span className="hidden rounded-lg border border-violet-300/15 bg-violet-400/10 p-2 text-violet-200 sm:block"><Box size={16}/></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  <span className="mt-1 block truncate font-mono text-xs text-zinc-400">{c.file}</span>
                </span>
                <span className="font-mono text-sm text-zinc-300">{c.uses.length}</span><ChevronRight size={16} className={current === c ? "text-violet-200" : "text-zinc-600"}/>
              </button>
            </div>
          ))}
          {!rows.length && <p className="p-8 text-sm text-zinc-400">{query ? "No matching components. Try another file or name." : "No exported components detected."}</p>}
          {filtered.length > 25 && <div className="flex items-center justify-between p-4 text-xs">
            <button disabled={!page} className="disabled:opacity-40" onClick={() => setPage(page-1)}>Previous</button>
            {page + 1} / {Math.ceil(filtered.length / 25)}
            <button disabled={(page+1)*25 >= filtered.length} className="disabled:opacity-40" onClick={() => setPage(page+1)}>Next</button>
          </div>}
        </div>
        <aside className="grid min-w-0 gap-4">
          {candidate ? <div className={panel+" p-5"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="break-all font-medium">{candidate.name} <span className={micro}>{candidate.version}</span></h2>
              <span className="rounded-full bg-violet-300/10 px-2.5 py-1 text-xs text-violet-200 first-letter:uppercase">{candidate.confidence} confidence</span>
            </div>
            <p className="mt-2 break-all font-mono text-xs text-zinc-400">{candidate.root === "." ? "Repository root" : candidate.root}</p>
            <ul className="mt-3 grid gap-2 text-sm text-zinc-300">
              {candidate.evidence.map((e,i) => <li key={i} className="flex items-center gap-2 break-all"><span className="size-1.5 shrink-0 rounded-full bg-violet-300"/>{e}</li>)}
            </ul>
            {!!candidate.tokens.length && <details className="mt-4 text-xs text-zinc-400">
              <summary className="cursor-pointer hover:text-white">Inspect CSS properties ({candidate.tokens.length})</summary>
              <p className="mt-2 max-h-32 overflow-auto font-mono leading-6 break-all">{candidate.tokens.join("  ")}</p>
            </details>}
          </div> : <p className={panel+" p-5 text-sm text-zinc-400"}>{scan.systems.length ? "Showing all exports, including components outside suggested systems." : "No system detected. Select individual components to add them to a library."}</p>}
          {current && <div key={current.id} className={panel+" grid gap-3 p-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"}>
            <h2 className="flex items-center gap-2 break-all font-medium"><FileJson size={17} className="shrink-0 text-violet-300"/>{current.name}</h2>
            <p className="font-mono text-xs break-all text-zinc-400">{current.file}:{current.line}</p>
            <details className="text-xs text-zinc-300">
              <summary className="cursor-pointer">Exports ({current.exports.length})</summary>
              {current.exports.map((e,i) => <p key={i} className="mt-2 break-all font-mono">{e.name} · {e.file}</p>)}
            </details>
            <h3 className={micro+" border-t border-white/10 pt-4"}>Usage locations · {current.uses.length}</h3>
            <ul className="max-h-44 space-y-2 overflow-auto font-mono text-xs break-all text-zinc-300">
              {current.uses.slice(0,100).map((u,i) => <li key={i}>{u.file}:{u.line}</li>)}
              {!current.uses.length && <li>No static JSX uses found</li>}
              {current.uses.length > 100 && <li>Showing the first 100 locations</li>}
            </ul>
          </div>}
        </aside>
      </div>
      {plan?.features.imports && canEdit && importing && <ImportDialog candidate={candidate} components={chosen} onClose={done => {
        setImporting(false)
        if (done) setSelected(new Set())
      }}/>}
    </section>
  )
}
