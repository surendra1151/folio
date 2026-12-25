"use client"

import { useEffect, useState } from "react"
import { ShieldCheck } from "lucide-react"
import { api } from "@/lib/catalog"

type Challenge = { secret?: string; qr?: string; codes?: string[]; ok?: boolean }

async function challenge(code?: string): Promise<Challenge> {
  const response = await fetch("/api/catalog/auth/mfa", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }),
  })
  if (response.status === 401) location.replace("/login")
  const body = await response.json()
  if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Verification unavailable.")
  return body
}

export default function Verify() {
  const [step, setStep] = useState<Challenge>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [recovery, setRecovery] = useState(false)
  useEffect(() => {
    let active = true
    challenge().then(data => { if (active && data.ok) location.replace("/")
      else if (active) setStep(data) })
      .catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [])

  async function submit(form: HTMLFormElement) {
    setBusy(true)
    setError("")
    try {
      const data = await challenge(String(new FormData(form).get("code")).trim())
      if (data.ok && !data.codes) location.replace("/")
      else {
        form.reset()
        setRecovery(false)
        setStep(data)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try again.")
    } finally { setBusy(false) }
  }

  const button = "w-full rounded-xl bg-violet-200 p-3 font-semibold text-zinc-950 disabled:opacity-50"
  return <main className="grid min-h-dvh place-items-center bg-zinc-950 p-5 text-zinc-50">
    <section className="w-full max-w-md space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-7 text-sm">
      <p className="flex items-center gap-2 font-semibold text-violet-200"><ShieldCheck size={20}/> Folio · Account security</p>
      <h1 className="text-2xl font-semibold">{step?.codes ? "Save your recovery codes" : step?.secret ? "Set up your authenticator" : "Verify your sign-in"}</h1>
      {step?.codes ? <>
        <p>Store these codes in a password manager. Each works once to replace your authenticator. You’ll only see them here.</p>
        <div className="select-all rounded-xl bg-zinc-950 p-4 text-center font-mono leading-7">{step.codes.map(code => <div key={code}>{code}</div>)}</div>
        <button className={button} onClick={() => location.replace("/")}>I saved my codes · Continue</button>
      </> : step && <>
        {step.secret && <>
          <p>Scan this QR code in your authenticator app, or enter the setup key manually. Keep it private.</p>
          <div role="img" aria-label="Authenticator setup QR code" className="mx-auto size-56 rounded-lg bg-white bg-contain bg-center bg-no-repeat" style={{ backgroundImage: "url(" + step.qr + ")" }}/>
          <details><summary className="cursor-pointer text-violet-200">Show setup key</summary><code className="select-all break-all">{step.secret}</code></details>
        </>}
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(e.currentTarget) }}>
          <label className="block">{recovery ? "Recovery code" : "Six-digit authenticator code"}
            <input key={String(recovery)} required name="code" autoComplete="one-time-code" inputMode={recovery ? "text" : "numeric"} maxLength={recovery ? 20 : 6}
              className="mt-2 w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 font-mono text-lg tracking-widest"/>
          </label>
          <button className={button} disabled={busy}>{busy ? "Checking…" : recovery ? "Replace authenticator" : "Verify"}</button>
        </form>
        {!step.secret && <button disabled={busy} className="text-violet-200" onClick={() => { setRecovery(!recovery); setError("") }}>{recovery ? "Use authenticator" : "Use a recovery code"}</button>}
      </>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      <button className="block text-zinc-400" onClick={async () => { await api.logout(); location.replace("/login") }}>Sign out</button>
    </section>
  </main>
}
