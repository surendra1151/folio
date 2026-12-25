"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Clock3, History, Monitor, RefreshCw, ShieldCheck, Smartphone } from "lucide-react"
import { api, type AccountSecurity } from "@/lib/catalog"

const panel = "rounded-2xl border border-white/10 bg-[#101014]"
const button = "rounded-lg border border-white/15 px-3 py-2 text-xs font-medium hover:bg-white/5 disabled:opacity-50"
const date = (timestamp: number) => new Date(timestamp * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

export default function SecurityPage() {
  const [data, setData] = useState<AccountSecurity>()
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState("")
  const confirm = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    let open = true
    api.security().then(result => { if (open) setData(result) })
      .catch(e => { if (open) setError(e.message) })
    return () => { open = false }
  }, [])

  function ask(id: string) {
    setTarget(id)
    confirm.current?.showModal()
  }

  async function update(action: "refresh" | "more" | "revoke") {
    setBusy(true)
    setNotice("")
    setError("")
    try {
      if (action === "revoke") {
        confirm.current?.close()
        await api.endSessions(target)
        if (target === "all") {
          sessionStorage.removeItem("folio.workspace")
          location.replace("/login")
          return
        }
        setNotice(target === "others" ? "Signed out all other sessions." : "Session signed out.")
      }
      const before = action === "more" ? data?.events.at(-1)?.id : undefined
      const next = await api.security(before)
      setData(before && data ? { ...next, events: [...data.events, ...next.events] } : next)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not refresh security information.")
    } finally { setBusy(false) }
  }

  const selected = data?.sessions.find(s => s.id === target)
  const title = target === "all" ? "Sign out everywhere" : target === "others" ? "Sign out other sessions" : "Sign out this device"
  return <main className="mx-auto max-w-3xl space-y-6 px-5 py-10 text-sm sm:py-12">
    <header className="flex items-center justify-between gap-3">
      <div>
        <p className="mb-2 flex items-center gap-2 text-xs font-medium text-violet-300"><ShieldCheck size={16}/> Account security</p>
        <h1 className="text-3xl font-semibold tracking-tight">Devices and sessions</h1>
      </div>
      <button disabled={busy} className={button+" flex items-center gap-2"} onClick={() => void update("refresh")}>
        <RefreshCw size={14} aria-hidden className={busy ? "animate-spin" : ""}/> Refresh
      </button>
    </header>
    <p className="leading-6 text-zinc-400">These browser sessions cover all your workspaces. Device names are estimates. Manage MCP access separately in <Link className="text-violet-200 underline" href="/integrations">Integrations</Link>.</p>
    {notice && <p role="status" className="text-emerald-300">{notice}</p>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {!data && !error && <p role="status">Loading sessions…</p>}
    {data && <>
      <section className={panel}>
        <h2 className="flex items-center justify-between p-5 font-semibold">Active sessions <span className="rounded-full bg-white/5 px-2.5 py-1 text-xs">{data.sessions.length}</span></h2>
        {data.sessions.map(session => {
          const Icon = /Android|iPhone|iPad/.test(session.device) ? Smartphone : Monitor
          return <div key={session.id} className="flex flex-wrap items-start gap-4 border-t border-white/10 p-5">
            <div className="rounded-xl bg-violet-400/10 p-3 text-violet-200"><Icon size={20}/></div>
            <div className="min-w-48 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-medium">{session.device}
                {session.current && <span className="rounded-full bg-emerald-400/10 px-2 py-1 text-xs text-emerald-300">This session</span>}
              </div>
              <p className="text-xs leading-5 text-zinc-400">{session.method} · Signed in {date(session.started)}</p>
              <p className="text-xs leading-5 text-zinc-400">Last active {date(session.lastSeen)}</p>
              <p className="flex items-center gap-1.5 text-xs leading-5 text-zinc-400"><Clock3 size={13}/> Expires by {date(session.expires)} if idle</p>
            </div>
            {!session.current && <button className={button} disabled={busy} onClick={() => ask(session.id)}>Sign out</button>}
          </div>
        })}
        <div className="flex flex-wrap gap-3 border-t border-white/10 p-5">
          {data.sessions.length > 1 && <button className={button} disabled={busy} onClick={() => ask("others")}>Sign out other sessions</button>}
          <button className={button+" text-rose-300"} disabled={busy} onClick={() => ask("all")}>Sign out everywhere</button>
        </div>
      </section>
      <section className={panel}>
        <h2 className="flex items-center gap-2 p-5 font-semibold"><History size={17} className="text-violet-300"/> Security history</h2>
        <ol>{data.events.map(entry => <li key={entry.id} className="flex flex-wrap justify-between gap-2 border-t border-white/10 px-5 py-4">
          <div><p className={/failed/.test(entry.event) ? "text-amber-300" : ""}>{entry.event}</p>
            {entry.device && <p className="mt-1 text-xs text-zinc-400">{entry.device}</p>}
          </div>
          <time dateTime={entry.occurred} className="text-xs text-zinc-400">{date(Date.parse(entry.occurred)/1000)}</time>
        </li>)}</ol>
        {data.more && <button className={button+" m-5"} disabled={busy} onClick={() => void update("more")}>Show older events</button>}
      </section>
    </>}
    <dialog ref={confirm} aria-labelledby="session-question" className="m-auto w-[min(92vw,420px)] space-y-4 rounded-2xl border border-white/15 bg-zinc-900 p-6 text-white backdrop:bg-black/70">
      <h2 id="session-question" className="text-lg font-semibold">{title}?</h2>
      <p className="leading-6 text-zinc-400">{selected ? selected.device+" will need to sign in again." : target === "all" ? "You’ll need to sign in again on every device, including this one." : "Only this browser session will stay signed in."} Unsaved work may be lost.</p>
      <div className="flex justify-end gap-4">
        <button onClick={() => confirm.current?.close()}>Cancel</button>
        <button className="rounded-lg bg-rose-200 px-4 py-2 font-medium text-zinc-950" onClick={() => void update("revoke")}>{title}</button>
      </div>
    </dialog>
  </main>
}
