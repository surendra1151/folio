"use client"

import { useWorkspaceAccess } from "../catalog/workspace-access"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SystemPreview } from "@/components/catalog/system-preview"
import { api, labelFor, libraries, styling, type RecordItem, type System, type Tokens } from "@/lib/catalog"

export function SystemView({ id }: { id: string }) {
  const router = useRouter()
  const { canEdit, canDelete } = useWorkspaceAccess()
  const [system, setSystem] = useState<System | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState("")
  const [tokens, setTokens] = useState<Tokens | null>(null)
  const [tokensSaved, setTokensSaved] = useState(false)
  const [kind, setKind] = useState<"component" | "page">("component")
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [code, setCode] = useState("")
  const [styles, setStyles] = useState("")
  const [query, setQuery] = useState("")
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let active = true
    api.system(id).then((next) => {
      if (!active) return
      setSystem(next)
      setTokens(next.tokens)
    }).catch((cause) => {
      if (!active) return
      if (cause instanceof Error && cause.message === "Sign in.") {
        router.replace("/login")
        return
      }
      setMissing(true)
    })
    return () => {
      active = false
    }
  }, [id, router])

  async function saveTokens() {
    if (!tokens) return
    setError("")
    setTokensSaved(false)
    try {
      const next = await api.updateSystem(id, { tokens })
      setSystem((current) => current ? { ...current, tokens: next.tokens } : current)
      setTokensSaved(true)
      window.setTimeout(() => setTokensSaved(false), 1600)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save tokens.")
    }
  }

  async function addRecord(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError("")
    try {
      let contract = undefined
      if (description.trim().length >= 8) {
        const designed = await api.design(description.trim(), "", null, { kind, systemId: id }).catch(() => null)
        if (designed && designed.kind !== "system") {
          contract = {
            ...designed.contract,
            ...(code.trim() ? { code: code.trim() } : {}),
            ...(styles.trim() ? { styles: styles.trim() } : {}),
          }
        }
      }
      if (!contract && (code.trim() || styles.trim())) {
        contract = {
          parts: [],
          variants: kind === "page" ? [] : ["default"],
          states: kind === "page" ? [] : ["default"],
          regions: [],
          ...(code.trim() ? { code: code.trim() } : {}),
          ...(styles.trim() ? { styles: styles.trim() } : {}),
        }
      }
      const record = await api.saveRecord(id, { kind, name, description, contract })
      setName("")
      setDescription("")
      setCode("")
      setStyles("")
      setPending(false)
      router.push(`/systems/${id}/records/${record.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save that.")
      setPending(false)
    }
  }

  async function remove() {
    try {
      await api.deleteSystem(id)
      router.push("/library")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this item.")
    }
  }

  async function copyMcpPrompt() {
    if (!system) return
    const text = `Use the "${system.name}" design system from Folio (get_system) and reuse its tokens, components, and pages.`
    try {
      await navigator.clipboard.writeText(text)
      setCopiedPrompt(true)
      window.setTimeout(() => setCopiedPrompt(false), 1600)
    } catch {
      setError("Could not copy to clipboard.")
    }
  }

  if (missing) {
    return (
      <div className="flex min-h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">This system is not in the catalog.</p>
        <Button type="button" onClick={() => router.push("/library")}>Back to systems</Button>
      </div>
    )
  }

  if (!system || !tokens) {
    return <p className="px-6 py-10 text-sm text-muted-foreground">Opening this system.</p>
  }

  const records = system.records ?? []
  const needle = query.trim().toLowerCase()
  const filtered = needle
    ? records.filter((item) => item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle))
    : records
  const components = filtered.filter((item) => item.kind === "component")
  const pages = filtered.filter((item) => item.kind === "page")

  return (
    <div className="min-h-full">
      <main className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground">
              <Link href="/library" className="underline">Library</Link> / {system.name}
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-white">{system.name}</h1>
            {system.source && (
              <details className="mt-3 max-w-xl text-xs text-zinc-400">
                <summary className="cursor-pointer text-violet-300">Source · {system.source.name} · {system.source.tokens.length} CSS variables · {Object.keys(system.source.values ?? {}).length} captured values</summary>
                <p className="mt-2 break-all">{system.source.root} · {system.source.evidence.join(" · ")}</p>
                <p className="mt-2 break-words font-mono">{system.source.tokens.join("  ")}</p>
                {Object.entries(system.source.values ?? {}).map(([key,value]) => <p key={key} className="break-all font-mono">{key} · {value}</p>)}
              </details>
            )}
            <p className="mt-2 text-sm text-muted-foreground">
              {labelFor(libraries, system.library)} · {labelFor(styling, system.styling)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{records.length} saved</Badge>
            {canDelete && <Button type="button" size="xs" variant="ghost" onClick={() => void remove()}>Delete system</Button>}
          </div>
        </div>

        <SystemPreview
          name={system.name}
          library={labelFor(libraries, system.library)}
          styling={labelFor(styling, system.styling)}
          tokens={tokens}
        />

        <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-medium">Connect from Cursor or Claude</h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            MCP access follows your workspace role and the permissions you approve. Ask your assistant about {system.name} or one of its components.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            {canEdit && <Link href={`/studio?kind=component&system=${system.id}`} className="text-sm underline">Create component with AI</Link>}
            {canEdit && <Link href={`/studio?kind=page&system=${system.id}`} className="text-sm underline">Create page with AI</Link>}
            <Link href="/integrations" className="text-sm underline">MCP settings</Link>
            <Button type="button" size="xs" variant="outline" onClick={() => void copyMcpPrompt()}>
              {copiedPrompt ? "Copied prompt" : "Copy MCP prompt"}
            </Button>
          </div>
        </section>

        <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Tokens</h2>
            <div className="flex items-center gap-2">
              {tokensSaved ? <span className="text-xs text-muted-foreground">Saved</span> : null}
              {canEdit && <Button type="button" size="xs" variant="outline" onClick={() => void saveTokens()}>Save tokens</Button>}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["canvas", "surface", "ink", "accent", "line"] as const).map((key) => (
              <label key={key} className="grid gap-1 text-xs text-muted-foreground capitalize">
                {key}
                <span className="flex items-center gap-2">
                  <input disabled={!canEdit} type="color" value={tokens[key] || "#ffffff"} onChange={(event) => setTokens({ ...tokens, [key]: event.target.value })} className="size-8 rounded border bg-background" />
                  <Input readOnly={!canEdit} value={tokens[key] || ""} onChange={(event) => setTokens({ ...tokens, [key]: event.target.value })} className="bg-background" />
                </span>
              </label>
            ))}
            {(["radius", "space", "font", "headingFont"] as const).map((key) => (
              <label key={key} className="grid gap-1 text-xs text-muted-foreground capitalize">
                {key}
                <Input readOnly={!canEdit} value={tokens[key] || ""} onChange={(event) => setTokens({ ...tokens, [key]: event.target.value })} className="bg-background" />
              </label>
            ))}
          </div>
        </section>

        {canEdit && <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-medium">Save a component or a page</h2>
          <form className="grid gap-3" onSubmit={(event) => void addRecord(event)}>
            <div className="flex flex-wrap gap-1">
              {(["component", "page"] as const).map((item) => (
                <Button key={item} type="button" size="xs" variant={kind === item ? "default" : "outline"} onClick={() => setKind(item)}>
                  {item === "component" ? "Component" : "Page"}
                </Button>
              ))}
            </div>
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={kind === "component" ? "Dropdown" : "Workspace"} required className="bg-background" />
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={kind === "component" ? "Custom dropdown for status. Options of Draft, Open, Paid." : "Login page with an email field, a password field, and a sign in button."}
              className="min-h-24 bg-background"
              required
            />
            <Textarea
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Optional reference code (JSX/TSX/props interface)"
              className="min-h-20 bg-background font-mono text-xs"
            />
            <Textarea
              value={styles}
              onChange={(event) => setStyles(event.target.value)}
              placeholder="Optional styling / CSS / Tailwind classes"
              className="min-h-16 bg-background font-mono text-xs"
            />
            <Button type="submit" disabled={pending} className="w-fit">{pending ? "Saving" : "Save"}</Button>
          </form>
        </section>}

        {records.length > 0 ? (
          <label className="grid gap-1 text-xs text-muted-foreground sm:w-72">
            Filter saved items
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or brief" className="bg-card" />
          </label>
        ) : null}

        <RecordList title="Components" empty="No components yet." items={components} systemId={system.id} />
        <RecordList title="Pages" empty="No pages yet." items={pages} systemId={system.id} />
        {error ? <p className="text-sm font-medium text-rose-400" role="alert">{error}</p> : null}
      </main>
    </div>
  )
}

function RecordList({ title, empty, items, systemId }: { title: string; empty: string; items: RecordItem[]; systemId: string }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-sm font-medium">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <Link href={`/systems/${systemId}/records/${item.id}`} className="grid gap-1 rounded-xl border bg-card px-4 py-3 hover:bg-muted">
                <span className="text-sm font-medium">{item.name}</span>
                <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
