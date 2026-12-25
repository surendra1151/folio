"use client"

import { AuditExport } from "./company-dashboard"
import { useEffect, useState } from "react"
import { api, type AuditEntry, type PlanReview, type Profile } from "@/lib/catalog"

const card = "grid gap-4 rounded-2xl border border-white/10 bg-[#0e0e10] p-5 text-sm"
const secondary = "rounded-lg border border-white/15 px-3 py-1.5 text-xs hover:bg-white/5 disabled:opacity-50"

export function PlanChanges({ profile, onSave }: { profile: Profile; onSave: (profile: Profile) => void }) {
  const [review, setReview] = useState<PlanReview>()
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    api.planReview().then(value => {
      if (active) setReview(value)
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [profile])

  async function refreshStatus() {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const updated = await api.me()
      window.dispatchEvent(new Event("folio:refresh-profile"))
      setExpanded(false)
      onSave(updated)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not refresh plan status.")
    } finally {
      setBusy(false)
    }
  }

  async function change() {
    if (!review) return
    setBusy(true)
    setError("")
    setMessage("")
    try {
      if (review.pending) await api.team("cancel-plan", { requestId: review.pending })
      else await api.team("request-plan", { target: review.target, snapshot: review.snapshot })
      setMessage(review.pending ? "Request cancelled." : "Request submitted for operator review.")
      setExpanded(false)
      setReview(undefined)
      onSave(await api.me())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the plan request.")
    } finally {
      setBusy(false)
    }
  }
  return <section aria-label="Organization plan" className={card}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-medium">Organization plan · {profile.active.organization}</h2>
      <button className={secondary} onClick={refreshStatus} disabled={busy}>Refresh status</button>
    </div>
    {review && <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg">{review.current} → {review.target}</span>
        {review.pending && <span className="rounded-full bg-amber-300/10 px-3 py-1 text-xs text-amber-200">Pending review · {review.pending}</span>}
      </div>
      <p className="text-zinc-400">Applies to {review.workspaces.length} company {review.workspaces.length === 1 ? "workspace" : "workspaces"} after operator approval. Personal libraries stay separate. No payment is taken.</p>
      <button className={secondary + " justify-self-start"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Hide impact" : "Review workspace impact"}
      </button>
      {expanded && <>
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-white/5 p-4 text-xs text-zinc-300 sm:grid-cols-4">
          {[[review.seats,"Seats"],[review.systems ?? "Unlimited","Systems"],[review.imports,"Per import"],[review.ai,"AI requests / month"]].map(([n,label]) =>
            <p key={label}><span className="mb-1 block text-lg font-medium text-white">{n}</span>{label}</p>)}
        </div>
        <p className="text-xs text-zinc-400">Each workspace keeps its data, members and current usage. Seats include active invitations. New activity pauses where a limit is reached.</p>
        <ul className="divide-y divide-white/10">
          {review.workspaces.map(w => <li key={w.id} className="grid gap-1 py-3">
            <strong className="break-words font-medium">{w.name}</strong>
            <span className="text-xs text-zinc-400">{w.seats} {w.seats === 1 ? "seat" : "seats"} · {w.systems} {w.systems === 1 ? "system" : "systems"} · {w.requests} of {w.budget} AI requests under {review.target}</span>
            {w.warnings.map(warning => <span key={warning} className="text-xs text-amber-200">{warning}</span>)}
          </li>)}
        </ul>
        {!review.pending && <button className="justify-self-start rounded-lg bg-violet-200 px-4 py-2 font-medium text-violet-950 disabled:opacity-50" disabled={busy} onClick={change}>
          Request {review.target === "Team" ? "downgrade to Team" : "upgrade to Enterprise"}
        </button>}
      </>}
      {review.pending && <button className={secondary + " justify-self-start"} disabled={busy} onClick={change}>Cancel plan request</button>}
    </>}
    {message && <p role="status" className="text-emerald-300">{message}</p>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </section>
}

export function AuditHistory({ profile }: { profile: Profile }) {
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [page, setPage] = useState<{ profile: Profile; before: number }>()
  const before = page?.profile === profile ? page.before : undefined
  const [more, setMore] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    api.audit(before).then(result => {
      if (!active) return
      setRows(prev => before ? [...prev, ...result.events] : result.events)
      setMore(result.more)
      setError("")
    }).catch(e => { if (active) setError(e.message) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [before, refresh, profile])
  return <section aria-label="Workspace audit log" className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-medium">Workspace audit log</h2>
      <AuditExport scope="workspace" />
      <button className={secondary} disabled={busy} onClick={() => {
        setBusy(true); setPage(undefined); setRefresh(n => n + 1)
      }}>Refresh history</button>
    </div>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {!error && !busy && !rows.length && <p className="text-zinc-400">No administrative changes recorded yet.</p>}
    <ol className="divide-y divide-white/10">
      {rows.map(row => <li key={row.id} className="grid gap-1 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span>{row.event}</span>
          <time className="text-xs text-zinc-400" dateTime={row.created}>{new Date(row.created).toLocaleString()}</time>
        </div>
        <p className="break-words text-xs text-zinc-400">{row.username ? "@"+row.username : row.actor} · {row.detail}</p>
      </li>)}
    </ol>
    {busy && <p role="status">Loading history…</p>}
    {more && <button disabled={busy} className={secondary} onClick={() => {
      setBusy(true); setPage({profile, before: rows[rows.length-1].id})
    }}>Show older events</button>}
  </section>
}
