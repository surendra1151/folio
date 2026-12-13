"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { api } from "@/lib/catalog"

export function Account() {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [active, setActive] = useState(false)
  const [url, setUrl] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    api.me().then((user) => setEmail(user.email)).catch(() => undefined)
    api.tokenStatus().then((status) => setActive(status.active)).catch(() => undefined)
  }, [])

  async function connect() {
    setError("")
    try {
      const issued = await api.issueToken()
      setUrl(issued.url)
      setActive(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a token URL.")
    }
  }

  async function revoke() {
    await api.revokeToken()
    setActive(false)
    setUrl("")
  }

  async function logout() {
    await api.logout()
    router.push("/login")
    router.refresh()
  }

  const config = url
    ? `{
  "mcpServers": {
    "folio": {
      "type": "http",
      "url": ${JSON.stringify(url)}
    }
  }
}`
    : ""

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <Link href="/" className="font-[family-name:var(--font-fraunces)] text-2xl italic leading-none tracking-tight">Folio</Link>
        <Button type="button" size="xs" variant="ghost" onClick={() => void logout()}>Log out</Button>
      </header>
      <main className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-8">
        <div>
          <h1 className="font-[family-name:var(--font-fraunces)] text-4xl italic tracking-tight">Account</h1>
          <p className="mt-2 text-sm text-muted-foreground">{email}</p>
        </div>
        <section className="grid gap-3 rounded-2xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-medium">MCP token URL</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            One URL for this Folio account. It is not a token per design system. Cursor or Claude signs in as {email || "you"}, then you name the system, the component, or the page. A new URL replaces the previous one. The secret is shown once.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void connect()}>{active ? "Replace token URL" : "Create token URL"}</Button>
            {active ? <Button type="button" variant="outline" onClick={() => void revoke()}>Revoke</Button> : null}
          </div>
          {config ? <pre className="overflow-auto whitespace-pre-wrap break-all rounded-lg bg-stone-950 p-3 text-xs leading-relaxed text-stone-100">{config}</pre> : null}
          {active && !url ? <p className="text-xs text-muted-foreground">A token URL is active. Replace it to see a new one.</p> : null}
          {error ? <p className="text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
        </section>
      </main>
    </div>
  )
}
