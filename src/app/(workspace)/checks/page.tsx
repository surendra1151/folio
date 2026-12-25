"use client"

import { ComparisonSummary } from "@/components/catalog/migration-runs"
import Link from "next/link"
import { useEffect, useState } from "react"
import { CheckCheck, PackageOpen, RefreshCw, ShieldCheck } from "lucide-react"
import { api, type Governance, type Release, type Snapshot } from "@/lib/catalog"
import { SystemPreview } from "@/components/catalog/system-preview"

const panel = "rounded-2xl border border-white/10 bg-[#101014] p-5"
const button = "rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm transition hover:bg-white/10 disabled:opacity-40"
const primary = "rounded-lg bg-violet-200 px-4 py-2 text-sm font-medium text-violet-950 transition hover:bg-violet-100 disabled:opacity-40"
const field = "min-w-0 rounded-lg border border-white/15 bg-[#08080b] px-3 py-2 text-sm"
const status = {
  blocked: "text-amber-300", pending: "text-sky-300", approved: "text-teal-300",
  published: "text-emerald-300", rejected: "text-rose-300", revoked: "text-zinc-400",
}

function Inspect({ id, version }: { id: string; version: number }) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function inspect() {
    if (snapshot) return setSnapshot(undefined)
    setBusy(true)
    setError("")
    try { setSnapshot(await api.release(id)) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "folio-" + id + "-v" + version + ".json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <div className="mt-3">
    <button className="text-sm text-violet-200 hover:underline" disabled={busy} onClick={inspect}>
      {busy ? "Loading…" : snapshot ? "Close snapshot" : "Inspect snapshot"}
    </button>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {snapshot && <div className="mt-4 space-y-3">
      <SystemPreview {...snapshot} compact />
      <div className="flex items-center justify-between text-sm">
        {snapshot.records.length} library items
        <button className={button} onClick={download}>Download JSON</button>
      </div>
      {snapshot.records.map(item => <details key={item.id} className="rounded-lg bg-black/30 p-3 text-sm">
        <summary className="cursor-pointer">{item.name} · {item.kind}</summary>
        <p className="my-2 text-zinc-400">{item.description}</p>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(item.contract, null, 2)}</pre>
      </details>)}
    </div>}
  </div>
}

function Version({ release: r, data, act }: {
  release: Release
  data: Exclude<Governance, { personal: true }>
  act: (action: string, id: string, extra?: object) => void
}) {
  return <article className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium">{r.name} <span className="ml-2 font-mono text-sm text-zinc-400">v{r.version}</span></h3>
      <span className={"rounded-full bg-white/5 px-3 py-1 text-xs capitalize " + status[r.state]}>{r.state}</span>
    </div>
    <p className="mt-2 text-xs text-zinc-400">{r.author || "Member"} · {new Date(r.created).toLocaleString()}
      {r.reviewer && " · Reviewed by " + r.reviewer}</p>
    {r.note && <p className="mt-3 text-sm">{r.note}</p>}
    {r.findings.length > 0 && <ul className="mt-3 list-inside list-disc text-sm text-amber-200">
      {r.findings.map((message, i) => <li key={i}>{message}</li>)}
    </ul>}
    <Inspect id={r.id} version={r.version} />
    {r.state === "pending" && (data.admin && !r.mine ?
      <form className="mt-4 flex flex-wrap gap-2" onSubmit={e => {
        e.preventDefault()
        const action = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
        if (action) act(action.value, r.id, { note: new FormData(e.currentTarget).get("note") })
      }}>
        <input className={field + " grow"} name="note" aria-label="Review note" maxLength={500} placeholder="Reason required for rejection" />
        <button className={button} value="reject">Reject</button>
        <button className={primary} value="approve">Approve</button>
      </form> : <p className="mt-3 text-sm text-zinc-400">Waiting for another owner or admin to review.</p>)}
    {r.state === "approved" && data.admin && <form className="mt-4 space-y-3 text-sm" onSubmit={e => {
      e.preventDefault()
      act("publish", r.id, { targets: new FormData(e.currentTarget).getAll("target") })
    }}>
      <p>Share the entire snapshot, including code, with all members of selected workspaces.</p>
      {data.targets.map(t => <label className="flex gap-2" key={t.id}>
        <input type="checkbox" name="target" value={t.id} />{t.name}
      </label>)}
      {data.targets.length ? <button className={primary}>Publish to selected workspaces</button> :
        <p className="text-zinc-400">A second company workspace is needed to publish.</p>}
    </form>}
    {r.state === "published" && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
      Shared with {r.recipients.join(", ")}
      {data.admin && <button className={button} onClick={() => {
        if (confirm("Revoke future access for all recipients? Downloaded copies will remain.")) act("revoke", r.id)
      }}>Revoke access</button>}
    </div>}
  </article>
}

