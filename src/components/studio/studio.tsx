"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { PreviewNode } from "@/components/studio/preview"
import { requestComposition } from "@/lib/compose-client"
import type { Density, Facet, Tone, ViewName } from "@/lib/compose"
import { examples } from "@/lib/examples"
import { deletePiece, duplicatePiece, updatePiece, useLibrary, type Piece } from "@/lib/library"
import { cn } from "cn"

type Choice<T extends string> = { id: T; label: string }

const tones: Choice<Tone | "auto">[] = [
  { id: "auto", label: "Auto" },
  { id: "quiet", label: "Quiet" },
  { id: "confident", label: "Confident" },
  { id: "warm", label: "Warm" },
]

const densities: Choice<Density | "auto">[] = [
  { id: "auto", label: "Auto" },
  { id: "compact", label: "Compact" },
  { id: "regular", label: "Regular" },
  { id: "generous", label: "Generous" },
]

const views: Choice<ViewName>[] = [
  { id: "default", label: "Default" },
  { id: "empty", label: "Empty" },
  { id: "loading", label: "Loading" },
  { id: "error", label: "Error" },
]

const levelTone = {
  pass: "text-emerald-800",
  note: "text-stone-600",
  warn: "text-amber-900",
} as const

function StudioSession({ piece }: { piece: Piece }) {
  const router = useRouter()
  const pieceId = piece.id
  const [prompt, setPrompt] = useState(piece.prompt)
  const [title, setTitle] = useState(piece.title)
  const [instruction, setInstruction] = useState("")
  const [tone, setTone] = useState<Tone | "auto">("auto")
  const [density, setDensity] = useState<Density | "auto">("auto")
  const [facets, setFacets] = useState<Facet[]>(piece.revisions)
  const [active, setActive] = useState(() => Math.max(piece.revisions.length - 1, 0))
  const [view, setView] = useState<ViewName>("default")
  const [frame, setFrame] = useState<"desk" | "phone">("desk")
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle")
  const [error, setError] = useState("")
  const [copied, setCopied] = useState(false)
  const [panel, setPanel] = useState("code")

  const facet = facets[active]
  const tree = facet?.views[view]

  const statusText = useMemo(() => {
    if (status === "loading") return "Planning the component."
    if (status === "error") return error
    if (facet) return facet.revisionNote
    return "Saved in this browser."
  }, [status, error, facet])

  async function run(mode: "create" | "revise", nextPrompt = prompt) {
    if (mode === "create" && nextPrompt.trim().length < 8) {
      setStatus("error")
      setError("Describe the component in a sentence.")
      return
    }
    if (mode === "revise" && instruction.trim().length < 3) {
      setStatus("error")
      setError("Say what should change in this revision.")
      return
    }
    setStatus("loading")
    setError("")
    setCopied(false)
    try {
      const result = await requestComposition({
        prompt: nextPrompt,
        instruction: mode === "revise" ? instruction : "",
        tone: tone === "auto" ? undefined : tone,
        density: density === "auto" ? undefined : density,
        mode,
        previous: mode === "revise" ? facet?.flags : undefined,
      })
      if (!result.facet) {
        setStatus("error")
        setError(result.error ?? "The component didn't come back.")
        return
      }
      const nextRevisions = mode === "create" ? [result.facet] : [...facets, result.facet]
      const nextActive = nextRevisions.length - 1
      const nextTitle = facet && title.trim() && title.trim() !== facet.name ? title.trim() : result.facet.name
      setPrompt(nextPrompt)
      setTitle(nextTitle)
      setFacets(nextRevisions)
      setActive(nextActive)
      setView("default")
      setInstruction("")
      updatePiece(pieceId, {
        prompt: nextPrompt,
        title: nextTitle,
        revisions: nextRevisions,
        active: nextActive,
      })
      setStatus("idle")
    } catch {
      setStatus("error")
      setError("The studio couldn't reach the design model.")
    }
  }

  async function copySource() {
    if (!facet) return
    try {
      await navigator.clipboard.writeText(facet.source)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
      setError("The browser blocked clipboard access.")
      setStatus("error")
    }
  }

  function downloadSource() {
    if (!facet) return
    const file = new File([facet.source], `${facet.name}.tsx`, { type: "text/plain" })
    const url = URL.createObjectURL(file)
    const link = document.createElement("a")
    link.href = url
    link.download = file.name
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex min-h-dvh w-full min-w-0 flex-col overflow-x-hidden bg-background text-foreground lg:h-dvh lg:overflow-hidden">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="font-[family-name:var(--font-fraunces)] text-2xl leading-none tracking-tight italic"
          >
            Folio
          </Link>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Piece title</span>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={(event) => {
                const next = event.currentTarget.value.trim() || facet?.name || "Untitled"
                setTitle(next)
                updatePiece(pieceId, { title: next })
              }}
              className="h-8 border-transparent bg-transparent shadow-none"
            />
          </label>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger
              className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground"
            >
              On-device
            </TooltipTrigger>
            <TooltipContent>
              The brief is planned in this browser and the piece is saved here. It is not sent to a model provider.
            </TooltipContent>
          </Tooltip>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => {
              const copy = duplicatePiece(pieceId)
              if (copy) router.push(`/g/${copy.id}`)
            }}
          >
            Duplicate
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              deletePiece(pieceId)
              router.push("/")
            }}
          >
            Delete
          </Button>
        </div>
      </header>

      <div className="grid w-full min-w-0 flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[300px_minmax(0,1fr)_340px] lg:overflow-hidden">
        <aside className="order-2 min-w-0 border-b lg:order-none lg:overflow-y-auto lg:border-r lg:border-b-0">
          <form
            className="grid gap-4 p-4 pb-16 sm:p-5 lg:pb-5"
            onSubmit={(event) => {
              event.preventDefault()
              void run("create")
            }}
          >
            <div className="grid gap-2">
              <label htmlFor="brief" className="text-sm font-medium">
                Brief
              </label>
              <Textarea
                id="brief"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="A quiet billing card for an overdue invoice, with the amount and one pay action."
                className="min-h-32 bg-card"
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault()
                    void run("create")
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">
                Compose starts a new series. Cmd or Ctrl Enter from the brief.
              </p>
            </div>

            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">Tone</legend>
              <div className="flex flex-wrap gap-1">
                {tones.map((option) => (
                  <Button
                    key={option.id}
                    type="button"
                    size="xs"
                    variant={tone === option.id ? "default" : "outline"}
                    aria-pressed={tone === option.id}
                    onClick={() => setTone(option.id)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </fieldset>

            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">Density</legend>
              <div className="flex flex-wrap gap-1">
                {densities.map((option) => (
                  <Button
                    key={option.id}
                    type="button"
                    size="xs"
                    variant={density === option.id ? "default" : "outline"}
                    aria-pressed={density === option.id}
                    onClick={() => setDensity(option.id)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </fieldset>

            <Button type="submit" disabled={status === "loading"}>
              {facets.length ? "Compose again" : "Compose"}
            </Button>
            {status === "error" ? (
              <p className="text-sm font-medium text-rose-800" role="alert">
                {error}
              </p>
            ) : null}

            <div className="grid gap-2">
              <p className="text-sm font-medium">Start from a brief</p>
              <div className="grid gap-1.5">
                {examples.map((example) => (
                  <button
                    key={example.label}
                    type="button"
                    className="rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
                    onClick={() => void run("create", example.prompt)}
                    disabled={status === "loading"}
                  >
                    <span className="block font-medium">{example.label}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                      {example.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </form>
        </aside>

        <main className="order-1 flex min-h-[32rem] min-w-0 flex-col lg:order-none lg:min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {facet ? facet.name : "Canvas"}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {facet ? facet.summary : "Nothing composed yet"}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant={frame === "desk" ? "default" : "outline"}
                aria-pressed={frame === "desk"}
                onClick={() => setFrame("desk")}
              >
                Desk
              </Button>
              <Button
                type="button"
                size="xs"
                variant={frame === "phone" ? "default" : "outline"}
                aria-pressed={frame === "phone"}
                onClick={() => setFrame("phone")}
              >
                Phone
              </Button>
            </div>
          </div>

          {facet ? (
            <div className="flex flex-wrap items-center gap-1 border-b px-4 py-2 sm:px-5">
              {views.map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  size="xs"
                  variant={view === option.id ? "secondary" : "ghost"}
                  aria-pressed={view === option.id}
                  onClick={() => setView(option.id)}
                >
                  {option.label}
                </Button>
              ))}
              <Separator orientation="vertical" className="mx-1 hidden h-4 sm:block" />
              <div className="flex flex-wrap gap-1">
                {facets.map((item, index) => (
                  <Button
                    key={item.id}
                    type="button"
                    size="xs"
                    variant={index === active ? "outline" : "ghost"}
                    aria-pressed={index === active}
                    onClick={() => {
                      setActive(index)
                      setView("default")
                    }}
                  >
                    Rev {index + 1}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <div
            className="canvas-grid flex w-full min-w-0 flex-1 items-start justify-center overflow-auto p-4 sm:p-8"
            aria-busy={status === "loading"}
          >
            <div
              className={cn(
                "@container w-full min-w-0 max-w-full transition-opacity",
                frame === "phone" ? "max-w-[390px]" : "max-w-3xl",
                status === "loading" && "opacity-60",
              )}
            >
              {tree ? (
                <PreviewNode key={`${facet?.id ?? "empty"}-${view}`} node={tree} />
              ) : (
                <div className="mx-auto max-w-md rounded-2xl bg-card px-6 py-10 text-center ring-1 ring-stone-900/10">
                  <p className="font-[family-name:var(--font-fraunces)] text-3xl italic tracking-tight">
                    Nothing on the canvas yet.
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    Write a brief, or start from one beside the canvas. Folio plans the
                    anatomy, renders every state, and keeps the piece in this browser.
                  </p>
                </div>
              )}
            </div>
          </div>
          <p
            className={cn(
              "border-t px-4 py-2 text-xs sm:px-5",
              status === "error" ? "font-medium text-rose-800" : "text-muted-foreground",
            )}
            aria-live="polite"
          >
            {statusText}
          </p>
        </main>

        <aside className="order-3 min-w-0 border-t pb-16 lg:overflow-y-auto lg:border-t-0 lg:border-l lg:pb-0">
          <div className="grid gap-4 p-4 sm:p-5">
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void run("revise")
              }}
            >
              <label htmlFor="revision" className="text-sm font-medium">
                Revise {facet ? `revision ${active + 1}` : "the component"}
              </label>
              <Textarea
                id="revision"
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                placeholder="Make it warmer, drop the badge, or turn it into a list."
                className="min-h-20 bg-card"
                disabled={!facet || status === "loading"}
              />
              <Button
                type="submit"
                variant="outline"
                disabled={!facet || status === "loading" || instruction.trim().length < 3}
              >
                Revise
              </Button>
            </form>

            <Tabs value={panel} onValueChange={setPanel}>
              <TabsList className="w-full">
                <TabsTrigger value="code">Code</TabsTrigger>
                <TabsTrigger value="anatomy">Anatomy</TabsTrigger>
                <TabsTrigger value="critique">Critique</TabsTrigger>
                <TabsTrigger value="access">Access</TabsTrigger>
              </TabsList>

              <TabsContent value="code" className="pt-3">
                {facet ? (
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        {facet.name}.tsx · view prop for each state
                      </p>
                      <div className="flex gap-1">
                        <Button type="button" size="xs" variant="outline" onClick={() => void copySource()}>
                          {copied ? "Copied" : "Copy"}
                        </Button>
                        <Button type="button" size="xs" variant="outline" onClick={downloadSource}>
                          Download
                        </Button>
                      </div>
                    </div>
                    <pre className="max-h-[28rem] max-w-full overflow-auto rounded-lg bg-stone-950 p-3 text-[11px] leading-relaxed text-stone-100">
                      <code>{facet.source}</code>
                    </pre>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Preview inputs are live. The copied component is the same tree.
                      The preview form swallows submit so the studio stays put.
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    The React shows up beside the preview, after a brief.
                  </p>
                )}
              </TabsContent>

              <TabsContent value="anatomy" className="pt-3">
                {facet ? (
                  <ul className="grid gap-3">
                    {facet.anatomy.map((part) => (
                      <li key={part.part}>
                        <p className="text-sm font-medium">{part.part}</p>
                        <p className="text-sm text-muted-foreground">{part.role}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Anatomy is read off the component that gets composed.
                  </p>
                )}
              </TabsContent>

              <TabsContent value="critique" className="pt-3">
                {facet ? (
                  <ul className="grid gap-3">
                    {facet.critique.map((item) => (
                      <li key={item.title}>
                        <p className={cn("text-xs font-medium uppercase tracking-[0.14em]", levelTone[item.level])}>
                          {item.level}
                        </p>
                        <p className="mt-1 text-sm font-medium">{item.title}</p>
                        <p className="text-sm text-muted-foreground">{item.detail}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Critique lands after the first composition.
                  </p>
                )}
              </TabsContent>

              <TabsContent value="access" className="pt-3">
                {facet ? (
                  <ul className="grid gap-3">
                    {facet.a11y.map((item) => (
                      <li key={item.title}>
                        <p className={cn("text-xs font-medium uppercase tracking-[0.14em]", levelTone[item.level])}>
                          {item.level}
                        </p>
                        <p className="mt-1 text-sm font-medium">{item.title}</p>
                        <p className="text-sm text-muted-foreground">{item.detail}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Contrast, names, and target size are checked on the revision.
                  </p>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </aside>
      </div>
    </div>
  )
}

export function Studio({ pieceId }: { pieceId: string }) {
  const router = useRouter()
  const library = useLibrary()
  const piece = library.pieces.find((item) => item.id === pieceId)

  if (!library.ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-6">
        <p className="text-sm text-muted-foreground">Opening this piece.</p>
      </div>
    )
  }

  if (!piece) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">This piece is not in the library.</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          It may have been deleted in this browser. Folio only keeps what was saved here.
        </p>
        <Button type="button" onClick={() => router.push("/")}>
          Back to the library
        </Button>
      </div>
    )
  }

  return <StudioSession key={piece.id} piece={piece} />
}
