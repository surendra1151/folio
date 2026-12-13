"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, labelFor, libraries, styling, type System } from "@/lib/catalog"
import { examples } from "@/lib/examples"

export function CatalogHome() {
  const router = useRouter()
  const [systems, setSystems] = useState<System[] | null>(null)
  const [error, setError] = useState("")
  const [name, setName] = useState("")
  const [library, setLibrary] = useState("shadcn")
  const [style, setStyle] = useState("tailwind")
  const [pending, setPending] = useState(false)

  useEffect(() => {
    api.systems().then(setSystems).catch((cause) => {
      if (cause instanceof Error && cause.message === "Sign in.") {
        router.replace("/login")
        return
      }
      setSystems([])
      setError("The catalog API is not running.")
    })
  }, [router])

  async function create(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError("")
    try {
      const system = await api.createSystem({ name, library, styling: style })
      router.push(`/systems/${system.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the system.")
      setPending(false)
    }
  }

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex items-baseline gap-3">
          <p className="font-[family-name:var(--font-fraunces)] text-2xl italic leading-none tracking-tight">Folio</p>
          <p className="hidden text-sm text-muted-foreground sm:block">Design catalog</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/account" className="text-sm text-muted-foreground">Account</Link>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              void api.logout().then(() => router.push("/login"))
            }}
          >
            Log out
          </Button>
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-5xl gap-10 px-4 py-8 sm:px-6">
        <section className="grid gap-3">
          <h1 className="font-[family-name:var(--font-fraunces)] text-4xl italic tracking-tight sm:text-5xl">
            Design it, then keep it.
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Describe a dropdown, an input, a card, or a page. Folio draws it from that brief. Save it into a design system, and ask Cursor for that same system or component. One token covers the whole account.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => router.push("/design")}>Design</Button>
            {examples.map((example) => (
              <Button key={example.id} type="button" size="xs" variant="outline" onClick={() => router.push(`/design?example=${example.id}`)}>
                {example.label}
              </Button>
            ))}
          </div>
        </section>

        <section className="grid gap-4 rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-medium">New system</h2>
          <form className="grid gap-3 sm:grid-cols-[1fr_160px_160px_auto] sm:items-end" onSubmit={(event) => void create(event)}>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Name
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Northwind" required className="bg-background" />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Library
              <select value={library} onChange={(event) => setLibrary(event.target.value)} className="h-8 rounded-lg border bg-background px-2 text-sm">
                {libraries.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Styling
              <select value={style} onChange={(event) => setStyle(event.target.value)} className="h-8 rounded-lg border bg-background px-2 text-sm">
                {styling.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={pending || name.trim().length === 0}>
              {pending ? "Creating" : "Create"}
            </Button>
          </form>
          {error ? <p className="text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
        </section>

        <section className="grid gap-3">
          <h2 className="text-sm font-medium">Systems</h2>
          {systems === null ? (
            <p className="text-sm text-muted-foreground">Opening the catalog.</p>
          ) : systems.length === 0 ? (
            <div className="rounded-2xl border bg-card px-6 py-10">
              <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">Nothing saved yet.</p>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
                Create a system, then add the components and pages the next application should reuse.
              </p>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {systems.map((system) => (
                <li key={system.id}>
                  <button
                    type="button"
                    onClick={() => router.push(`/systems/${system.id}`)}
                    className="grid w-full gap-2 rounded-2xl border bg-card px-4 py-4 text-left hover:bg-muted"
                  >
                    <span className="font-medium">{system.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {labelFor(libraries, system.library)} · {labelFor(styling, system.styling)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  )
}
