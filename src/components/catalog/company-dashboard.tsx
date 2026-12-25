"use client"

import { useEffect, useState } from "react"
import { api, type Company, type Profile } from "@/lib/catalog"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { WorkspaceMark } from "./workspace-mark"

const secondary = "rounded-lg border border-white/15 px-3 py-1.5 text-xs hover:bg-white/5 disabled:opacity-50"
const summary = "cursor-pointer py-4 font-medium text-zinc-100 hover:text-violet-200"
const form = "grid gap-3 pb-4 text-zinc-300 [&_label]:grid [&_label]:gap-2 [&_button]:justify-self-start"

export function AuditExport({ scope }: { scope: "company" | "workspace" }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function download() {
    setBusy(true)
    setError("")
    try {
      const chunks = ["["]
      let before: number | undefined
      while (true) {
        const page = await api.exportAudit(scope, before)
        if (before) chunks.push(",")
        chunks.push(JSON.stringify(page.events).slice(1,-1))
        if (!page.more) break
        before = page.events[page.events.length - 1].id
      }
      chunks.push("]")
      const link = document.createElement("a")
      link.href = URL.createObjectURL(new Blob(chunks, { type: "application/json" }))
      link.download = "folio-" + scope + "-audit-" + new Date().toISOString().slice(0,10) + ".json"
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } catch {
      setError("Export failed. Retry the download.")
    } finally { setBusy(false) }
  }
  return <div>
    <button className={secondary} onClick={download} disabled={busy}>{busy ? "Preparing…" : "Export " + scope + " audit · JSON"}</button>
    {error && <p className="text-rose-300" role="alert">{error}</p>}
  </div>
}

