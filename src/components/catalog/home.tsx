"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowRight, ArrowUpRight, Boxes, Clock3, Component, FileText, FolderGit2, Layers, Plug, Sparkles } from "lucide-react"
import { api, type WorkspaceData } from "@/lib/catalog"
import { DiscoveryFilm } from "./discovery-film"
import { entryUrl } from "./nav"

const metrics = [
  { name: "Design systems", key: "systems", Icon: Layers, href: "/library?type=system" },
  { name: "Components", key: "components", Icon: Component, href: "/library?type=component" },
  { name: "Pages", key: "pages", Icon: FileText, href: "/library?type=page" },
  { name: "Source references", key: "imported", Icon: FolderGit2, href: "/insights" },
] as const
const actions = [
  { name: "Review a scan", detail: "Inspect exports and usage", Icon: FolderGit2, href: "/sources" },
  { name: "Create a system", detail: "Define tokens and themes", Icon: Sparkles, href: "/studio?kind=system" },
  { name: "Connect an AI agent", detail: "Set up MCP access", Icon: Plug, href: "/integrations" },
]
const surface = "min-w-0 rounded-2xl border border-white/10 bg-[#111115]"

export function CatalogHome({ insights = false }: { insights?: boolean }) {
  const [data, setData] = useState<WorkspaceData>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    api.workspace().then(value => {
      if (active) { setData(value); setError(false) }
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [attempt])

  return (
    <main className="mx-auto grid max-w-[1360px] gap-6 px-4 py-7 sm:px-8 lg:py-9">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[32px] font-medium tracking-[-.045em]">{insights ? "Insights" : "Overview"}</h1>
        <Link href={insights ? "/sources" : "/studio"} className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm hover:bg-white/10">
          {insights ? <FolderGit2 size={16}/> : <Sparkles size={16} className="text-violet-300"/>}
          {insights ? "Review sources" : "Open Studio"}
        </Link>
      </div>
      {!insights && <section className="relative isolate overflow-hidden rounded-2xl border border-violet-300/20 bg-linear-to-r from-[#201b40] via-[#131029] to-[#090914] px-6 py-8 sm:px-9 sm:py-10">
        <DiscoveryFilm compact />
        <p className="mb-3 flex items-center gap-2 font-mono text-[11px] tracking-[.14em] text-violet-200 uppercase"><Boxes size={15}/>Component discovery</p>
        <h2 className="max-w-[16em] text-3xl leading-tight font-medium tracking-[-.04em] lg:text-4xl">Explore your <em className="font-heading font-normal text-violet-200">codebase.</em></h2>
        <p className="mt-3 max-w-[400px] text-sm leading-6 text-zinc-300 sm:w-[55%]">Open a local scan to see which components you have, where they’re used, and what to add to your library.</p>
        <Link href="/sources" className="group mt-6 inline-flex items-center gap-3 rounded-lg bg-violet-200 px-4 py-2.5 text-sm font-medium text-violet-950 transition-colors hover:bg-violet-100">Open Sources <ArrowRight size={16} className="motion-safe:transition-transform motion-safe:group-hover:translate-x-1"/></Link>
      </section>}
      {error && <p role="alert" className="text-sm text-rose-300">Could not refresh workspace data. <button className="underline" onClick={() => setAttempt(n => n+1)}>Retry</button></p>}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map(({key,name,Icon,href},i) => (
          <Link key={key} href={href} style={{animationDelay: i*55+"ms"}} className={surface+" group px-4 py-4 transition-colors hover:border-violet-300/40 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 sm:px-5"}>
            <span className="flex items-center gap-2 text-xs text-zinc-400 sm:text-sm"><Icon className="size-4 shrink-0 text-violet-300"/>{name}
              <ArrowUpRight className="ml-auto hidden size-4 opacity-0 group-hover:opacity-100 sm:block"/></span>
            <strong className="mt-2 block text-3xl font-medium tracking-tight tabular-nums">{data ? data.counts[key].toLocaleString() : "—"}</strong>
          </Link>
        ))}
      </div>
      {insights ? <section className={surface+" p-6"}>
        <h2 className="text-lg font-medium">JSX usage by component</h2>
        <p className="mt-2 mb-6 text-sm text-zinc-400">Top ten imported references by static JSX usage at scan time. Counts can come from different scans.</p>
        {data && !data.usage.length && <Link href="/sources" className="text-sm text-violet-200">Import references to see usage →</Link>}
        {data?.usage.map(c => (
          <Link key={c.id} href={`/systems/${c.systemId}/records/${c.id}`} className="grid grid-cols-[38%_1fr_3em] items-center gap-3 border-t border-white/10 py-4 text-sm hover:text-violet-200">
            <span className="truncate">{c.name} <span className="text-xs text-zinc-400">{c.systemName}</span></span>
            <span className="h-2 rounded-full bg-white/5"><span className="block h-full rounded-full bg-linear-to-r from-violet-500 to-violet-200" style={{width: (100*c.uses/Math.max(1,data.usage[0].uses))+"%"}}/></span>
            <span className="text-right font-mono">{c.uses}</span>
          </Link>
        ))}
      </section> : <div className="grid items-start gap-5 lg:grid-cols-[1.7fr_1fr]">
        <section className={surface}>
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <h2 className="flex items-center gap-2 font-medium"><Clock3 size={16} className="text-zinc-400"/>Recently updated</h2>
            <Link className="text-xs text-violet-200 hover:underline" href="/library">View library</Link>
          </div>
          {!data && !error && <p role="status" className="p-6 text-sm text-zinc-400">Loading library…</p>}
          {data && !data.recent.length && <div className="grid justify-items-center gap-2 px-5 py-10 text-center">
            <Layers className="mb-2 text-violet-300"/><p className="text-sm font-medium">Your library is empty</p>
            <p className="text-sm text-zinc-400">Import a scan or create your first design system.</p>
            <Link href="/studio?kind=system" className="mt-2 text-sm text-violet-200 hover:underline">Create a design system →</Link>
          </div>}
          {data?.recent.map(item => {
            const Icon = item.kind === "system" ? Layers : item.kind === "page" ? FileText : Component
            return <Link href={entryUrl(item)} key={entryUrl(item)} className="flex items-center gap-3 border-b border-white/5 px-5 py-3 last:border-none hover:bg-white/4">
              <Icon className="size-4 shrink-0 text-violet-300"/>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm">{item.name}</span><span className="block truncate text-xs text-zinc-400">{item.kind === "system" ? "Design system" : item.systemName+" · "+item.kind}</span></span>
              <time dateTime={item.updatedAt} className="text-xs text-zinc-400">{new Date(item.updatedAt).toLocaleDateString()}</time>
            </Link>
          })}
        </section>
        <section className={surface+" px-5"}>
          <h2 className="py-4 font-medium">Quick actions</h2>
          {actions.map(({name, detail, Icon, href}) => <Link className="group flex items-center gap-3 border-t border-white/10 py-3" key={href} href={href}>
            <Icon size={17} className="shrink-0 text-violet-300"/><span className="flex-1 text-sm group-hover:text-violet-200">{name}<span className="mt-1 block text-xs text-zinc-400">{detail}</span></span>
            <ArrowUpRight size={15} className="text-zinc-500 group-hover:text-white"/>
          </Link>)}
        </section>
      </div>}
    </main>
  )
}
