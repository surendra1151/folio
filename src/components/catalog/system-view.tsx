"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { api, labelFor, libraries, styling, type RecordItem, type System, type Tokens } from "@/lib/catalog"

export function SystemView({ id }: { id: string }) {
  const router = useRouter()
  const [system, setSystem] = useState<System | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState("")
  const [tokens, setTokens] = useState<Tokens | null>(null)
  const [kind, setKind] = useState<"component" | "page">("component")
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let active = true
    api.system(id).then((next) => {
      if (!active) return
      setSystem(next)
      setTokens(next.tokens)
    }).catch(() => {
      if (active) setMissing(true)
    })
    return () => {
      active = false
    }
  }, [id])

  async function saveTokens() {
    if (!tokens) return
    setError("")
    try {
      const next = await api.updateSystem(id, { tokens })
      setSystem((current) => current ? { ...current, tokens: next.tokens } : current)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save tokens.")
    }
  }

  async function addRecord(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError("")
    try {
      const record = await api.saveRecord(id, { kind, name, description })
      setName("")
      setDescription("")
      setPending(false)
      router.push(`/systems/${id}/records/${record.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save that.")
      setPending(false)
    }
  }

  async function remove() {
    await api.deleteSystem(id)
    router.push("/")
  }

  if (missing) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">This system is not in the catalog.</p>
        <Button type="button" onClick={() => router.push("/")}>Back to systems</Button>
      </div>
    )
  }

  if (!system || !tokens) {
    return <p className="px-6 py-10 text-sm text-muted-foreground">Opening this system.</p>
  }

  const records = system.records ?? []
  const components = records.filter((item) => item.kind === "component")
  const pages = records.filter((item) => item.kind === "page")

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="font-[family-name:var(--font-fraunces)] text-2xl italic leading-none tracking-tight">Folio</Link>
          <p className="truncate text-sm text-muted-foreground">{system.name}</p>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={() => void remove()}>Delete system</Button>
      </header>
      <main className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-fraunces)] text-4xl italic tracking-tight">{system.name}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {labelFor(libraries, system.library)} · {labelFor(styling, system.styling)}
            </p>
          </div>
          <Badge variant="outline">{records.length} saved</Badge>
        </div>

        <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-medium">Connect from Cursor or Claude</h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            The account token reaches every system you own. In Cursor, name {system.name} or one of its components. The tool reads that record and can update it.
          </p>
          <div className="flex flex-wrap gap-4">
            <Link href={`/design?system=${system.id}`} className="text-sm underline">Design into this system</Link>
            <Link href="/account" className="text-sm underline">Create a token URL</Link>
          </div>
        </section>

        <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Tokens</h2>
            <Button type="button" size="xs" variant="outline" onClick={() => void saveTokens()}>Save tokens</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(["canvas", "ink", "accent", "line"] as const).map((key) => (
              <label key={key} className="grid gap-1 text-xs text-muted-foreground capitalize">
                {key}
                <span className="flex items-center gap-2">
                  <input type="color" value={tokens[key]} onChange={(event) => setTokens({ ...tokens, [key]: event.target.value })} className="size-8 rounded border bg-background" />
                  <Input value={tokens[key]} onChange={(event) => setTokens({ ...tokens, [key]: event.target.value })} className="bg-background" />
                </span>
              </label>
            ))}
            {(["radius", "space", "font"] as const).map((key) => (
              <label key={key} className="grid gap-1 text-xs text-muted-foreground capitalize">
                {key}
                <Input value={tokens[key]} onChange={(event) => setTokens({ ...tokens, [key]: event.target.value })} className="bg-background" />
              </label>
            ))}
          </div>
        </section>

        <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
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
              placeholder={kind === "component" ? "A trigger, a menu, and items. One item is selected." : "A side region for the side panel, and a main region for the page content."}
              className="min-h-24 bg-background"
              required
            />
            <Button type="submit" disabled={pending} className="w-fit">{pending ? "Saving" : "Save"}</Button>
          </form>
        </section>

        <RecordList title="Components" empty="No components yet." items={components} systemId={system.id} />
        <RecordList title="Pages" empty="No pages yet." items={pages} systemId={system.id} />
        {error ? <p className="text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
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
