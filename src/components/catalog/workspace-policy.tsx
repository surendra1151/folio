"use client"

import { useState } from "react"
import { api, type Profile, type WorkspacePlan } from "@/lib/catalog"

const features = [
  ["imports", "Source imports", "Allow editors to add discovered components to the library."],
  ["mcp", "MCP access", "Turning this off pauses existing tokens and blocks new ones. Turning it back on restores active tokens."],
  ["externalAI", "External AI generation", "Allow Studio and MCP to use configured AI providers. Built-in generation remains available."],
] as const

export function WorkspacePolicy({ profile, onSave }: { profile: Profile; onSave: (profile: Profile) => void }) {
  const { plan, active } = profile
  const owner = active.role === "owner"
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    setNotice("")
    try {
      const flags = Object.fromEntries(features.map(([key]) => [key, data.has(key)])) as WorkspacePlan["features"]
      await api.setPolicy({ ...flags, aiBudget: data.get("budget") === "" ? null : Number(data.get("budget")) })
      window.dispatchEvent(new Event("folio:refresh-profile"))
      onSave(await api.me())
      setNotice("Workspace settings saved.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update workspace settings.")
    } finally {
      setBusy(false)
    }
  }

  return <section aria-label="Usage and permissions" className="grid gap-5 rounded-2xl border border-white/10 bg-[#0e0e10] p-5 text-sm">
    <h2 className="font-medium">Usage and permissions</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-xl bg-white/5 p-4">
        <p className="text-zinc-300">Workspace seats</p>
        <p className="my-2 text-xl tabular-nums">{plan.seatsUsed + plan.seatsReserved} of {plan.seatLimit}</p>
        <p className="text-xs text-zinc-400">{plan.seatsUsed} active · {plan.seatsReserved} reserved by invitations</p>
      </div>
      <div className="rounded-xl bg-white/5 p-4">
        <p className="text-zinc-300">External AI requests</p>
        <p className="my-2 text-xl tabular-nums">{plan.aiUsed} of {plan.aiBudget}</p>
        <p className="text-xs text-zinc-400">{plan.aiMonth} · Resets on the first day of each month at 00:00 UTC</p>
      </div>
    </div>
    {plan.aiUsed >= plan.aiBudget && <p className="text-amber-200">External generation is paused. Built-in generation is still available.</p>}
    <form onSubmit={save} onChange={() => setNotice("")}>
      <fieldset disabled={!owner || busy} className="grid gap-4">
        <legend className="mb-3 font-medium">Workspace features</legend>
        {features.map(([key, title, description]) => <label key={key} className="flex items-start gap-3">
          <input type="checkbox" name={key} defaultChecked={plan.features[key]} className="mt-1 size-4 shrink-0 accent-violet-300"/>
          <span>{title}<span className="mt-1 block text-xs leading-relaxed text-zinc-400">{description}</span></span>
        </label>)}
        {owner && <>
          <label className="grid gap-2 border-t border-white/10 pt-4">Monthly AI request budget
            <input name="budget" type="number" min={0} max={plan.aiLimit} step={1}
              defaultValue={plan.customBudget == null ? "" : plan.aiBudget} placeholder={`Plan default · ${plan.aiLimit}`}
              className="w-full rounded-lg border border-white/15 bg-zinc-950 p-2.5"/>
          </label>
          {plan.customBudget != null && plan.customBudget > plan.aiLimit && <p className="text-xs text-amber-200">Your previous budget of {plan.customBudget} is capped by this plan. Saving replaces it with the value shown.</p>}
          <p className="text-xs leading-relaxed text-zinc-400">Leave blank for the plan maximum of {plan.aiLimit}. Set 0 to pause external generation. Each external generation attempt counts once, even if it fails. Internal retries count together. This does not set a dollar limit.</p>
          <button className="justify-self-start rounded-lg bg-violet-200 px-4 py-2 font-medium text-violet-950 disabled:opacity-50">{busy ? "Saving…" : "Save workspace settings"}</button>
        </>}
      </fieldset>
      {!owner && <p className="mt-4 text-xs text-zinc-400">Only the workspace owner can change these settings.</p>}
      {error && <p role="alert" className="mt-3 text-rose-300">{error}</p>}
      {notice && <p role="status" className="mt-3 text-emerald-300">{notice}</p>}
    </form>
  </section>
}
