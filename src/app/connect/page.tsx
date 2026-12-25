"use client"

import { useEffect, useState } from "react"
import { Layers, ArrowRight } from "lucide-react"
import { Permissions } from "@/components/catalog/mcp-permissions"

type Review = {
  label: string; email: string; redirect: string; scopes: string[]
  workspaces: { id: string; name: string; company: string | null; role: string }[]
}

async function consent(decision?: { allow: boolean; workspace: string; scopes: string[] }) {
  const response = await fetch("/api/catalog/auth/consent", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ticket: location.hash.slice(1), ...decision }),
  })
  const data = await response.json()
  if (response.status === 401 || data.detail === "MFA required.") return null
  if (data.detail === "Sign in again to confirm this change.") {
    throw new Error("Sign out of Folio, sign back in, then restart this connection from your MCP client.")
  }
  if (!response.ok) throw new Error(data.detail || "Connection unavailable.")
  return data
}

export default function Connect() {
  const [review, setReview] = useState<Review | null>()
  const [workspace, setWorkspace] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    consent().then(setReview).catch(e => setError(e.message))
  }, [])
  async function decide(allow: boolean, scopes: string[]) {
    setError("")
    setBusy(true)
    try {
      const result = await consent({ allow, workspace, scopes })
      if (result) location.replace(result.location)
      else setReview(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try again.")
    } finally { setBusy(false) }
  }
  return <main className="grid min-h-dvh place-items-center bg-zinc-950 p-5 text-sm text-zinc-100">
    <section className="w-full max-w-lg space-y-5 rounded-2xl border border-white/10 bg-[#101014] p-7">
      <div className="flex items-center gap-2 font-semibold text-violet-200"><Layers size={20}/> Folio <ArrowRight size={16}/> MCP access</div>
      {review === undefined && !error && <p>Checking connection…</p>}
      {review === null && <>
        <h1 className="text-2xl font-semibold">Sign in to review access</h1>
        <p>Complete sign-in and any verification in a new tab, then return here.</p>
        <div className="flex items-center gap-5"><a className="text-violet-200 underline" href="/" target="_blank" rel="noopener noreferrer">Open Folio</a>
          <button className="rounded-lg bg-white px-4 py-2 text-black" onClick={() => location.reload()}>I’ve signed in</button></div>
      </>}
      {review && <>
        <h1 className="break-words text-2xl font-semibold">Connect {review.label}?</h1>
        <p className="break-all text-zinc-400">Signed in as {review.email}</p>
        <div className="rounded-lg border border-white/10 bg-black/30 p-3 text-xs leading-5 text-zinc-300">
          The app supplied its own name. Continue only if you started this connection and recognize the return address.
          <code className="block break-all text-violet-200">{review.redirect}</code>
        </div>
        <form className="grid gap-5" onSubmit={e => {
          e.preventDefault()
          void decide(true, new FormData(e.currentTarget).getAll("scope").map(String))
        }}>
          <label>Workspace
            <select required className="mt-2 w-full rounded-lg border border-white/15 bg-zinc-950 p-3" value={workspace} onChange={e => setWorkspace(e.target.value)}>
              <option disabled value="">Choose a workspace</option>
              {review.workspaces.map(w => <option key={w.id} value={w.id}>{w.company && w.company+" / "}{w.name} · {w.role}</option>)}
            </select>
          </label>
          <Permissions key={workspace} requested={review.scopes} viewer={review.workspaces.find(w => w.id === workspace)?.role === "viewer"}/>
          <p className="text-xs text-zinc-400">Access expires in one hour. Revoke it anytime in Integrations.</p>
          <div className="flex gap-3">
            <button disabled={busy || !workspace} className="flex-1 rounded-lg bg-violet-200 py-3 font-semibold text-zinc-950 disabled:opacity-50">Allow access</button>
            <button type="button" disabled={busy} className="rounded-lg border border-white/15 px-5" onClick={() => void decide(false, [])}>Deny</button>
          </div>
        </form>
      </>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
    </section>
  </main>
}
