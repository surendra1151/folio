"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { GitPullRequest, ArrowRight } from "lucide-react"
import { api, type MigrationFinding, type MigrationHistory, type MigrationRun } from "@/lib/catalog"

function useReports() {
  const [history, setHistory] = useState<MigrationHistory>()
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    api.migrationHistory().then(data => { if (active) setHistory(data) })
      .catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [])
  return { history, setHistory, error, setError }
}

export function ComparisonSummary() {
  const { history, error } = useReports()
  const latest = history?.runs.find(run => run.added !== null)
  return <Link href="/migrations" className="mb-6 flex items-center gap-4 rounded-xl border border-violet-300/15 bg-violet-300/5 p-4 text-sm hover:border-violet-300/40">
    <GitPullRequest className="size-5 shrink-0 text-violet-200" />
    <div className="min-w-0 grow">
      <p>Advisory PR checks</p>
      <p className="mt-1 break-words text-zinc-400">{error || (latest ?
        "Last imported comparison · " + latest.repository + " · " + latest.revision.slice(0, 8) + " · " + latest.added +
        " new legacy imports" + (latest.warnings ? " · Incomplete scan" : "") :
        history ? "Set up repository checks or import a comparison report in Migrations." : "Loading comparisons…")}</p>
    </div>
    <ArrowRight className="size-4 shrink-0" />
  </Link>
}

function Findings({ run }: { run: MigrationRun }) {
  const [items, setItems] = useState<MigrationFinding[]>()
  const [error, setError] = useState("")
  const [page, setPage] = useState(0)
  const [addedOnly, setAddedOnly] = useState(false)
  useEffect(() => {
    let active = true
    api.findings(run.id).then(rows => { if (active) setItems(rows) })
      .catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [run.id])
  if (error) return <p role="alert">{error}</p>
  if (!items) return <p>Loading findings…</p>
  const rows = addedOnly ? items.filter(i => i.added) : items
  return <div className="space-y-3 border-t border-white/10 pt-4 text-sm">
    {run.rules.map((r, i) => <p key={i} className="break-all font-mono text-xs text-violet-200">
      {r.from} · {r.legacy} → {r.to} · {r.replacement}
    </p>)}
    {run.added !== null && <label className="flex gap-2"><input type="checkbox" checked={addedOnly} onChange={e => {
      setPage(0)
      setAddedOnly(e.target.checked)
    }} />Only new findings</label>}
    {!rows.length && <p className="text-zinc-400">No matching imports in scanned files.</p>}
    {rows.slice(page * 25, page * 25 + 25).map((f, i) => {
      const r = run.rules[f.rule]
      return <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/30 p-3">
        <div className="min-w-0"><p className="break-all font-mono text-xs">{f.file}:{f.line}</p>
          <p className="mt-1 text-zinc-400">{r.legacy} → {r.replacement}</p></div>
        <span className="text-xs text-violet-200">{run.added !== null && f.added && "New · "}{f.patched ? "In patch" : "Outside batch or manual"}</span>
      </div>
    })}
    {rows.length > 25 && <div className="flex justify-between">
      <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      {page + 1} / {Math.ceil(rows.length / 25)}
      <button disabled={(page + 1) * 25 >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </div>
}

export function MigrationRuns() {
  const { history, setHistory, error, setError } = useReports()
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<number>()
  async function upload(file: File) {
    setBusy(true)
    setError("")
    try {
      if (file.size > 4000000) throw Error("Choose a report under 4 MB.")
      const text = await file.text()
      const report = JSON.parse(text)
      if (!report?.rules || !Array.isArray(report.findings)) throw Error("Select report.json from a Folio scan.")
      const result = await api.importReport(text)
      setHistory(result)
      setSelected(result.runs[0].id)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-medium">Repository history</h2>
      {history?.canImport && <label className="cursor-pointer rounded-lg bg-violet-200 px-4 py-2 text-sm font-medium text-violet-950 focus-within:ring-2">
        {busy ? "Importing…" : "Import report.json"}
        <input type="file" accept=".json" className="sr-only" disabled={busy} onChange={e => {
          const file = e.target.files?.[0]
          if (file) void upload(file)
          e.target.value = ""
        }} />
      </label>}
    </div>
    <p className="text-sm text-zinc-400">Last 50 workspace imports from members and GitHub Actions. Patch counts indicate proposed changes.</p>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {!history && !error && <p>Loading reports…</p>}
    {history && !history.canImport && <p>Report imports require editing access and enabled workspace imports.</p>}
    {history?.runs.length === 0 && <p className="rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-zinc-400">No reports yet. Run the scanner and import its report here.</p>}
    {history?.runs.map((run, index, runs) => {
      const previous = runs.slice(index + 1).find(r => r.repository === run.repository &&
        !r.warnings && JSON.stringify(r.rules) === JSON.stringify(run.rules))
      const delta = previous ? run.total - previous.total : 0
      return <article key={run.id} className="space-y-4 rounded-xl border border-white/10 bg-[#101014] p-5">
        <button className="flex w-full flex-wrap justify-between gap-3 text-left" aria-expanded={selected === run.id}
          onClick={() => setSelected(selected === run.id ? undefined : run.id)}>
          <span className="break-all">{run.repository} · {run.revision.slice(0, 8)}
            <span className="mt-1 block text-xs text-zinc-400">{new Date(run.created).toLocaleString()} · {run.files} files</span>
          </span>
          <span className="text-sm text-violet-200">{selected === run.id ? "Hide details" : "Review findings"}</span>
        </button>
        {run.githubRun && <a className="block text-sm text-violet-200 hover:underline" target="_blank" rel="noreferrer"
          href={"https://github.com/" + run.repository + "/actions/runs/" + run.githubRun}>GitHub Actions · Run {run.githubRun} ↗</a>}
        <p className="text-sm">{run.total} legacy imports · {run.patched} in patch
          {run.added !== null && " · " + run.added + " new against base"}
          {!!run.warnings ? <span className="text-amber-300"> · Incomplete scan · {run.warnings} warnings</span> :
            previous && <span className="text-zinc-400"> · {delta > 0 ? "+" : ""}{delta} vs previous complete import with these rules</span>}
        </p>
        {selected === run.id && <Findings run={run} />}
      </article>
    })}
  </section>
}
