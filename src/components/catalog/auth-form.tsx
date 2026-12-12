"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/catalog"

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const register = mode === "register"

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError("")
    try {
      if (register) await api.register(email, password)
      else await api.login(email, password)
      router.push("/")
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.")
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b px-4 py-3 sm:px-6">
        <p className="font-[family-name:var(--font-fraunces)] text-2xl italic leading-none tracking-tight">Folio</p>
      </header>
      <main className="mx-auto grid w-full max-w-md gap-6 px-4 py-12">
        <div>
          <h1 className="font-[family-name:var(--font-fraunces)] text-4xl italic tracking-tight">
            {register ? "Create an account" : "Sign in"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Your systems, components, and pages stay on this account. Cursor and Claude use a token URL from the account page.
          </p>
        </div>
        <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
          <label className="grid gap-1 text-sm">
            Email
            <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" className="bg-card" />
          </label>
          <label className="grid gap-1 text-sm">
            Password
            <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoComplete={register ? "new-password" : "current-password"} className="bg-card" />
          </label>
          <Button type="submit" disabled={pending}>{pending ? "Working" : register ? "Create account" : "Sign in"}</Button>
          {error ? <p className="text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
        </form>
        <p className="text-sm text-muted-foreground">
          {register ? (
            <Link href="/login" className="underline">Already have an account</Link>
          ) : (
            <Link href="/register" className="underline">Create an account</Link>
          )}
        </p>
      </main>
    </div>
  )
}