export function CompanyDashboard({profile, onSave}: {profile: Profile; onSave: (p: Profile) => void}) {
  const [company, setCompany] = useState<Company>()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState({error:false, text:""})
  useEffect(() => {
    let active = true
    api.company().then(data => { if (active) setCompany(data) })
      .catch(e => { if (active) setStatus({error:true, text:e.message}) })
    return () => { active = false }
  }, [profile])

  const [providerStatus, setProviderStatus] = useState(false)
  const [dnsStatus, setDnsStatus] = useState("")
  async function copyRecord(domain: string, value: string) {
    setProviderStatus(false)
    setDnsStatus(domain)
    try {
      await navigator.clipboard.writeText(value)
      setStatus({error:false, text:"TXT value copied. Paste it into the DNS record’s Content field."})
    } catch {
      setStatus({error:true, text:"Select and copy the entire value starting with folio-verification=."})
    }
  }
  async function save(action: string, data: object, done?: () => void) {
    setBusy(true)
    setDnsStatus(action === "verify" && "domain" in data ? String(data.domain) : "")
    setProviderStatus(action === "provider")
    setStatus({error:false, text:action === "verify" ? "Checking DNS…" : "Saving…"})
    try {
      setCompany(await api.changeCompany(action, data))
      done?.()
      setStatus({error:false, text:action === "verify" ? "Domain verified." : action === "provider" ? "Shared provider saved. Test the connection in Studio." : action === "domain" ? "Publish the TXT record below to finish verification." : "Company settings updated."})
      window.dispatchEvent(new Event("folio:refresh-profile"))
      try { onSave(await api.me()) }
      catch { setStatus({error:true, text:"Saved. Reload to refresh the workspace."}) }
    } catch (e) {
      setStatus({error:true, text:(e as Error).message})
    } finally { setBusy(false) }
  }
  if (!company) return <p role="status">{status.text || "Loading company settings…"}</p>
  const verified = company.domains.some(d => d.verified)
  return <section aria-label="Company administration" className="min-w-0 rounded-2xl border border-white/10 bg-[#0e0e10] p-5 text-sm">
    <div className="flex flex-wrap items-center gap-3">
      <WorkspaceMark space={{...profile.active, organization:company.name, accent:company.accent, logo:company.logo}}/>
      <div className="min-w-0 flex-1"><p className="text-xs text-zinc-400">Company administration</p>
        <h2 className="break-words text-lg font-semibold">{company.name}</h2></div>
      <AuditExport scope="company"/>
    </div>
    <dl className="my-5 grid grid-cols-3 gap-2">
      {[["Workspaces",company.workspaces.length],["People",company.members],["AI requests",company.used]].map(([label,value]) =>
        <div key={label} className="rounded-xl bg-white/5 p-3"><dt className="text-xs text-zinc-400">{label}</dt>
          <dd className="mt-1 break-words text-xl tabular-nums">{value}</dd></div>)}
    </dl>
    <p className="text-xs text-zinc-400">{company.month} UTC · {company.budget === null ? "Workspace limits only" : company.budget + " shared requests allowed"}{company.budget !== null && company.used >= company.budget && " · External AI paused"}</p>
    <div className="my-3 overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-xs tabular-nums [&_th]:pr-3 [&_td]:pr-3 [&_td]:py-2">
        <thead className="text-zinc-400"><tr><th className="text-left">Workspace</th><th>Seats</th><th>Pending</th><th>Systems</th><th>AI usage</th></tr></thead>
        <tbody>{company.workspaces.map(w => <tr key={w.id}><td className="text-left">{w.name}</td><td>{w.seats}</td><td>{w.pending}</td><td>{w.systems}</td><td>{w.requests} / {w.budget}</td></tr>)}</tbody>
      </table>
    </div>
    <fieldset disabled={busy} className="min-w-0 divide-y divide-white/10 border-t border-white/10">
      {profile.plan.name === "Enterprise" && <DirectoryPanel key={profile.active.id}/>}
      <details><summary className={summary}>Company branding</summary>
        <form className={form} key={company.name+company.accent} onSubmit={async e => {
          e.preventDefault()
          const target = e.currentTarget
          const data = new FormData(target)
          setDnsStatus("")
          setProviderStatus(false)
          const file = data.get("logo") as File
          const values = {name:data.get("name"), accent:data.get("accent")}
          if (file.size === 0 || data.has("remove")) return void save("brand",{...values,logo:data.has("remove") ? null : company.logo}, () => target.reset())
          if (file.size > 65536) return setStatus({error:true,text:"Choose a PNG up to 64 KB."})
          const reader = new FileReader()
          reader.onload = () => save("brand",{...values,logo:reader.result}, () => target.reset())
          reader.onerror = () => setStatus({error:true,text:"Unable to read this file."})
          reader.readAsDataURL(file)
        }}>
          <label>Company name<Input name="name" required maxLength={80} defaultValue={company.name}/></label>
          <label>Workspace icon color<input type="color" name="accent" defaultValue={company.accent ?? "#c4b5fd"}/></label>
          <label>Logo · PNG up to 512 × 512 and 64 KB<Input type="file" accept="image/png" name="logo"/></label>
          {company.logo && <label className="grid-cols-[auto_1fr]"><input type="checkbox" name="remove"/>Remove logo</label>}
          <Button type="submit">Save branding</Button>
        </form>
      </details>
      <details><summary className={summary}>Domains and identity policies</summary>
        <form className={form} onSubmit={e => {
          e.preventDefault()
          const target = e.currentTarget
          save("domain",{domain:new FormData(target).get("domain")}, () => target.reset())
        }}>
          <label>Company domain<Input name="domain" required placeholder="example.com"/></label>
          <Button type="submit">Get TXT record</Button>
        </form>
        {company.domains.map(d => <div key={d.domain} className="mb-4 grid gap-2 break-all rounded-lg bg-white/5 p-3">
          <strong>{d.domain} · {d.verified ? "Verified" : "Pending"}</strong>
          {dnsStatus === d.domain && status.text && <p role={status.error ? "alert" : "status"} className={status.error ? "break-normal text-rose-300" : "break-normal text-violet-200"}>{status.text}</p>}
          {d.challenge && <>
            <p>Publish this DNS TXT record by {new Date(d.expires).toLocaleString()}.</p>
            <code>_folio-verification.{d.domain}</code><code className="select-all text-violet-200">{d.challenge}</code>
            <button type="button" className={secondary} onClick={() => d.challenge && copyRecord(d.domain,d.challenge)}>Copy TXT value</button>
            <button type="button" className={secondary} onClick={() => save("verify",{domain:d.domain})}>{busy && dnsStatus === d.domain ? "Checking DNS…" : "Verify DNS"}</button>
            <button className={secondary} onClick={() => save("domain",{domain:d.domain})}>Replace TXT challenge</button>
          </>}
          <button className={secondary} onClick={() => confirm("Remove "+d.domain+" from the company?") && save("remove-domain",{domain:d.domain})}>Remove domain</button>
        </div>)}
        <form className={form} key={company.domainsOnly+"-"+company.googleOnly} onSubmit={e => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          save("identity",{domainsOnly:data.has("domainsOnly"),googleOnly:data.has("googleOnly")})
        }}>
          <p>These rules apply when people join, including through pending invitations. Existing members retain access.</p>
          <label className="grid-cols-[auto_1fr]"><input type="checkbox" name="domainsOnly" disabled={!verified} defaultChecked={!!company.domainsOnly}/>Require verified email on a verified company domain</label>
          <label className="grid-cols-[auto_1fr]"><input type="checkbox" name="googleOnly" defaultChecked={!!company.googleOnly}/>Require a linked Google account to join</label>
          <Button type="submit">Save identity policies</Button>
        </form>
      </details>
      <details><summary className={summary}>Shared AI provider and budget</summary>
        <form className={form} key={`provider-${JSON.stringify(company.provider)}`} onSubmit={e => {
          e.preventDefault()
          const target = e.currentTarget
          const data = new FormData(target)
          const key = String(data.get("key") ?? "").trim()
          save("provider",{provider:data.get("provider"), model:data.get("model"), key},() => target.reset())
        }}>
          <p>{company.provider ? [company.provider.provider,company.provider.model,company.provider.hint].join(" · ") : "Using individual provider settings"}</p>
          <p>A shared key replaces individual providers for external generation in every company workspace. Requests may incur charges.</p>
          <label>Provider<select className="rounded-md border border-white/15 bg-zinc-900 p-2" name="provider" defaultValue={company.provider?.provider}>
            <option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="gemini">Gemini</option>
          </select></label>
          <label>Model ID<Input name="model" defaultValue={company.provider?.model} required maxLength={80}/></label>
          <label>New API key<Input required type="password" name="key" autoComplete="off" minLength={8}/></label>
          {providerStatus && status.text && <p role={status.error ? "alert" : "status"} className={status.error ? "text-rose-300" : "text-violet-200"}>{status.text}</p>}
          <Button type="submit">Save shared provider</Button>
          {company.provider && <button type="button" className={secondary} onClick={() => confirm("Restore individual provider settings across the company?") && save("remove-provider",{})}>Remove shared provider</button>}
        </form>
        <form className={form} key={`budget-${company.budget ?? "unset"}`} onSubmit={e => {
          e.preventDefault()
          const value = new FormData(e.currentTarget).get("budget")
          save("budget",{budget:value ? Number(value) : null})
        }}>
          <label>Company requests per UTC month<Input type="number" name="budget" defaultValue={company.budget ?? ""} min={0} max={1000000000} placeholder="Workspace limits only"/></label>
          <p>Includes individual keys. Enter 0 to pause external AI or leave blank to use workspace limits alone.</p>
          <Button type="submit">Save company budget</Button>
        </form>
      </details>
    </fieldset>
    {!providerStatus && !dnsStatus && status.text && <p role={status.error ? "alert" : "status"} className={status.error ? "text-rose-300" : "text-violet-200"}>{status.text}</p>}
  </section>
}

