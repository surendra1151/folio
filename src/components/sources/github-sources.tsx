"use client"

import { useEffect, useState } from "react"
import { GitBranch, RefreshCw } from "lucide-react"
import Link from "next/link"
import { api, type GitHubStatus } from "@/lib/catalog"

const button = "rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50"
const field = "min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm"

export function GitHubSources({ load }: {load: (scan: string, label: string) => void}) {
  const [data, setData] = useState<GitHubStatus>()
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    api.github().then(status => {
      if (!alive) return
      setData(status)
      const result = new URLSearchParams(location.search).get("github")
      if (result === "connected") setMessage("Connected. Sync the repository to review its latest scans.")
      if (result === "failed") setError("Connection failed. Check the repository name, GitHub administrator access and App installation.")
      if (result) history.replaceState(null, "", "/sources#github")
    }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [])
  async function perform(task: () => Promise<string>) {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const text = await task()
      if (text) {
        setMessage(text)
        setData(await api.github())
      }
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <section id="github" className="mb-6 space-y-4 rounded-2xl border border-white/10 bg-[#101014] p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-medium"><GitBranch className="size-5 text-violet-300"/> GitHub repositories</h2>
      <Link className="text-sm text-violet-200" href="/migrations">Migration history →</Link>
    </div>
    {data && !data.enabled && <p className="text-sm text-amber-200">Workspace imports are paused.</p>}
    {data?.admin && !data.ready && <details className="text-sm text-zinc-400">
      <summary className="cursor-pointer text-violet-200">GitHub App setup required</summary>
      <p className="mt-3">Register a GitHub App with read-only Actions access. Configure the server using docs/github-app.md, then install the App on selected repositories.</p>
      <p className="mt-2 break-all">Callback URL · <code>{data.callback}</code></p>
    </details>}
    {data?.ready && data.admin && data.enabled && <>
      <p className="text-sm text-zinc-400"><a href={"https://github.com/apps/" + data.slug + "/installations/new"} target="_blank" rel="noreferrer" className="text-violet-200">Install the App ↗</a> on selected repositories first. Connect as a repository admin. Reports, scan metadata and any included source code are visible to this workspace.</p>
      <form className="flex flex-wrap gap-3" onSubmit={event => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        void perform(async () => {
          const {url} = await api.githubConnect(String(fields.get("repo")), String(fields.get("branch")))
          location.assign(url)
          return ""
        })
      }}>
        <input className={field} name="repo" aria-label="Repository" placeholder="owner/repository" required />
        <input className={field} name="branch" aria-label="Branch" placeholder="All branches (optional)" />
        <button disabled={busy} className="rounded-lg bg-violet-200 px-4 py-2 text-sm font-medium text-violet-950">Connect GitHub</button>
      </form>
    </>}
    {data && !data.admin && !data.sources.length && <p className="text-sm text-zinc-400">Ask a workspace administrator to connect a repository.</p>}
    {!!data?.sources.length && <p className="text-xs text-zinc-400">{data.webhooks ?
      "Webhook receiver enabled. Sync now can recover missed runs." : data.polling ? "Automatic sync every five minutes. Refresh to see new scans." : "Manual sync · Configure a workflow_run webhook for automatic imports."}</p>}
    {data?.sources.map(source => <div key={source.id} className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-4">
      <div className="min-w-0 grow break-all text-sm">{source.repo} · {source.branch || "All branches"}
        <p className="mt-1 text-xs text-zinc-400">{source.synced ? "Last import " + new Date(source.synced).toLocaleString() : "Awaiting first sync"}</p>
      </div>
      {source.lastRun && <button className={button} disabled={busy} onClick={() => perform(async () => {
        load((await api.githubInventory(source.id)).scan, source.repo + " · " + source.lastRun)
        return "Scan opened below. Choose which items to import."
      })}>Review scan</button>}
      {data.admin && <>
        <button className={button} disabled={busy || !data.enabled || !data.ready} onClick={() => perform(async () => {
          const result = await api.githubSync(source.id)
          return result.imported + " new reports imported from the latest 10 successful workflow runs."
        })}><RefreshCw className="mr-2 inline size-4"/>Sync now</button>
        <button className={button} disabled={busy} onClick={() => {
          if (confirm("Disconnect this repository? Imported history will remain. Manage the App installation separately on GitHub.")) void perform(async () => {
            await api.githubDisconnect(source.id)
            return "Repository disconnected."
          })
        }}>Disconnect</button>
      </>}
    </div>)}
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    {(message || busy) && <p role="status" className="text-sm text-violet-200">{busy ? "Working…" : message}</p>}
  </section>
}
