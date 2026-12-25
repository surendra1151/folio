"use client"

import { useEffect, useState } from "react"
import { api, chosenUsername, switchWorkspace, type Profile } from "@/lib/catalog"
import { Input } from "@/components/ui/input"
import { CompanyDashboard } from "./company-dashboard"
import { PlanChanges, AuditHistory } from "./plan-changes"
import { WorkspacePolicy } from "./workspace-policy"
import { Button } from "@/components/ui/button"

export function Team() {
  const [profile, setProfile] = useState<Profile>()
  const [profileError, setProfileError] = useState("")
  const [error, setError] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.me().then(setProfile).catch(e => setError(e.message)) }, [])

  async function change(action: string, data: Record<string, string>, form?: HTMLFormElement) {
    setBusy(true)
    setError("")
    setCode("")
    try {
      const result = await api.team(action, data)
      if (result.id) return switchWorkspace(result.id, "/administration")
      if (result.code) setCode(result.code)
      form?.reset()
      setProfile(await api.me())
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const space = profile?.active
  const admin = space?.org && ["owner", "admin"].includes(space.role)
  const roles = space?.role === "owner" ? ["viewer", "editor", "admin"] : ["viewer", "editor"]
  const select = "rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-sm capitalize"
  function entry(action: string, field: string, label: string, button: string) {
    return <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault()
      const form = e.currentTarget
      void change(action, Object.fromEntries(new FormData(form)) as Record<string, string>, form)
    }}>
      <label className="grid min-w-36 flex-1 gap-2 text-xs text-zinc-400">{label}
        <Input className="text-white" required name={field} type={field === "email" ? "email" : "text"} maxLength={field === "email" ? 120 : 80}/>
      </label>
      {action === "invite" && <select className={select} aria-label="Invitation role" name="role">{roles.map(r => <option key={r}>{r}</option>)}</select>}
      <Button disabled={busy} type="submit" className="bg-violet-200 text-violet-950 hover:bg-violet-100">{button}</Button>
    </form>
  }

  return <>
    {profile?.canManagePlan && <CompanyDashboard profile={profile} onSave={setProfile} />}
    {profile && <section className="rounded-2xl border border-white/10 bg-[#0e0e10] p-5 text-sm" aria-label="Workspace plan">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Workspace plan</h2>
        <span className="rounded-full bg-violet-300/10 px-3 py-1 text-xs text-violet-200">{profile.plan.name}</span>
      </div>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-zinc-300">
        <span>Design systems</span>
        <span className="tabular-nums">{profile.plan.systemsUsed} {profile.plan.systemLimit === null ? "· Unlimited" : `of ${profile.plan.systemLimit}`}</span>
      </div>
      {profile.plan.systemLimit !== null && <>
        <progress aria-label="Design systems used" className="mt-2 h-1.5 w-full accent-violet-300" max={profile.plan.systemLimit} value={Math.min(profile.plan.systemsUsed, profile.plan.systemLimit)} />
        {profile.plan.systemsUsed >= profile.plan.systemLimit && <p className="mt-2 text-amber-200">System limit reached. You can still use existing systems.</p>}
      </>}
      <p className="mt-3 text-zinc-400">Up to {profile.plan.importLimit} components per import. Your workspace role controls editing.</p>
    </section>}
    {profile?.canManagePlan && <PlanChanges profile={profile} onSave={setProfile} />}
    {profile && <WorkspacePolicy key={profile.plan.name} profile={profile} onSave={setProfile} />}
    {profile && <form className="grid gap-4 rounded-2xl border border-white/10 bg-[#0e0e10] p-5 text-sm" onSubmit={async e => {
      e.preventDefault()
      const fields = new FormData(e.currentTarget)
      setBusy(true)
      try {
        await api.updateProfile(String(fields.get("fullName")),String(fields.get("username")))
        location.reload()
      } catch (cause) {
        setProfileError((cause as Error).message)
        setBusy(false)
      }
    }}>
      <h2 className="font-medium">Your profile</h2>
      <p className="text-zinc-400">Teammates in all your workspaces see this name and username. You can also sign in with your username.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-2">Full name<Input required name="fullName" autoComplete="name" defaultValue={profile.fullName} maxLength={100}/></label>
        <label className="grid gap-2">Username<Input required id="profile-username" name="username" autoComplete="username" placeholder="Choose a username" defaultValue={chosenUsername(profile)} minLength={3} maxLength={30}/></label>
      </div>
      {profileError && <p role="alert" className="text-rose-300">{profileError}</p>}
      <Button type="submit" className="justify-self-start" disabled={busy}>Save profile</Button>
    </form>}
    <section className="grid gap-5 rounded-2xl border border-white/10 bg-[#0e0e10] p-4 text-sm sm:p-5">
    <div>
      <h2 className="break-words font-medium">{space?.org ? space.organization + " / " + space.name : "Personal workspace"}</h2>
      <p className="mt-1 text-zinc-400">{space?.org ? "Roles and invitations apply only to this workspace." : "Create or join an organization to share a library. Your personal catalog stays private."}</p>
    </div>
    {space?.org && <>
      <div className="divide-y divide-white/10">
        {profile?.members.map(m => <div key={m.uid} className="flex flex-wrap items-center gap-3 py-2">
          <span className="flex-1 break-words">{m.fullName} <span className="text-violet-200">@{m.username}</span><span className="block break-all text-xs text-zinc-400">{m.email}</span></span>
          {admin && roles.includes(m.role) ? <>
            <select className={select} aria-label={"Role for " + m.email} disabled={busy} value={m.role}
              onChange={e => void change("role", { uid: m.uid, role: e.target.value })}>
              {roles.map(r => <option key={r}>{r}</option>)}
            </select>
            <button disabled={busy} className="text-xs text-rose-300" onClick={() => {
              if (confirm("Remove " + m.email + " from this workspace?")) void change("remove", { uid: m.uid })
            }}>Remove</button>
          </> : <span className="capitalize text-violet-200">{m.role}</span>}
        </div>)}
      </div>
      {admin && <>
        <p className="text-xs leading-relaxed text-zinc-400">Viewers can browse. Editors can create and edit. Admins can also delete and manage editors and viewers. Owners manage admins and create workspaces.</p>
        {profile?.pendingInvites.map(invite => <div key={invite.email} className="flex flex-wrap items-center gap-3 rounded-lg bg-white/5 p-3 text-xs">
          <span className="min-w-0 flex-1 break-all">{invite.email}<span className="mt-1 block text-zinc-400">Pending · {invite.role} · Expires {new Date(invite.expires).toLocaleString()}</span></span>
          {roles.includes(invite.role) && <button disabled={busy} className="text-rose-300" onClick={() => void change("cancel-invite", {email:invite.email})}>Cancel invitation</button>}
        </div>)}
        {profile && profile.plan.seatsUsed + profile.plan.seatsReserved >= profile.plan.seatLimit
          ? <p className="text-amber-200">All seats are taken or reserved. Cancel an invitation or remove a member to free a seat.</p>
          : entry("invite", "email", "Member email", "Create invite")}
        {code && <div role="status" className="rounded-xl bg-violet-400/10 p-3 text-violet-200">
          Share this single-use code privately with the invitee. It expires in 48 hours.
          <code className="mt-2 block select-all break-all">{code}</code>
        </div>}
        {space.role === "owner" && entry("workspace", "name", "Workspace name", "Add workspace")}
      </>}
    </>}
    <div className="grid gap-4 border-t border-white/10 pt-4">
      <a className="text-violet-200 hover:underline" href="/onboarding">Create or join a workspace →</a>
    </div>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </section>
  {profile && (profile.active.role === "owner" || admin) && <AuditHistory profile={profile} />}
  </>
}