function DirectoryPanel() {
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof api.directory>>>()
  const [error,setError] = useState("")
  const [busy,setBusy] = useState(false)
  async function run(action: "status" | "rotate" | "revoke") {
    if (action !== "status" && !confirm("This will invalidate the current directory token. Continue?")) return
    setBusy(true)
    setError("")
    try { setSettings(await api.directory(action)) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <details onToggle={e=>{if(e.currentTarget.open) void run("status"); else setSettings(undefined)}}>
    <summary className={summary}>Enterprise SSO and SCIM</summary>
    <div className={form}>
      {settings && <>
        <p>{settings.domain ? "Company SSO configured for "+settings.domain : "Setup pending. Configure an identity provider for a verified domain on the server."}</p>
        <p>Workspace ID · <code>{settings.workspace}</code></p>
        <p className="break-all">OIDC callback · {settings.callback}</p>
        <p className="break-all">SCIM base URL · {settings.base}</p>
        <p>Provisioning creates new viewer accounts in this workspace. Existing accounts cannot be linked by email.</p>
        {settings.created && <p>Token issued {new Date(settings.created).toLocaleString()}</p>}
        {settings.token && <label>Copy this token now. It will only appear once.
          <Input type="password" readOnly value={settings.token} onFocus={e=>e.target.select()}/>
        </label>}
        <div className="flex gap-2">
          <button disabled={busy || !settings.domain} className={secondary} onClick={()=>void run("rotate")}>{settings.created?"Rotate":"Create"} SCIM token</button>
          {settings.created && <button disabled={busy} className={secondary} onClick={()=>void run("revoke")}>Revoke token</button>}
        </div>
      </>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
    </div>
  </details>
}
