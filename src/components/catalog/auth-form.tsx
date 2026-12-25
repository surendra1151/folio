"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, Building2, Eye, EyeOff, Layers, LoaderCircle, Ticket, UserRound } from "lucide-react"
import { DiscoveryFilm } from "./discovery-film"
import { api, CatalogError, switchWorkspace, type Setup } from "@/lib/catalog"
import { SetupProgress } from "./setup-progress"

const choices = [
  { label: "Personal", Icon: UserRound, help: "Start with a private library. You can join a team anytime.", action: "Create personal account" },
  { label: "Create team", Icon: Building2, help: "Create your company’s first workspace and become its owner.", action: "Create workspace" },
  { label: "Join team", Icon: Ticket, help: "Use the email address your workspace invitation was sent to.", action: "Join workspace" },
]

function useAvailability(value: string, field: "username" | "email" = "username") {
  const [response, setResponse] = useState<{ value: string; state: "available" | "taken" | "offline" }>()
  const valid = field === "email"
    ? value.length <= 120 && /^[a-z0-9._+%'-]+@[a-z0-9-]+(?:[.][a-z0-9-]+)+$/i.test(value)
    : /^[a-z0-9][a-z0-9._-]{2,29}$/i.test(value)
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const { available } = await (field === "email" ? api.emailAvailable : api.usernameAvailable)(value, controller.signal)
        if (!controller.signal.aborted) setResponse({ value, state: available ? "available" : "taken" })
      } catch {
        if (!controller.signal.aborted) setResponse({ value, state: "offline" })
      }
    }, 400)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [value, valid, field])
  if (!value) return ""
  if (!valid) return "invalid"
  return response?.value === value ? response.state : "checking"
}

function Resend({ onClick }: { onClick: () => void }) {
  const [seconds, setSeconds] = useState(30)
  useEffect(() => {
    const until = Date.now() + 30000
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setSeconds(remaining)
      if (!remaining) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])
  return <button type="button" disabled={seconds > 0} className="disabled:text-zinc-400" onClick={onClick}>
    {seconds ? `Resend in ${seconds}s` : "Resend code"}
  </button>
}

const corrections: Record<string, string> = { "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmail.con": "gmail.com", "outlok.com": "outlook.com", "hotmial.com": "hotmail.com" }

