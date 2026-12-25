"use client"

import { useEffect, useState } from "react"
import { ArrowRight, Building2, Layers, Ticket, Users, FolderGit2, LayoutDashboard } from "lucide-react"
import { api, switchWorkspace, type Profile } from "@/lib/catalog"
import { SetupProgress } from "@/components/catalog/setup-progress"
import { WorkspaceMark, workspaceLabel } from "@/components/catalog/workspace-mark"

export default function Onboarding() {
  const [profile, setProfile] = useState<Profile>()
  const [step, setStep] = useState<"choose" | "organization" | "accept" | "ready">("choose")
  const [created, setCreated] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const destination = location.hash.slice(1)
    if (/^[a-f0-9]{12}$/.test(destination)) {
      history.replaceState(null, "", "/onboarding")
      switchWorkspace(destination)
      return
    }
    api.me().then(setProfile).catch(e => {
      if (e.message === "Sign in.") location.replace("/login")
      else setError(e.message)
    })
  }, [])

  async function submit(form: HTMLFormElement) {
    setBusy(true)
    setError("")
    try {
      const data = Object.fromEntries(new FormData(form)) as Record<string, string>
      const { id } = await api.team(step, data)
      if (!id) throw new Error("Could not open this workspace.")
      if (step === "accept") return switchWorkspace(id)
      setCreated(id)
      setStep("ready")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const card = "group flex w-full items-center gap-4 rounded-2xl border border-white/10 bg-white/[.035] p-4 text-left motion-safe:transition-all motion-safe:duration-200 hover:border-violet-300/50 hover:bg-violet-400/10 motion-safe:hover:-translate-y-0.5"
  const input = "mt-2 w-full rounded-xl border border-white/15 bg-black/25 p-3 text-white outline-violet-300"
  const title = { choose: "Choose your workspace", organization: "Create a team workspace", accept: "Join a workspace", ready: "Your workspace is ready" }
  return <main className="min-h-dvh bg-[#09090d] bg-[radial-gradient(ellipse_at_top,#251c42,transparent_60%)] px-5 py-10 text-white">
    <div className="mx-auto max-w-lg">
      <header className="mb-14 flex items-center gap-2 text-xl font-semibold"><Layers className="text-violet-300"/>Folio
        {profile && <button className="ml-auto text-sm font-normal text-zinc-400" onClick={async () => { await api.logout(); location.replace("/login") }}>Sign out</button>}
      </header>
      <div className="mb-8">
        <SetupProgress current={step === "choose" ? 0 : step === "ready" ? 2 : 1} labels={["Workspace", "Details", "Ready"]}/>
      </div>
      <section key={step} className="grid gap-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-300">
        <h1 className="text-3xl font-medium tracking-tight">{title[step]}</h1>
        <p className="mb-4 break-all text-sm text-zinc-400">{profile?.email || (error ? "" : "Loading your workspaces…")}</p>
        {profile && step === "choose" && <>
          {profile.workspaces.map(space => <button key={space.id} className={card} onClick={() => switchWorkspace(space.id)}>
            <WorkspaceMark space={space}/>
            <span className="min-w-0 flex-1"><span className="block break-words">{workspaceLabel(space)}</span>
              <span className="text-sm text-zinc-400">{space.org ? space.role : "Private library · Only you"}</span></span>
            <ArrowRight size={17}/>
          </button>)}
          <div className="my-3 border-t border-white/10"/>
          <button className={card} onClick={() => setStep("organization")}><Building2 className="text-violet-300"/>Create a company workspace</button>
          <button className={card} onClick={() => setStep("accept")}><Ticket className="text-violet-300"/>Join with an invitation</button>
        </>}
        {(step === "organization" || step === "accept") && <form className="grid gap-5" onSubmit={e => { e.preventDefault(); void submit(e.currentTarget) }}>
          {step === "organization" ? <>
            <label>Company name<input name="name" required maxLength={80} className={input} placeholder="Acme" autoComplete="organization"/></label>
            <label>First workspace name<input name="workspace" required maxLength={80} className={input} placeholder="Design systems"/></label>
            <p className="text-sm text-zinc-400">You’ll be the owner. Only people you invite can access this workspace. Your personal library stays private.</p>
          </> : <label>Invitation code<input name="code" required maxLength={80} className={input} autoComplete="off" placeholder="Paste the code sent by your team"/></label>}
          <button disabled={busy} className="rounded-xl bg-violet-200 p-3 transition hover:bg-violet-100 motion-safe:active:scale-[.98] font-medium text-violet-950 disabled:opacity-50">{busy ? "Working…" : step === "accept" ? "Join workspace" : "Create workspace"}</button>
          <button type="button" disabled={busy} onClick={() => { setError(""); setStep("choose") }}>Back</button>
        </form>}
        {step === "ready" && <>
          <button className={card} onClick={() => switchWorkspace(created, "/administration")}><Users/>Invite teammates</button>
          <button className={card} onClick={() => switchWorkspace(created, "/sources")}><FolderGit2/>Discover components</button>
          <button className={card} onClick={() => switchWorkspace(created)}><LayoutDashboard/>Open overview</button>
        </>}
        {error && <p role="alert" className="text-rose-300">{error}</p>}
      </section>
    </div>
  </main>
}
