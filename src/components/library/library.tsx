"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { PreviewNode } from "@/components/studio/preview"
import { requestComposition } from "@/lib/compose-client"
import { examples } from "@/lib/examples"
import { createPiece, deletePiece, duplicatePiece, useLibrary, type Piece } from "@/lib/library"
import type { Scenario } from "@/lib/compose"

const filters: { id: Scenario | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "card", label: "Card" },
  { id: "form", label: "Form" },
  { id: "list", label: "List" },
  { id: "dashboard", label: "Dashboard" },
  { id: "pricing", label: "Pricing" },
  { id: "empty", label: "Empty" },
  { id: "dialog", label: "Dialog" },
  { id: "stats", label: "Stats" },
  { id: "banner", label: "Banner" },
]

function when(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso))
}

export function Library() {
  const router = useRouter()
  const library = useLibrary()
  const [prompt, setPrompt] = useState("")
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Scenario | "all">("all")
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle")
  const [error, setError] = useState("")
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return library.pieces.filter((piece) => {
      const revision = piece.revisions.at(-1)
      if (!revision) return false
      if (filter !== "all" && revision.flags.scenario !== filter) return false
      if (!needle) return true
      return (
        piece.title.toLowerCase().includes(needle) ||
        piece.prompt.toLowerCase().includes(needle) ||
        revision.name.toLowerCase().includes(needle)
      )
    })
  }, [library.pieces, query, filter])

  async function compose(nextPrompt: string) {
    const brief = nextPrompt.trim()
    if (brief.length < 8) {
      setStatus("error")
      setError("Describe the component in a sentence.")
      return
    }
    setStatus("loading")
    setError("")
    try {
      const result = await requestComposition({ prompt: brief, mode: "create" })
      if (!result.facet) {
        setStatus("error")
        setError(result.error)
        return
      }
      const piece = createPiece({ prompt: brief, revision: result.facet })
      setPrompt("")
      setStatus("idle")
      router.push(`/g/${piece.id}`)
    } catch {
      setStatus("error")
      setError("Folio couldn't reach the design model.")
    }
  }

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex items-baseline gap-3">
          <p className="font-[family-name:var(--font-fraunces)] text-2xl leading-none tracking-tight italic">
            Folio
          </p>
          <p className="hidden text-sm text-muted-foreground sm:block">Component studio</p>
        </div>
        <Badge variant="outline">Saved in this browser</Badge>
      </header>

        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-6 pb-24 sm:px-6 sm:py-8">
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void compose(prompt)
            }}
          >
            <div className="grid gap-2">
              <label htmlFor="new-brief" className="text-sm font-medium">
                New piece
              </label>
              <Textarea
                id="new-brief"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="A quiet billing card for an overdue invoice, with the amount and one pay action."
                className="min-h-28 bg-card"
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault()
                    void compose(prompt)
                  }
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={status === "loading"}>
                {status === "loading" ? "Composing" : "Compose"}
              </Button>
              <p className="text-xs text-muted-foreground">
                A piece is one component, its states, and the revisions you keep.
              </p>
            </div>
            {status === "error" ? (
              <p className="text-sm font-medium text-rose-800" role="alert">
                {error}
              </p>
            ) : null}
          </form>

          <div className="grid gap-2">
            <p className="text-sm font-medium">Start from a brief</p>
            <div className="grid gap-1.5">
              {examples.slice(0, 4).map((example) => (
                <button
                  key={example.label}
                  type="button"
                  disabled={status === "loading"}
                  className="rounded-lg border bg-card px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                  onClick={() => void compose(example.prompt)}
                >
                  <span className="block font-medium">{example.label}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {example.prompt}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="grid gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-sm font-medium">Library</h1>
              <p className="text-xs text-muted-foreground">
                {library.ready
                  ? `${library.pieces.length} ${library.pieces.length === 1 ? "piece" : "pieces"}`
                  : "Opening the library"}
              </p>
            </div>
            <label className="grid gap-1 text-xs text-muted-foreground sm:w-64">
              Search
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name or brief"
                className="bg-card"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by scenario">
            {filters.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="xs"
                variant={filter === item.id ? "default" : "outline"}
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>

          {!library.ready ? (
            <p className="text-sm text-muted-foreground">Opening the pieces saved in this browser.</p>
          ) : visible.length === 0 ? (
            <div className="rounded-2xl border bg-card px-6 py-10">
              <p className="font-[family-name:var(--font-fraunces)] text-3xl italic tracking-tight">
                {library.pieces.length === 0 ? "Nothing saved yet." : "Nothing matches."}
              </p>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
                {library.pieces.length === 0
                  ? "Compose a component from a brief. It stays in this browser with its revisions, so you can leave and come back to the same specimen."
                  : "Clear the search or choose All to see the rest of the library."}
              </p>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {visible.map((piece) => (
                <PieceCard
                  key={piece.id}
                  piece={piece}
                  confirmDelete={pendingDelete === piece.id}
                  onOpen={() => router.push(`/g/${piece.id}`)}
                  onDuplicate={() => {
                    const copy = duplicatePiece(piece.id)
                    if (copy) router.push(`/g/${copy.id}`)
                  }}
                  onAskDelete={() => setPendingDelete(piece.id)}
                  onCancelDelete={() => setPendingDelete(null)}
                  onDelete={() => {
                    deletePiece(piece.id)
                    setPendingDelete(null)
                  }}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

function PieceCard({
  piece,
  confirmDelete,
  onOpen,
  onDuplicate,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  piece: Piece
  confirmDelete: boolean
  onOpen: () => void
  onDuplicate: () => void
  onAskDelete: () => void
  onCancelDelete: () => void
  onDelete: () => void
}) {
  const revision = piece.revisions.at(-1)
  if (!revision) return null
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card">
      <div
        role="link"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            onOpen()
          }
        }}
        className="block min-w-0 cursor-pointer text-left"
      >
        <div className="canvas-grid h-44 overflow-hidden p-4">
          <div className="pointer-events-none w-[160%] origin-top-left scale-[0.62]" aria-hidden="true">
            <PreviewNode node={revision.views.default} />
          </div>
        </div>
        <div className="grid gap-1 px-4 pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-medium">{piece.title}</p>
            <Badge variant="outline">{revision.flags.scenario}</Badge>
          </div>
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{piece.prompt}</p>
          <p className="text-xs text-muted-foreground">
            {piece.revisions.length} {piece.revisions.length === 1 ? "revision" : "revisions"} · {when(piece.updatedAt)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 px-4 py-3">
        <Button type="button" size="xs" onClick={onOpen}>
          Open
        </Button>
        <Button type="button" size="xs" variant="outline" onClick={onDuplicate}>
          Duplicate
        </Button>
        {confirmDelete ? (
          <>
            <Button type="button" size="xs" variant="destructive" onClick={onDelete}>
              Delete
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={onCancelDelete}>
              Keep
            </Button>
          </>
        ) : (
          <Button type="button" size="xs" variant="ghost" onClick={onAskDelete}>
            Delete
          </Button>
        )}
      </div>
    </li>
  )
}
