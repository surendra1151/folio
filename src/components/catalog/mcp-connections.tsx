"use client"

import { useEffect, useState } from "react"
import { Cable, Copy } from "lucide-react"
import { api } from "@/lib/catalog"
import { useWorkspaceAccess } from "./workspace-access"
import { Permissions, permissions } from "./mcp-permissions"

type Listing = Awaited<ReturnType<typeof api.tokenStatus>>
const date = (time: number) => new Date(time * 1000).toLocaleString()
const panel = "grid gap-4 rounded-2xl border border-white/10 bg-[#0e0e10] p-5 text-sm"
const secondary = "rounded-lg border border-white/15 px-3 py-2 text-xs hover:bg-zinc-800 disabled:opacity-50"

export function McpConnections() {
  const { role, plan } = useWorkspaceAccess()
  const [data, setData] = useState<Listing>()
  const [token, setToken] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const refresh = () => api.tokenStatus().then(setData).catch(e => setError(e.message))
    void refresh()
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [])

  async function update(action: () => Promise<unknown>) {
    setError("")
    setBusy(true)
    setToken("")
    try {
      await action()
      setData(await api.tokenStatus())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update connections.")
    } finally { setBusy(false) }
  }

  if (!data) return <p role="status">{error || "Loading connections…"}</p>
  const config = JSON.stringify({ mcpServers: { folio: { type: "http", url: data.endpoint } } }, null, 2)
  return <>
    <section className={panel}>
      <h2 className="flex items-center gap-2 text-base font-semibold"><Cable size={18} className="text-violet-300"/> Connect an MCP app</h2>
      {plan?.features.mcp === false ? <p className="text-amber-200">MCP is paused in this workspace. You can still revoke connections.</p> : <>
        <p className="leading-6 text-zinc-400">Add this server in your MCP client, then approve the workspace and permissions in Folio. Access lasts one hour.</p>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 p-3">
          <code className="break-all text-xs text-violet-200">{data.endpoint}</code>
          <button className={secondary+" flex items-center gap-2"} onClick={async () => {
            try { await navigator.clipboard.writeText(config); setCopied(true) }
            catch { setError("Could not copy. Select the server URL instead.") }
          }}><Copy size={14}/>{copied ? "Copied" : "Copy JSON config"}</button>
        </div>
        <details>
          <summary className="cursor-pointer text-zinc-300">My client needs a manual bearer token</summary>
          {token ? <div className="mt-4 grid gap-3">
            <p>Save this token now in your client’s secret store. It won’t be shown again. Use the Authorization bearer header.</p>
            <code className="select-all break-all rounded-lg bg-black p-3">{token}</code>
            <button className={secondary} onClick={() => setToken("")}>Done</button>
          </div> : <form className="mt-4 grid gap-4" onSubmit={e => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void update(async () => setToken((await api.issueToken(String(form.get("label")), form.getAll("scope").map(String))).token))
          }}>
            <label>Client name<input className="mt-2 w-full rounded-lg border border-white/15 bg-black p-3" name="label" placeholder="Development laptop" required maxLength={80}/></label>
            <Permissions requested={Object.keys(permissions)} viewer={role === "viewer"}/>
            <button disabled={busy} className={secondary}>Create one-hour token</button>
          </form>}
        </details>
      </>}
    </section>
    <section className={panel}>
      <h2 className="font-semibold">Connected apps · {data.items.length + Number(data.active)}</h2>
      {data.active && <div className="space-y-3 rounded-xl border border-amber-300/20 p-4">
        <p className="text-amber-200">Legacy token URL active</p>
        <p className="text-zinc-400">Connect your client with OAuth first. Revoking this URL disconnects any clients still using it.</p>
        <button className={secondary} disabled={busy} onClick={() => {
          if (confirm("Revoke the legacy URL for this workspace?")) void update(api.revokeToken)
        }}>Revoke legacy URL</button>
      </div>}
      {data.items.length === 0 && !data.active && <p className="text-zinc-400">No active connections in this workspace.</p>}
      {data.items.map(item => <div key={item.id} className="flex items-start justify-between gap-4 border-t border-white/10 pt-4">
        <div className="min-w-0 space-y-2">
          <p className="break-words font-medium">{item.label} · {item.kind}</p>
          <p className="text-xs text-violet-200">{item.scopes.split(" ").join(" · ")}</p>
          <p className="text-xs text-zinc-400">Last used {item.last_used ? date(item.last_used) : "—"} · Expires {date(item.expires)}</p>
        </div>
        <button className={secondary} disabled={busy} onClick={() => void update(() => api.disconnect(item.id))}>Revoke</button>
      </div>)}
    </section>
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
  </>
}