function GoogleMark() {
  return <svg aria-hidden width="20" height="20" viewBox="0 0 48 48">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
    <path fill="#FBBC05" d="M10.53 28.59C10.05 27.14 9.77 25.6 9.77 24s.28-3.14.76-4.59l-7.98-6.19A23.8 23.8 0 0 0 0 24c0 3.88.93 7.54 2.56 10.78z"/>
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.46-4.92 2.31-8.16 2.31-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
  </svg>
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const register = mode === "register"
  const [choice, setChoice] = useState(0)
  const [company, setCompany] = useState("")
  const [workspace, setWorkspace] = useState("")
  const [code, setCode] = useState("")
  const [fullName, setFullName] = useState("")
  const [username, setUsername] = useState("")
  const [visible, setVisible] = useState(false)
  const [ssoWorkspace,setSsoWorkspace] = useState("")
  const [recover, setRecover] = useState(false)
  const [challenge, setChallenge] = useState("")
  const [pin, setPin] = useState("")
  const [notice, setNotice] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [conflict, setConflict] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState<"google" | "email" | "done" | null>(null)
  const availability = useAvailability(register && !challenge ? username.toLowerCase() : "")
  const emailStatus = useAvailability(register && !challenge ? email.trim().toLowerCase() : "", "email")
  const emailInvalid = emailStatus === "taken" || emailStatus === "invalid"
  const taken = availability === "taken" || conflict === "username"
  const [local, domain] = email.trim().toLowerCase().split("@")
  const blocked = register && !challenge && (taken || emailInvalid || emailStatus === "checking")
  const suggested = register && !challenge && local && Object.hasOwn(corrections, domain) ? local + "@" + corrections[domain] : ""
  const selected = choices[choice]
  const input = "h-11 w-full rounded-xl border border-white/15 bg-white/[.045] px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none transition focus:border-violet-300 focus:ring-4 focus:ring-violet-400/10"
  const label = "grid gap-1.5 text-sm font-medium text-zinc-200"
  const complete = choice === 0 || (choice === 1 ? company.trim() && workspace.trim() : code.trim())

  useEffect(() => {
    if (new URLSearchParams(location.search).has("sso")) queueMicrotask(() => setError("Company sign-in failed. Check that your managed account is active."))
    const problem = new URLSearchParams(location.search).get("google")
    if (problem) queueMicrotask(() => {
      if (problem === "invite") setChoice(2)
      setError(problem === "invite" ? "Check the invitation code and use the invited Google account." : "Google sign-in failed. Try again or use your existing email and password.")
    })
  }, [])

  function resetForm(recovery: boolean) {
    setRecover(recovery)
    setChallenge("")
    setPin("")
    setError("")
    setPassword("")
    setVisible(false)
    setNotice("")
  }

  async function submit(google: boolean, resend = false, existing = false) {
    if (!google && blocked) return
    if (!existing && !complete) {
      setError(choice === 1 ? "Enter your company and workspace names." : "Enter the invitation code.")
      return
    }
    const setup: Setup = choice === 1 ? { company, workspace } : choice === 2 ? { code } : {}
    setError("")
    setConflict("")
    setPending(google ? "google" : "email")
    try {
      if (google) {
        const { url } = await api.google(register && !existing ? setup : undefined)
        location.assign(url)
        return
      }
      const result = await api.authenticate(recover ? "recover" : mode, {
        email, password, ...(register ? { ...setup, fullName, username } : {}),
        ...(challenge && !resend ? { challenge, pin } : {}),
      })
      if (result.challenge) {
        setChallenge(result.challenge)
        setPin("")
        setPending(null)
        setVisible(false)
        setNotice(resend ? "A new code was requested." : "")
        return
      }
      if (recover) {
        resetForm(false)
        setNotice("Your password was updated. Sign in again. Previous sessions and MCP tokens were revoked.")
        setPending(null)
      } else if (register && result.id) {
        setPending("done")
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
          await new Promise(resolve => setTimeout(resolve, 420))
        }
        switchWorkspace(result.workspaceId ?? result.id)
      } else {
        location.replace("/onboarding")
      }
    } catch (cause) {
      if (register && cause instanceof CatalogError && cause.field) {
        setChallenge("")
        setPin("")
        setNotice("")
        setConflict(cause.google ? "google" : cause.field)
        if (cause.field === "email") setPassword("")
        const field = cause.field
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`#signup-${field}`)?.focus())
      }
      setError(cause instanceof Error ? cause.message : "Could not sign in.")
      setPending(null)
    }
  }

  return <main className="grid min-h-dvh bg-[#08080c] p-3 text-white lg:grid-cols-[minmax(510px,.95fr)_1.05fr]">
    <section className="flex flex-col px-3 py-4 sm:px-9">
      <header className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Layers className="text-violet-300"/>Folio</span>
        <Link className="rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10" href={register ? "/login" : "/register"}>
          {register ? "Sign in" : "Create an account"}
        </Link>
      </header>
      <div className="mx-auto my-auto grid w-full max-w-[432px] gap-5 py-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500">
        <h1 className="text-3xl font-medium tracking-[-.045em] sm:text-4xl">{challenge ? "Check your inbox" : recover ? "Reset your password" : register ? "Get started with Folio" : "Welcome back"}</h1>
        {register ? <SetupProgress labels={["Workspace", "Account", "Ready"]} current={pending === "done" ? 2 : complete && (fullName || username || email || password || pending) ? 1 : 0}/> :
          !challenge && <p className="text-sm text-zinc-400">{recover ? "Enter your account email to request a reset code." : "Sign in to access your workspaces."}</p>}
        <form onSubmit={event => { event.preventDefault(); void submit(false) }} aria-busy={!!pending}>
          <fieldset disabled={!!pending} className="grid min-w-0 gap-4">
            {!challenge && !recover && <>
            {register && <>
              <div role="group" aria-label="Workspace type" className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-white/[.035] p-1">
                {choices.map(({ label, Icon }, i) => <button key={label} type="button" aria-pressed={choice === i}
                  onClick={() => { setChoice(i); setError(""); setConflict("") }}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl py-3 text-xs text-zinc-400 transition-colors hover:text-white aria-pressed:bg-violet-300/15 aria-pressed:text-violet-100 aria-pressed:shadow-[inset_0_0_0_1px_#c4b5fd55] sm:flex-row sm:text-sm">
                  <Icon size={16}/>{label}
                </button>)}
              </div>
              <div className={`grid motion-safe:transition-[grid-template-rows] motion-safe:duration-300 ${choice ? "grid-rows-[1fr]" : "grid-rows-[0fr]"} -mb-4`}>
                <div className="overflow-hidden">
                  {choice === 1 && <div className="grid gap-3 pb-4 sm:grid-cols-2 motion-safe:animate-in motion-safe:fade-in">
                    <label className={label}>Company name<input className={input} required pattern=".*\S.*" maxLength={80} autoComplete="organization" placeholder="Acme" value={company} onChange={e=>setCompany(e.target.value)}/></label>
                    <label className={label}>Workspace name<input className={input} required pattern=".*\S.*" maxLength={80} placeholder="Design systems" value={workspace} onChange={e=>setWorkspace(e.target.value)}/></label>
                  </div>}
                  {choice === 2 && <label className={label+" pb-4 motion-safe:animate-in motion-safe:fade-in"}>Invitation code<input id="signup-code" className={input} required maxLength={80} autoComplete="off" placeholder="Paste your invitation code" value={code} onChange={e=>{setCode(e.target.value); if (conflict === "code") {setConflict(""); setError("")}}}/></label>}
                </div>
              </div>
              <p key={choice} aria-live="polite" className="text-[13px] leading-5 text-zinc-400 motion-safe:animate-in motion-safe:fade-in">{selected.help}</p>
            </>}
            {conflict !== "google" && <>
            <button type="button" onClick={() => void submit(true)} className="flex h-11 items-center justify-center gap-3 rounded-xl border border-[#747775] bg-white text-sm font-medium text-[#1f1f1f] transition hover:bg-zinc-100 disabled:opacity-70">
              <GoogleMark/>{pending === "google" ? "Connecting…" : "Continue with Google"}
            </button>
            {!register && !recover && <details>
              <summary className="cursor-pointer text-center text-sm text-violet-200">Sign in with company SSO</summary>
              <div className="mt-3 flex gap-2">
                <input aria-label="SSO workspace ID" className={input} placeholder="Workspace ID" value={ssoWorkspace} onChange={e=>setSsoWorkspace(e.target.value)}/>
                <button type="button" disabled={!ssoWorkspace.trim() || !!pending} className="rounded-xl bg-violet-200 px-4 text-sm text-black disabled:opacity-50"
                  onClick={async()=>{setError(""); setPending("email")
                    try { location.assign((await api.sso(ssoWorkspace.trim())).url) }
                    catch (e) {setError((e as Error).message);setPending(null)}
                  }}>Continue</button>
              </div>
            </details>}
            <div className="flex items-center gap-3 text-xs text-zinc-400"><span className="h-px flex-1 bg-white/10"/>or use email<span className="h-px flex-1 bg-white/10"/></div>
            </>}
            {register && <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>Full name<input className={input} autoComplete="name" placeholder="Alex Morgan" maxLength={100} required value={fullName} onChange={e=>setFullName(e.target.value)}/></label>
              <label className={label}>Username<input id="signup-username" aria-describedby="handle-status" aria-invalid={taken || availability === "invalid"} maxLength={30} className={input} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="alex.morgan" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,29}" title="3–30 letters, numbers, dots, underscores or hyphens. Start with a letter or number." required value={username} onChange={e=>{setUsername(e.target.value); if (conflict === "username") {setConflict(""); setError("")}}}/></label>
              <div id="handle-status" role="status" className="col-span-full empty:hidden text-xs">
                {taken ? <span className="text-rose-300">That username is taken. Try another.</span>
                  : availability === "invalid" ? <span className="text-amber-200">Start with a letter or number. Use 3–30 letters, numbers, dots, hyphens or underscores.</span>
                  : availability === "available" ? <span className="text-emerald-300">✓ Username available</span>
                  : availability === "checking" ? "Checking username…"
                  : availability === "offline" ? "We’ll check availability when you submit." : null}
              </div>
            </div>}
            </>}
            {challenge ? <div className="grid gap-3 motion-safe:animate-in motion-safe:fade-in">
              {register ? <p className="text-sm leading-6 text-zinc-300">Check <strong className="break-all text-white">{email}</strong> for a verification code or sign-in instructions. Codes expire in 10 minutes. Already registered? <Link className="text-violet-200 underline" href="/login">Sign in</Link></p> :
              <p className="text-sm text-zinc-300">{recover ? "If this email has a password account, we sent a reset code." : "Enter the code sent to your account email."} It expires in 10 minutes.</p>}
              <label className={label}>Email code<input className={input+" tracking-[.3em]"} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} value={pin} onChange={e=>setPin(e.target.value)}/></label>
              <div className="flex justify-between text-xs text-violet-200">
                <button type="button" onClick={()=>{setChallenge("");setPin("");setError("");setNotice("")}}>Back to details</button>
                <Resend key={challenge} onClick={()=>void submit(false,true)}/>
              </div>
            </div> : <label className={label}>{register || recover ? "Email" : "Email or username"}<input aria-describedby={register ? "email-status" : undefined} aria-invalid={emailInvalid} id={register ? "signup-email" : "login-identifier"} className={input} type={register || recover ? "email" : "text"} autoComplete={register || recover ? "email" : "username"} autoCapitalize="none" spellCheck={false} placeholder={register || recover ? "you@company.com" : "Email or @username"} required value={email} onChange={e=>{setEmail(e.target.value); if (conflict) {setConflict(""); setError("")}}}/></label>}
            {register && !challenge && <div id="email-status" role="status" className="-mt-2 text-xs text-zinc-400 empty:hidden">
              {emailStatus === "taken" ? <span className="text-rose-300">An account already exists. <Link href="/login" className="underline">Sign in instead</Link></span>
                : emailStatus === "invalid" ? <span className="text-amber-200">Enter a valid email address.</span>
                : emailStatus === "checking" ? "Checking email availability…"
                : emailStatus === "available" ? <span className="text-emerald-300">✓ Email available</span>
                : emailStatus === "offline" ? "We’ll check your email when you submit." : null}
            </div>}
            {suggested && <button type="button" className="text-left text-xs text-violet-200" onClick={()=>setEmail(suggested)}>Did you mean <u>{suggested}</u>?</button>}
            {((!recover && !challenge) || (recover && challenge)) && <div className={label}>
              <div className="flex justify-between"><label htmlFor={mode+"-password"}>{recover ? "New password" : "Password"}</label>
                {!register && !recover && <button type="button" className="text-xs text-violet-200 hover:underline" onClick={()=>resetForm(true)}>Forgot password?</button>}
              </div>
              <div className="relative">
                <input id={mode+"-password"} className={input+" pr-12"} type={visible ? "text" : "password"} placeholder={register || recover ? "At least 8 characters" : "Enter your password"} required minLength={register || recover ? 8 : 1} maxLength={200} autoComplete={register || recover ? "new-password" : "current-password"} value={password} onChange={e=>setPassword(e.target.value)}/>
                <button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={()=>setVisible(!visible)} className="absolute inset-y-0 right-0 px-3 text-zinc-400 hover:text-white">{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
              </div>
              {(register || recover) && <span className={password.length >= 8 ? "text-xs text-emerald-300" : "text-xs text-zinc-400"}>{password.length >= 8 ? "✓ Minimum length met" : "Use 8 or more characters. Try a unique passphrase."}</span>}
            </div>}
            {notice && <p role="status" className="text-sm text-violet-200">{notice}</p>}
            {error && conflict !== "username" && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            {conflict === "google" ? <button type="button" onClick={() => void submit(true, false, true)} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-white font-medium text-zinc-900"><GoogleMark/>Sign in with Google</button>
              : conflict === "email" ? <Link href="/login" className="grid h-12 place-items-center rounded-xl bg-violet-300 font-semibold text-violet-950">Sign in to existing account</Link>
              : <button type="submit" value="email" disabled={blocked} className="group disabled:opacity-50 flex h-12 items-center justify-center gap-2 rounded-xl bg-violet-300 text-sm font-semibold text-violet-950 transition hover:bg-violet-200 motion-safe:active:scale-[.98]">
              {pending === "done" ? "Opening workspace…" : pending === "email" ? <><LoaderCircle size={17} className="motion-safe:animate-spin"/>Please wait…</> : <>{recover ? challenge ? "Reset password" : "Send reset code" : challenge ? "Verify email" : register ? selected.action : "Sign in"}<ArrowRight size={17} className="motion-safe:transition-transform motion-safe:group-hover:translate-x-1"/></>}
            </button>}
            {recover && <button type="button" onClick={()=>resetForm(false)} className="text-sm text-zinc-300">Back to sign in</button>}
          </fieldset>
        </form>
      </div>
    </section>
    <DiscoveryFilm/>
  </main>
}