export default function Page() {
  const [data, setData] = useState<Governance>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState("all")
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    api.governance().then(value => {
      if (!active) return
      setData(value)
      if (location.hash === "#shared") requestAnimationFrame(() => document.getElementById("shared")?.scrollIntoView())
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [])
  async function act(action: string, id: string, extra = {}) {
    setError("")
    setBusy(true)
    try {
      setData(action === "refresh" ? await api.governance() : await api.decide(action, id, extra))
      if (action === "submit") setFilter("all")
      setRevision(n => n + 1)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <main className="mx-auto max-w-[1240px] px-5 py-10 sm:px-8">
    <header className="mb-8 flex items-center justify-between gap-4">
      <div>
        <h1 className="text-3xl font-medium tracking-tight">Release governance</h1>
        <p className="mt-2 text-sm text-zinc-400">Check design systems, review versions and share approved releases.</p>
      </div>
      <button aria-label="Refresh releases" disabled={busy} className={button} onClick={() => act("refresh", "")}>
        <RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} />
      </button>
    </header>
    <ComparisonSummary />
    {error && <p className="sticky top-2 z-10 mb-4 rounded-lg bg-rose-950 p-4 text-rose-100" role="alert">{error}</p>}
    {!data && !error && <p>Loading releases…</p>}
    {data?.personal && <section className={panel}>Release reviews and sharing are available in company workspaces.
      <Link className="ml-2 text-violet-200" href="/library">Back to Library →</Link></section>}
    {data && !data.personal && <fieldset key={revision} disabled={busy} className="min-w-0 space-y-6">
      {!data.viewer && <>
        <div className="grid grid-cols-3 gap-3">
          {(["pending", "blocked", "published"] as const).map(key =>
            <button key={key} className={panel + " text-left transition hover:border-violet-300/40 max-sm:p-3"}
              onClick={() => setFilter(filter === key ? "all" : key)} aria-pressed={filter === key}>
              <span className={"text-xs capitalize " + status[key]}>{key}</span>
              <span className="mt-2 block text-3xl">{data.releases.filter(r => r.state === key).length}</span>
            </button>)}
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">
          <section className="min-w-0 space-y-4">
            <form className={panel + " space-y-3"} onSubmit={e => {
              e.preventDefault()
              act("submit", String(new FormData(e.currentTarget).get("system")))
            }}>
              <h2 className="flex items-center gap-2 font-medium"><CheckCheck className="size-5 text-violet-300"/>Submit a version</h2>
              <p className="text-sm text-zinc-400">Freeze current tokens, components and pages for independent review. Fix findings in the Library and submit a new version.</p>
              {data.systems.length ? <div className="flex flex-wrap gap-2">
                <select required name="system" aria-label="Design system" className={field + " flex-1"}>
                  {data.systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <button className={primary}>Check & submit</button>
              </div> : <Link className="text-sm text-violet-200" href="/studio">Create a design system →</Link>}
            </form>
            <div className="flex items-center justify-between">
              <h2>Version history</h2>
              <select className={field} value={filter} aria-label="Filter versions" onChange={e => setFilter(e.target.value)}>
                <option value="all">All statuses</option>
                {Object.keys(status).map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            {data.releases.filter(r => filter === "all" || r.state === filter).map(r =>
              <Version key={r.id} release={r} data={data} act={act} />)}
            {!data.releases.some(r => filter === "all" || r.state === filter) && <p className="py-5 text-sm text-zinc-400">No versions in this view.</p>}
          </section>
          <aside className={panel}>
            <h2 className="flex items-center gap-2 font-medium"><ShieldCheck className="size-5 text-violet-300"/>Release policies</h2>
            <ul className="mt-4 space-y-4 text-sm leading-6 text-zinc-400">
              <li>Each page region must match a saved component by ID and name.</li>
              <li>Names must be unique within each item type.</li>
              <li>Use six-digit hex colors with at least 4.5∶1 contrast for ink on canvas and surface, and accent text on accent.</li>
              <li>A different owner or admin must approve before publication.</li>
            </ul>
          </aside>
        </div>
      </>}
      <section id="shared" className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg"><PackageOpen className="size-5 text-violet-300"/>Shared with this workspace</h2>
        {!data.shared.length && <p className={panel + " text-sm text-zinc-400"}>No shared releases yet.</p>}
        {data.shared.map(r => <article key={r.id} className={panel}>
          <h3>{r.name} · v{r.version}</h3>
          <p className="mt-1 text-sm text-zinc-400">Published by {r.publisher} · Read only</p>
          <Inspect id={r.id} version={r.version} />
        </article>)}
      </section>
    </fieldset>}
  </main>
}
