"use client"

import { useWorkspaceAccess } from "../catalog/workspace-access"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { AlertTriangle, ArrowUpRight, CheckCircle2, Loader2, ShieldCheck, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { LivePreview } from "@/components/catalog/live-preview"
import { SystemPreview } from "@/components/catalog/system-preview"
import {
  api,
  CatalogError,
  libraries,
  styling,
  type AiSettings,
  type DesignResult,
  type GeneratedSystemResult,
  type OrchestratorTrace,
  type System,
  type ReuseReport,
  type SaveArtifact,
  type Tokens,
} from "@/lib/catalog"
import { examples, systemExamples } from "@/lib/examples"

const fallbackTokens: Tokens = {
  canvas: "#0b0d12",
  surface: "#141821",
  ink: "#f3f4f6",
  muted: "#9ca3af",
  accent: "#6366f1",
  accentInk: "#ffffff",
  line: "#232938",
  radius: "10px",
  space: "4px",
  font: "Geist",
  headingFont: "Geist",
}

type CreateKind = "system" | "component" | "page"
type OutputTab = "preview" | "code" | "styles" | "contract" | "validation"

export function Studio() {
  const { canEdit, role } = useWorkspaceAccess()
  if (!role) return null
  if (!canEdit) return <p className="p-8">Studio requires editor access. <Link className="underline" href="/library">Browse the library</Link></p>
  return <StudioEditor />
}

function StudioEditor() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const initialKind = params.get("kind")
  const initialExample = params.get("example")
  const matchedExample = examples.find((item) => item.id === initialExample)

  const [kind, setKind] = useState<CreateKind>(
    initialKind === "system" || initialKind === "component" || initialKind === "page"
      ? initialKind
      : matchedExample?.kind ?? "component",
  )
  const [systems, setSystems] = useState<System[]>([])
  const { plan, builtinOnly } = useWorkspaceAccess()
  const atLimit = plan?.systemLimit != null && systems.length >= plan.systemLimit
  const [exampleBuiltin] = useState(builtinOnly)
  const [personalAI, setAiInfo] = useState<AiSettings | null>(null)
  const aiInfo = plan?.sharedProvider ? { ...plan.sharedProvider, configured: true } : personalAI
  const [briefs, setBriefs] = useState<Record<CreateKind, string>>({ system: "", component: "", page: "" })
  const prompt = briefs[kind]
  function updateBrief(target: CreateKind, value: string) {
    setBriefs(previous => ({ ...previous, [target]: value }))
  }
  type Draft = {
    result?: DesignResult
    systemId?: string
    instruction?: string
    code?: string
    styles?: string
    tab?: OutputTab
    saved?: string
    originalBrief?: string
  }
  const [drafts, setDrafts] = useState<Record<CreateKind, Draft>>({component:{}, page:{}, system:{}})
  function patchDraft(change: Draft, target = kind) {
    setDrafts(previous => ({...previous, [target]: {...previous[target], ...change}}))
  }
  const acceptResult = useCallback((next: DesignResult, brief: string) => {
    setDrafts(previous => ({...previous, [next.kind]: {...previous[next.kind],
      result:next, code:next.contract.code ?? "", styles:next.contract.styles ?? "",
      instruction:"", tab:"preview", saved:undefined, originalBrief:brief,
    }}))
  }, [])
  const draft = drafts[kind]
  const {result, code = "", styles = "", tab = "preview", instruction = ""} = draft
  const [generatedSystem, setSystemDraft] = useState<GeneratedSystemResult | null>(null)
  const systemDraft = kind === "system" ? generatedSystem : null
  const systemId = draft.systemId ?? params.get("system") ?? systems[0]?.id ?? "new"
  const [newSystemName, setNewSystemName] = useState("Folio")
  const [newSystemLibrary, setNewSystemLibrary] = useState("shadcn")
  const [newSystemStyling, setNewSystemStyling] = useState("tailwind")
  const [review, setReview] = useState<{query:string; report?:ReuseReport}>()
  const query = JSON.stringify([kind,systemId,prompt,result?.contract.regions,result?.components?.map(c=>c.name),draft.saved,code])
  const report = review?.query === query ? review.report : undefined
  useEffect(() => {
    if (kind === "system" || (!prompt.trim() && !result)) return
    let active = true
    const timer = setTimeout(() => {
      api.reuse(systemId, prompt, result?.contract.regions, result?.components?.map(c=>c.name), kind === "page" ? code : undefined)
        .then(report => { if (active) setReview({query,report}) })
        .catch(() => { if (active) setReview({query}) })
    }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [query, kind, prompt, systemId, result, code])
  const [copied, setCopied] = useState(false)
  const [status, setStatus] = useState<"idle" | "designing" | "saving">("idle")
  const [error, setError] = useState("")
  const [canFallback, setCanFallback] = useState(false)

  useEffect(() => {
    if (pathname !== "/studio") return
    let active = true
    api.systems().then((next) => {
      if (!active) return
      setSystems(next)
    }).catch((cause) => {
      if (cause instanceof Error && cause.message === "Sign in.") router.replace("/login")
    })
    api.aiSettings().then((info) => {
      if (active) setAiInfo(info)
    }).catch(() => undefined)
    return () => {
      active = false
    }
  }, [router, params, pathname])

  useEffect(() => {
    if (initialKind === "system" || initialKind === "component" || initialKind === "page") {
      queueMicrotask(() => setKind(initialKind))
    }
  }, [initialKind])

  useEffect(() => {
    if (!matchedExample) return
    let active = true
    queueMicrotask(() => {
      if (!active) return
      setKind(matchedExample.kind)
      setStatus("designing")
      setError("")
    })
    api.design(matchedExample.prompt, "", null, { kind: matchedExample.kind, useBuiltin: exampleBuiltin }).then((next) => {
      if (!active || next.kind === "system") return
      updateBrief(matchedExample.kind, matchedExample.prompt)
      acceptResult(next, matchedExample.prompt)
      setStatus("idle")
    }).catch((cause) => {
      if (!active) return
      if (cause instanceof Error && cause.message === "Sign in.") {
        router.replace("/login")
        return
      }
      setError(cause instanceof Error ? cause.message : "Could not generate that.")
      setStatus("idle")
    })
    return () => {
      active = false
    }
  }, [matchedExample, router, exampleBuiltin, acceptResult])

  const selectedSystem = systems.find((system) => system.id === systemId)
  const activeTokens = selectedSystem?.tokens ?? fallbackTokens

  async function run(
    brief: string,
    revision = "",
    targetKind: CreateKind = kind,
    currentDraft: DesignResult | GeneratedSystemResult | null = null,
    useBuiltin = false,
  ) {
    if (brief.trim().length < 4) {
      setError("Describe what you want to create in a few words.")
      setCanFallback(false)
      return
    }
    if (!currentDraft) updateBrief(targetKind, brief)
    if (targetKind !== "system") patchDraft({systemId},targetKind)
    setStatus("designing")
    setError("")
    setCanFallback(false)
    try {
      if (!currentDraft && targetKind !== "system") {
        const check = await api.reuse(systemId, brief)
        if (targetKind === "page" && check.missing.length) {
          throw new Error("Save the requested components in this system first: " + check.missing.join(", "))
        }
        if (targetKind === "component" && check.matches.length &&
            !confirm("Possible duplicate: " + check.matches.map(m=>m.name).join(", ") + ". Generate a separate draft anyway?")) {
          setStatus("idle")
          return
        }
      }
      const next = await api.design(brief, revision, currentDraft, {
        kind: targetKind,
        systemId: targetKind !== "system" && systemId !== "new" ? systemId : undefined,
        useBuiltin: useBuiltin || builtinOnly,
        strictProvider: !builtinOnly && !useBuiltin && Boolean(aiInfo?.configured),
      })
      if (next.kind === "system") {
        setSystemDraft(next)
        patchDraft({instruction:"", saved:undefined}, "system")
      } else {
        acceptResult(next, currentDraft ? draft.originalBrief ?? brief : brief)
      }
      setStatus("idle")
    } catch (cause) {
      if (cause instanceof Error && cause.message === "Sign in.") {
        router.replace("/login")
        return
      }
      setError(cause instanceof Error ? cause.message : "Could not generate that.")
      setCanFallback(cause instanceof CatalogError && Boolean(cause.canFallback))
      setStatus("idle")
    }
  }

  async function saveSystem() {
    if (!systemDraft) return
    setStatus("saving")
    setError("")
    try {
      const created = await api.createSystem({
        name: systemDraft.name.trim() || "Design System",
        library: systemDraft.library,
        styling: systemDraft.styling,
        tokens: systemDraft.tokens,
      })
      setSystems((prev) => [created, ...prev])
      const nextSystem = created.id
      setDrafts(prev => ({...prev,
        component:prev.component.result ? prev.component : {...prev.component,systemId:nextSystem},
        page:prev.page.result ? prev.page : {...prev.page,systemId:nextSystem},
      }))
      setStatus("idle")
      patchDraft({saved:`/systems/${created.id}`})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save design system.")
      setStatus("idle")
    }
  }

  const lastSave = useRef<{ payload: string; key: string } | null>(null)

  async function saveArtifact() {
    if (!result) return
    setStatus("saving")
    setError("")
    try {
      const check = await api.reuse(systemId, draft.originalBrief ?? prompt, result.contract.regions, result.components.map(c=>c.name),code)
      const regions = result.contract.regions.map(region => {
        const match = check.entries.find(e => e.name === region.component)?.record
        return match ? {...region, componentId:match.id, component:match.name} : region
      })
      if (result.kind === "page") {
        const invalid = check.entries.find(e => e.issue)
        if (invalid) throw new Error(invalid.issue ?? "Review the page code.")
        const absent = check.required.filter(m => !regions.some(r => r.componentId === m.id))
        const missing = [...check.missing, ...absent.map(m => m.name), ...check.entries.filter(e => e.state === "missing").map(e => e.name)]
        if (missing.length) throw new Error("Resolve missing page components before saving: " + missing.join(", "))
      }
      const command: SaveArtifact = {
        ...(systemId === "new" ? {
          newSystem: { name: newSystemName.trim() || "Folio", library: newSystemLibrary, styling: newSystemStyling },
        } : { systemId }),
        kind: result.kind,
        name: result.name,
        description: result.description,
        components: result.components,
        contract: {
          ...result.contract,
          regions,
          code: code.trim(),
          styles: styles.trim(),
        },
      }
      const payload = JSON.stringify(command)
      if (lastSave.current?.payload !== payload) {
        lastSave.current = { payload, key: crypto.randomUUID() }
      }
      const { record } = await api.saveArtifact({ ...command, createOnly:true, requestId: lastSave.current.key })
      if (systemId === "new") void api.systems().then(setSystems).catch(() => setError("Saved. Reload to refresh the library."))
      patchDraft({systemId:record.systemId, saved:`/systems/${record.systemId}/records/${record.id}`})
      setStatus("idle")

    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save to library.")
      setStatus("idle")
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setError("Could not copy to clipboard.")
    }
  }

  const structure = result?.kind === "page"
    ? result.contract.regions.map((region) => `${region.name} → ${region.component}`)
    : result?.contract.parts.map((part) => part.name) ?? []

  const kindExamples = kind === "system"
    ? systemExamples
    : examples.filter((item) => item.kind === kind)

  const currentSource = systemDraft?.source ?? result?.source
  const currentWarning = systemDraft?.warning ?? result?.warning

  return (
    <div className="min-h-full bg-[#09090c] text-white">

      <div className="mx-auto max-w-[1440px] px-5 pt-10 pb-16 sm:px-10">
        <div className="mb-8">
          <h1 className="text-3xl font-medium tracking-tight">Studio</h1>
          <p className="mt-2 text-sm text-zinc-400">Create a design system, component or page and save it to your <Link className="text-violet-200 hover:underline" href="/library">library</Link>.</p>
        </div>

        <main className="grid gap-6 lg:grid-cols-[400px_minmax(0,1fr)] lg:items-start">
          <section className="grid gap-4 rounded-xl border border-white/10 bg-[#0e0e10] p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                <Sparkles className="size-3.5 text-zinc-400" />
                Generator
              </span>
              <Link
                href="/administration"
                className="rounded-full border border-white/15 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
              >
                {builtinOnly ? "Built-in · External AI paused" : aiInfo?.configured ? `${aiInfo.provider} · ${aiInfo.model}` : "Built-in AI · Add key"}
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-black p-1" role="tablist" aria-label="What to create">
              {(
                [
                  { id: "system", label: "System" },
                  { id: "component", label: "Component" },
                  { id: "page", label: "Page" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  disabled={status !== "idle"}
                  aria-selected={kind === item.id}
                  onClick={() => {
                    if (item.id === kind) return
                    setKind(item.id)
                    setCanFallback(false)
                    setError("")
                  }}
                  className={
                    kind === item.id
                      ? "rounded-md bg-white px-2 py-1.5 text-xs font-medium text-black"
                      : "rounded-md px-2 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>

            {kind !== "system" ? (
              <label className="grid gap-1.5 text-xs text-zinc-400">
                Target design system
                <select
                  disabled={status !== "idle"}
                  value={systemId}
                  onChange={(event) => patchDraft({systemId:event.target.value, saved:undefined})}
                  className="h-9 rounded-lg border border-white/12 bg-black px-2.5 text-sm text-white outline-none focus:border-white/35"
                >
                  <option value="new">Default Folio tokens (or create new)</option>
                  {systems.map((system) => (
                    <option key={system.id} value={system.id}>
                      {system.name} ({system.library})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void run(prompt, "", kind, null)
              }}
            >
              <label className="grid gap-1.5 text-xs text-zinc-400">
                Brief
                <Textarea
                  value={prompt}
                  onChange={(event) => updateBrief(kind, event.target.value)}
                  placeholder={
                    kind === "system"
                      ? "Dark obsidian developer UI with indigo accents, crisp 1px borders, and shadcn + Tailwind."
                      : kind === "page"
                        ? "Login page with an email field, a password field, and a sign in button."
                        : "Custom dropdown for invoice status. Options of Draft, Open, Paid, and Void."
                  }
                  className="min-h-28 border-white/12 bg-black text-sm text-white placeholder:text-zinc-600"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="submit" disabled={status !== "idle"} className="bg-white text-black hover:bg-zinc-200">
                  {status === "designing" ? "Generating..." : `Generate ${kind}`}
                </Button>
                {currentSource ? (
                  <span className="rounded-full border border-white/10 bg-zinc-900 px-2.5 py-0.5 font-mono text-[11px] text-zinc-400">
                    {currentSource === "builtin" ? "built-in" : currentSource}
                  </span>
                ) : null}
              </div>
            </form>

            {draft.saved && <Link href={draft.saved} className="text-sm text-emerald-300">Saved · View in library ↗</Link>}
            {kind !== "system" && (prompt.trim() || result) && <section className="grid gap-2 rounded-xl border border-white/10 bg-white/[0.025] p-3 text-xs">
              <h3 className="font-medium text-zinc-100">Component reuse</h3>
              {kind === "page" && result && <p className="text-zinc-400">Live React loads linked components from this system. Static HTML is a separate illustration.</p>}
              {!report ? <p role="status">{review?.query === query ? "Library check unavailable" : "Checking library…"}</p> : <>
                {kind === "page" && result && !result.contract.regions.length &&
                  <p className="text-amber-300">No library references in this page. A matching name alone does not establish reuse.</p>}
                {!report.matches.length && !report.entries.length && !report.missing.length && <p className="text-zinc-400">No matching component names in this system.</p>}
                {kind === "page" && result && report.entries.length > 0 && <p className="text-zinc-300">
                  {report.entries.filter(e => e.record && !e.issue && result.contract.regions.some(r => r.component === e.name)).length} linked · {report.entries.filter(e => e.state === "new").length} new · {report.entries.filter(e => e.state === "missing" || e.issue).length} need review
                </p>}
                {report.matches.map(m => <Link key={m.id} target="_blank" className="text-violet-200" href={`/systems/${systemId}/records/${m.id}`}>Library match · {m.name} ↗</Link>)}
                {kind === "page" && report.missing.map((name,i) => <p key={i} className="text-amber-300">Missing · {name}. Save this component first.</p>)}
                {kind === "page" && result && report.required.filter(m => !report.entries.some(e => e.record?.id === m.id && result.contract.regions.some(r=>r.component===e.name))).map(m => <p key={m.id} className="text-amber-300">Missing page reference · {m.name}</p>)}
                {kind === "page" && report.entries.filter(entry => entry.issue).map(entry =>
                  <p key={entry.name} className="text-amber-300">{entry.issue}</p>)}
                {kind === "page" && report.entries.map(entry => entry.record ?
                  <Link key={entry.name} className={entry.issue ? "text-amber-200" : "text-emerald-300"} target="_blank" href={`/systems/${systemId}/records/${entry.record.id}`}>Library reference · {entry.record.name} ↗</Link> :
                  <p key={entry.name} className={entry.state === "new" ? "text-sky-200" : "text-amber-300"}>{entry.state === "new" ? "New" : "Missing"} · {entry.name}</p>)}
              </>}
            </section>}
            {systemDraft || result ? (
              <form
                className="grid gap-2 border-t border-white/10 pt-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (systemDraft) {
                    void run(systemDraft.description, instruction, "system", systemDraft)
                  } else if (result) {
                    void run(result.description, instruction, result.kind, result)
                  }
                }}
              >
                <label className="grid gap-1.5 text-xs text-zinc-400">
                  Refine with AI
                  <Input
                    value={instruction}
                    onChange={(event) => patchDraft({instruction:event.target.value})}
                    placeholder={
                      systemDraft
                        ? "Make it dark mode, or use purple accent"
                        : "Add a phone number, or remove the secondary button"
                    }
                    className="border-white/12 bg-black text-white placeholder:text-zinc-600"
                  />
                </label>
                <Button
                  type="submit"
                  size="xs"
                  variant="outline"
                  className="w-fit border-white/15 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
                  disabled={status !== "idle" || instruction.trim().length < 3}
                >
                  Apply refinement
                </Button>
              </form>
            ) : null}

            <div className="grid gap-2 border-t border-white/10 pt-4">
              <p className="text-[11px] font-medium tracking-[0.12em] text-zinc-500 uppercase">
                Quick prompts
              </p>
              <div className="flex flex-wrap gap-1.5">
                {kindExamples.map((example) => (
                  <button
                    key={example.id}
                    type="button"
                    disabled={status !== "idle"}
                    onClick={() => void run(example.prompt, "", kind, null)}
                    className="rounded-full border border-white/10 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                  >
                    {example.label}
                  </button>
                ))}
              </div>
            </div>

            {error ? <p className="text-sm font-medium text-rose-400" role="alert">{error}</p> : null}
            {currentWarning ? (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
                {currentWarning}{" "}
                <Link href="/administration" className="underline">
                  Check Administration
                </Link>
              </p>
            ) : null}
          </section>

          <section className="grid gap-4 rounded-xl border border-white/10 bg-[#0e0e10] p-5">
            {status === "designing" ? (
              <div className="canvas-grid flex min-h-96 flex-col justify-center gap-5 rounded-xl border border-white/10 p-8">
                <div className="flex items-center gap-3">
                  <Loader2 className="size-5 animate-spin text-white" />
                  <div>
                    <p className="text-sm font-medium text-white">Orchestrator Agent running...</p>
                    <p className="text-xs text-zinc-400">
                      Running guardrails, injecting MCP &amp; skills, generating code, and validating output.
                    </p>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    "1. Input Guardrails",
                    "2. MCP & Skills Injection",
                    "3. Generator Agent",
                    "4. Output Guardrails & Tests",
                  ].map((label) => (
                    <div
                      key={label}
                      className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/70 px-3 py-2 text-xs text-zinc-300"
                    >
                      <span className="size-1.5 animate-pulse rounded-full bg-white" />
                      {label}
                    </div>
                  ))}
                </div>
              </div>
            ) : error ? (
              <div className="flex min-h-80 flex-col justify-center gap-4 rounded-xl border border-rose-500/30 bg-rose-950/20 p-6">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-400" />
                  <div className="grid gap-1.5">
                    <p className="text-sm font-semibold text-rose-200">Studio needs your attention</p>
                    <p className="text-sm leading-relaxed text-rose-300/90">{error}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => setError("")}>Back to draft</Button>
                  {canFallback && <Link
                    href="/administration"
                    className="inline-flex items-center rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-black hover:bg-zinc-200"
                  >
                    Check provider settings
                  </Link>}
                  {canFallback ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="border-white/20 bg-zinc-900 text-white hover:bg-zinc-800"
                      onClick={() => void run(prompt, instruction, kind, null, true)}
                    >
                      Run with built-in template instead
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : systemDraft ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] tracking-[0.12em] text-zinc-500 uppercase">Design System</p>
                    <h2 className="text-2xl font-semibold tracking-tight text-white">{systemDraft.name}</h2>
                  </div>
                  <Link
                    href="/library"
                    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white"
                  >
                    View library <ArrowUpRight className="size-3.5" />
                  </Link>
                </div>

                <SystemPreview
                  name={systemDraft.name}
                  library={systemDraft.library}
                  styling={systemDraft.styling}
                  tokens={systemDraft.tokens}
                />

                <div className="grid gap-4 border-t border-white/10 pt-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="grid gap-1 text-xs text-zinc-400 sm:col-span-3">
                      System name
                      <Input
                        value={systemDraft.name}
                        onChange={(event) => setSystemDraft({ ...systemDraft, name: event.target.value })}
                        className="border-white/12 bg-black text-white"
                      />
                    </label>
                    <label className="grid gap-1 text-xs text-zinc-400">
                      Library
                      <select
                        value={systemDraft.library}
                        onChange={(event) => setSystemDraft({ ...systemDraft, library: event.target.value })}
                        className="h-8 rounded-lg border border-white/12 bg-black px-2 text-sm text-white"
                      >
                        {libraries.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                      </select>
                    </label>
                    <label className="grid gap-1 text-xs text-zinc-400">
                      Styling
                      <select
                        value={systemDraft.styling}
                        onChange={(event) => setSystemDraft({ ...systemDraft, styling: event.target.value })}
                        className="h-8 rounded-lg border border-white/12 bg-black px-2 text-sm text-white"
                      >
                        {styling.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                      </select>
                    </label>
                    <label className="grid gap-1 text-xs text-zinc-400">
                      Radius
                      <Input
                        value={systemDraft.tokens.radius}
                        onChange={(event) =>
                          setSystemDraft({
                            ...systemDraft,
                            tokens: { ...systemDraft.tokens, radius: event.target.value },
                          })
                        }
                        className="border-white/12 bg-black text-white"
                      />
                    </label>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    {(["canvas", "surface", "ink", "accent"] as const).map((key) => (
                      <label key={key} className="grid gap-1 text-xs text-zinc-400 capitalize">
                        {key}
                        <span className="flex items-center gap-1.5">
                          <input
                            type="color"
                            value={systemDraft.tokens[key] || "#ffffff"}
                            onChange={(event) =>
                              setSystemDraft({
                                ...systemDraft,
                                tokens: { ...systemDraft.tokens, [key]: event.target.value },
                              })
                            }
                            className="size-7 rounded border border-white/15 bg-black"
                          />
                          <Input
                            value={systemDraft.tokens[key] || ""}
                            onChange={(event) =>
                              setSystemDraft({
                                ...systemDraft,
                                tokens: { ...systemDraft.tokens, [key]: event.target.value },
                              })
                            }
                            className="border-white/12 bg-black font-mono text-xs text-white"
                          />
                        </span>
                      </label>
                    ))}
                  </div>
                  <Button type="button" className="w-fit bg-white text-black hover:bg-zinc-200" disabled={!!draft.saved || atLimit || status !== "idle"} onClick={() => void saveSystem()}>
                    {draft.saved ? "Saved" : atLimit ? "Design system limit reached" : status === "saving" ? "Saving..." : "Save Design System to Library"}
                  </Button>
                </div>
                {systemDraft.orchestrator ? <OrchestratorPanel trace={systemDraft.orchestrator} /> : null}
              </>
            ) : result ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] tracking-[0.12em] text-zinc-500 uppercase">{result.kind}</p>
                    <h2 className="text-2xl font-semibold tracking-tight text-white">{result.name}</h2>
                    {structure.length > 0 ? (
                      <p className="mt-1 text-xs text-zinc-400">
                        {structure.join(result.kind === "page" ? " · " : ", ")}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black p-1">
                    {(
                      [
                        { id: "preview", label: "Preview" },
                        { id: "code", label: "Code" },
                        { id: "styles", label: "Styles" },
                        { id: "contract", label: "Contract" },
                        { id: "validation", label: "Validation" },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => patchDraft({tab:item.id})}
                        className={
                          tab === item.id
                            ? "rounded-md bg-white px-2.5 py-1 text-xs font-medium text-black"
                            : "rounded-md px-2.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
                        }
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {tab === "preview" ? (
                  <LivePreview key={result.name+systemId} systemId={systemId} title={result.name} contract={{...result.contract, code, styles,
                    regions:result.contract.regions.map(region => {
                      const link = report?.entries.find(e=>e.name === region.component)?.record
                      return link ? {...region,componentId:link.id} : region
                    })}} tokens={activeTokens} />
                ) : null}

                {tab === "code" ? (
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-zinc-400">Reusable React / TSX interface</span>
                      <Button type="button" size="xs" variant="outline" className="border-white/15 bg-zinc-900 text-white" onClick={() => void copyText(code)}>
                        {copied ? "Copied" : "Copy code"}
                      </Button>
                    </div>
                    <Textarea
                      value={code}
                      onChange={(event) => patchDraft({code:event.target.value})}
                      className="min-h-80 border-white/12 bg-black font-mono text-xs text-zinc-100"
                    />
                  </div>
                ) : null}

                {tab === "styles" ? (
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-zinc-400">CSS variables &amp; styling</span>
                      <Button type="button" size="xs" variant="outline" className="border-white/15 bg-zinc-900 text-white" onClick={() => void copyText(styles)}>
                        {copied ? "Copied" : "Copy styles"}
                      </Button>
                    </div>
                    <Textarea
                      value={styles}
                      onChange={(event) => patchDraft({styles:event.target.value})}
                      className="min-h-56 border-white/12 bg-black font-mono text-xs text-zinc-100"
                    />
                  </div>
                ) : null}

                {tab === "contract" ? (
                  <div className="grid gap-2">
                    <span className="text-xs text-zinc-400">Structured contract returned to AI tools via MCP</span>
                    <pre className="max-h-80 overflow-auto rounded-lg border border-white/10 bg-black p-4 font-mono text-xs text-zinc-200">
                      {JSON.stringify(
                        {
                          name: result.name,
                          kind: result.kind,
                          description: result.description,
                          parts: result.contract.parts,
                          variants: result.contract.variants,
                          states: result.contract.states,
                          regions: result.contract.regions,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                ) : null}

                {tab === "validation" && result.orchestrator ? (
                  <OrchestratorPanel trace={result.orchestrator} />
                ) : null}

                <div className="grid gap-3 border-t border-white/10 pt-4">
                  <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                    <label className="grid gap-1 text-xs text-zinc-400">
                      Save into Design System
                      <select
                        disabled={status !== "idle"}
                        value={systemId}
                        onChange={(event) => patchDraft({systemId:event.target.value, saved:undefined})}
                        className="h-9 rounded-lg border border-white/12 bg-black px-2.5 text-sm text-white"
                      >
                        <option disabled={atLimit} value="new">{atLimit ? "Design system limit reached" : "Create new design system"}</option>
                        {systems.map((system) => (
                          <option key={system.id} value={system.id}>
                            {system.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button type="button" className="bg-white text-black hover:bg-zinc-200" disabled={!!draft.saved || (atLimit && systemId === "new") || status !== "idle"} onClick={() => void saveArtifact()}>
                      {draft.saved ? "Saved" : status === "saving" ? "Saving..." : `Save ${result.kind}`}
                    </Button>
                  </div>
                  {systemId === "new" ? (
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="grid gap-1 text-xs text-zinc-400">
                        System name
                        <Input
                          value={newSystemName}
                          onChange={(event) => setNewSystemName(event.target.value)}
                          className="border-white/12 bg-black text-white"
                        />
                      </label>
                      <label className="grid gap-1 text-xs text-zinc-400">
                        Library
                        <select
                          value={newSystemLibrary}
                          onChange={(event) => setNewSystemLibrary(event.target.value)}
                          className="h-8 rounded-lg border border-white/12 bg-black px-2 text-sm text-white"
                        >
                          {libraries.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs text-zinc-400">
                        Styling
                        <select
                          value={newSystemStyling}
                          onChange={(event) => setNewSystemStyling(event.target.value)}
                          className="h-8 rounded-lg border border-white/12 bg-black px-2 text-sm text-white"
                        >
                          {styling.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                        </select>
                      </label>
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="grid gap-4">
                {kind === "system" ? (
                  <SystemPreview
                    name="Obsidian Slate"
                    library="shadcn"
                    styling="tailwind"
                    tokens={fallbackTokens}
                  />
                ) : (
                  <div className="canvas-grid flex min-h-96 flex-col justify-end rounded-xl border border-white/10 p-6">
                    <p className="font-mono text-[11px] tracking-[0.14em] text-zinc-500 uppercase">
                      Live Preview
                    </p>
                    <p className="mt-2 text-2xl font-semibold tracking-tight text-white">
                      Describe a {kind} to preview it live.
                    </p>
                    <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
                      Write a brief or click a quick prompt on the left. You&apos;ll see the rendered UI, reusable React code, CSS tokens, and MCP contract before saving.
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  )
}

function OrchestratorPanel({ trace }: { trace: OrchestratorTrace }) {
  return (
    <div className="grid gap-4 rounded-xl border border-white/10 bg-black/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white">
          <ShieldCheck className="size-4 text-emerald-400" />
          Orchestrator &amp; Validation ({trace.validation.score} checks passed)
        </span>
        <span className="font-mono text-[11px] text-zinc-400">
          Guardrails: {trace.guardrails.passed ? "passed" : "blocked"}
        </span>
      </div>

      <div className="grid gap-1.5">
        {trace.steps.map((step) => (
          <div
            key={step.stage}
            className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-[#0e0e10] px-3 py-2 text-xs"
          >
            <div>
              <p className="font-medium text-zinc-200">{step.label}</p>
              <p className="text-zinc-400">{step.detail}</p>
            </div>
            <span
              className={
                step.status === "passed"
                  ? "font-mono text-[11px] text-emerald-400"
                  : "font-mono text-[11px] text-amber-400"
              }
            >
              {step.status}
            </span>
          </div>
        ))}
      </div>

      {trace.skills.length > 0 || trace.injectedRecords.length > 0 ? (
        <div className="grid gap-1.5 border-t border-white/10 pt-3 text-xs">
          <p className="text-zinc-400">
            <span className="text-zinc-200">Injected skills:</span> {trace.skills.join(", ") || "None"}
          </p>
          <p className="text-zinc-400">
            <span className="text-zinc-200">Injected MCP records:</span>{" "}
            {trace.injectedRecords.length > 0 ? trace.injectedRecords.join(", ") : "None in target system yet"}
          </p>
        </div>
      ) : null}

      <div className="grid gap-1.5 border-t border-white/10 pt-3">
        <p className="text-xs font-medium text-zinc-300">Sample &amp; Code Validation Checks</p>
        {trace.validation.checks.map((check) => (
          <div key={check.name} className="flex items-start gap-2 text-xs">
            <CheckCircle2
              className={`mt-0.5 size-3.5 shrink-0 ${check.passed ? "text-emerald-400" : "text-amber-400"}`}
            />
            <div>
              <span className="font-mono text-zinc-200">{check.name}:</span>{" "}
              <span className="text-zinc-400">{check.detail}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
