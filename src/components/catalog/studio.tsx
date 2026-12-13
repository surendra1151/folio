"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SceneView } from "@/components/catalog/scene"
import { api, type DesignResult, type System, type Tokens } from "@/lib/catalog"
import { examples } from "@/lib/examples"

const fallbackTokens: Tokens = {
  canvas: "#f4f1ea",
  ink: "#1c1917",
  accent: "#1c1917",
  line: "#e6e1d6",
  radius: "10px",
  space: "4px",
  font: "Geist",
}

export function Studio() {
  const router = useRouter()
  const params = useSearchParams()
  const [systems, setSystems] = useState<System[]>([])
  const [prompt, setPrompt] = useState("")
  const [instruction, setInstruction] = useState("")
  const [result, setResult] = useState<DesignResult | null>(null)
  const [systemId, setSystemId] = useState(params.get("system") ?? "new")
  const [systemName, setSystemName] = useState("Folio")
  const [status, setStatus] = useState<"idle" | "designing" | "saving">("idle")
  const [error, setError] = useState("")

  const exampleId = params.get("example")

  useEffect(() => {
    let active = true
    api.systems().then((next) => {
      if (active) setSystems(next)
    }).catch((cause) => {
      if (cause instanceof Error && cause.message === "Sign in.") router.replace("/login")
    })
    return () => {
      active = false
    }
  }, [router])

  useEffect(() => {
    const example = examples.find((item) => item.id === exampleId)
    if (!example) return
    let active = true
    queueMicrotask(() => {
      if (!active) return
      setStatus("designing")
      setError("")
    })
    api.design(example.prompt).then((next) => {
      if (!active) return
      setPrompt(example.prompt)
      setResult(next)
      setInstruction("")
      setStatus("idle")
    }).catch((cause) => {
      if (!active) return
      setError(cause instanceof Error ? cause.message : "The design did not come back.")
      setStatus("idle")
    })
    return () => {
      active = false
    }
  }, [exampleId])

  const tokens = systems.find((system) => system.id === systemId)?.tokens ?? fallbackTokens

  async function run(brief: string, revision = "") {
    if (brief.trim().length < 8) {
      setError("Describe the component or the page in a sentence.")
      return
    }
    setStatus("designing")
    setError("")
    try {
      const next = await api.design(brief, revision)
      setPrompt(brief)
      setResult(next)
      setInstruction("")
      setStatus("idle")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The design did not come back.")
      setStatus("idle")
    }
  }

  async function save() {
    if (!result) return
    setStatus("saving")
    setError("")
    try {
      let target = systemId
      if (target === "new" || !systems.some((system) => system.id === target)) {
        const created = await api.createSystem({ name: systemName.trim() || "Folio", library: "shadcn", styling: "tailwind" })
        target = created.id
      }
      for (const piece of result.components) {
        await api.saveRecord(target, { kind: "component", name: piece.name, description: piece.description, contract: piece.contract })
      }
      const record = await api.saveRecord(target, {
        kind: result.kind,
        name: result.name,
        description: result.description,
        contract: result.contract,
      })
      router.push(`/systems/${target}/records/${record.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save that.")
      setStatus("idle")
    }
  }

  const structure = result?.kind === "page"
    ? result.contract.regions.map((region) => `${region.name} → ${region.component}`)
    : result?.contract.parts.map((part) => part.name) ?? []

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex items-baseline gap-3">
          <Link href="/" className="font-[family-name:var(--font-fraunces)] text-2xl italic leading-none tracking-tight">Folio</Link>
          <p className="hidden text-sm text-muted-foreground sm:block">Design</p>
        </div>
        <Link href="/account" className="text-sm text-muted-foreground">Account</Link>
      </header>
      <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:px-6">
        <section className="grid content-start gap-4">
          <div>
            <h1 className="font-[family-name:var(--font-fraunces)] text-4xl italic tracking-tight">Design it, then save it.</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
              A dropdown, an input, a card, or a login page. The brief stays as you wrote it. Save it into a design system, and pick that same system or component again from Cursor.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {examples.map((example) => (
              <Button key={example.id} type="button" size="xs" variant={prompt === example.prompt ? "default" : "outline"} onClick={() => void run(example.prompt)}>
                {example.label}
              </Button>
            ))}
          </div>
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void run(prompt) }}>
            <label className="grid gap-1 text-sm">
              Brief
              <Textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Create a side panel with buttons of Overview, Projects, Deployments, Analytics, Settings" className="min-h-32 bg-card" />
            </label>
            <Button type="submit" className="w-fit" disabled={status !== "idle"}>{status === "designing" ? "Designing" : "Design"}</Button>
          </form>
          {result ? (
            <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); void run(result.description, instruction) }}>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Revise
                <Input value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder="Add a phone number too" className="bg-card" />
              </label>
              <Button type="submit" size="xs" variant="outline" className="w-fit" disabled={status !== "idle" || instruction.trim().length < 3}>Revise</Button>
            </form>
          ) : null}
          {error ? <p className="text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
        </section>

        <section className="grid content-start gap-4">
          {result ? (
            <>
              <SceneView scene={result.contract.scene ?? { type: "stack", title: result.name }} tokens={tokens} />
              <div className="grid gap-1">
                <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">{result.kind}</p>
                <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">{result.name}</p>
                <p className="text-sm leading-relaxed text-muted-foreground">{structure.join(result.kind === "page" ? " · " : ", ")}</p>
              </div>
              <div className="grid gap-3 rounded-2xl border bg-card p-4">
                <h2 className="text-sm font-medium">Save into a design system</h2>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  System
                  <select value={systemId} onChange={(event) => setSystemId(event.target.value)} className="h-8 rounded-lg border bg-background px-2 text-sm text-foreground">
                    <option value="new">New system</option>
                    {systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
                  </select>
                </label>
                {systemId === "new" ? (
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Name
                    <Input value={systemName} onChange={(event) => setSystemName(event.target.value)} className="bg-background" />
                  </label>
                ) : null}
                <Button type="button" className="w-fit" disabled={status !== "idle"} onClick={() => void save()}>
                  {status === "saving" ? "Saving" : "Save"}
                </Button>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  One Folio token covers every system. In Cursor, ask for this {result.kind} by name.
                </p>
              </div>
            </>
          ) : (
            <div className="flex min-h-72 items-end rounded-2xl border bg-card p-6">
              <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">Pick an example, or write the brief.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
