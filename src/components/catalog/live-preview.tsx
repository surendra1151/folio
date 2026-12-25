"use client"

import { useEffect, useRef, useState } from "react"
import { ComposedPage } from "./composed-page"
import { SceneView } from "@/components/catalog/scene"
import type { Contract, Tokens } from "@/lib/catalog"

import { previewDocument, utilities } from "@/lib/preview-css"

export function LivePreview({
  title,
  contract,
  tokens,
  compact = false,
  systemId,
}: {
  title: string
  contract: Contract
  tokens: Tokens
  compact?: boolean
  systemId?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [frame, setFrame] = useState<"desk" | "phone">("desk")
  const [mode, setMode] = useState<"rich" | "structure">(contract.previewHtml ? "rich" : "structure")

  const [staticView,setStaticView] = useState(false)
  const linked = !compact && !!systemId && !!contract.code && contract.regions?.some(r=>r.componentId)
  const live = linked && !staticView
  const html = live ? undefined : contract.previewHtml
  const [compiled, setCompiled] = useState<{html: string; css: string; failed?: boolean}>()
  useEffect(() => {
    if (!html) return
    let active = true
    utilities(html).then(css => {
      if (active) setCompiled({html, css})
    }).catch(() => {
      if (active) setCompiled({html, css: "", failed: true})
    })
    return () => { active = false }
  }, [html])
  const current = compiled?.html === html ? compiled : undefined
  const documentHtml = previewDocument(html, tokens, contract.styles, current?.css)
  const hasRich = Boolean(documentHtml)
  const hasScene = Boolean(contract.scene)
  const showRich = live || hasRich && (mode === "rich" || !hasScene)

  if (compact) {
    if (hasRich) {
      return (
        <div className="aspect-[4/3] w-full overflow-hidden bg-zinc-950">
          <iframe
            title={`${title} preview`}
            sandbox=""
            srcDoc={documentHtml}
            className="pointer-events-none h-[160%] w-[160%] origin-top-left scale-[0.625] border-0"
          />
        </div>
      )
    }
    if (contract.scene) {
      return (
        <div className="canvas-grid aspect-[4/3] w-full overflow-hidden p-3">
          <div className="pointer-events-none w-[160%] origin-top-left scale-[0.625]">
            <SceneView scene={contract.scene} tokens={tokens} />
          </div>
        </div>
      )
    }
    return (
      <div className="canvas-grid flex aspect-[4/3] w-full items-center justify-center p-4 text-xs text-zinc-500">
        No visual preview
      </div>
    )
  }

  return (
    <div className="grid gap-3">
      {showRich && current?.failed && <p role="status">Tailwind styles could not load. Preview may be incomplete.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button type="button" className="rounded-full border border-white/15 px-3 py-1 hover:bg-white/10"
            onClick={() => { setExpanded(true); dialog.current?.showModal() }}>Full screen</button>
          <dialog ref={dialog} aria-label={title + " full screen preview"} onClose={() => setExpanded(false)}
            className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-zinc-950 p-0 text-white backdrop:bg-black">
            {expanded && <div className="flex h-full flex-col">
              <header className="flex items-center gap-3 border-b border-white/10 p-3">
                <strong className="mr-auto truncate">{title}</strong>
                {showRich && <button type="button" onClick={() => setFrame(frame === "phone" ? "desk" : "phone")}>
                  {frame === "phone" ? "Desktop" : "Mobile"}
                </button>}
                <button type="button" className="whitespace-nowrap rounded-lg bg-white px-3 py-2 text-black" onClick={() => dialog.current?.close()}>Exit full screen</button>
              </header>
              {live ? <ComposedPage expanded title={title} systemId={systemId!} contract={contract} tokens={tokens} phone={frame==="phone"}/> : showRich ? <iframe sandbox="" title={title + " expanded"} srcDoc={documentHtml}
                className="mx-auto min-h-0 max-w-full flex-1 border-0" style={{width:frame === "phone" ? 375 : "100%"}}/>
                : contract.scene && <div className="overflow-auto"><SceneView scene={contract.scene} tokens={tokens} states={contract.states} variants={contract.variants}/></div>}
            </div>}
          </dialog>
          {linked && contract.previewHtml && <button type="button" className="rounded-full border border-white/15 px-3 py-1 hover:bg-white/10"
            onClick={()=>{setStaticView(v=>!v);setMode("rich")}}>{live ? "View static HTML" : "View live React"}</button>}
          {hasRich && hasScene ? (
            <>
              <button
                type="button"
                onClick={() => setMode("rich")}
                className={
                  mode === "rich"
                    ? "rounded-full bg-white px-3 py-1 font-medium text-black"
                    : "rounded-full border border-white/10 bg-zinc-900 px-3 py-1 text-zinc-400 transition-colors hover:text-white"
                }
              >
                Rendered UI
              </button>
              <button
                type="button"
                onClick={() => setMode("structure")}
                className={
                  mode === "structure"
                    ? "rounded-full bg-white px-3 py-1 font-medium text-black"
                    : "rounded-full border border-white/10 bg-zinc-900 px-3 py-1 text-zinc-400 transition-colors hover:text-white"
                }
              >
                Interactive states
              </button>
            </>
          ) : null}
        </div>
        {showRich ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFrame("desk")}
              className={
                frame === "desk"
                  ? "rounded-full bg-white px-3 py-1 font-medium text-black"
                  : "rounded-full border border-white/10 bg-zinc-900 px-3 py-1 text-zinc-400 transition-colors hover:text-white"
              }
            >
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setFrame("phone")}
              className={
                frame === "phone"
                  ? "rounded-full bg-white px-3 py-1 font-medium text-black"
                  : "rounded-full border border-white/10 bg-zinc-900 px-3 py-1 text-zinc-400 transition-colors hover:text-white"
              }
            >
              Mobile
            </button>
          </div>
        ) : null}
      </div>

      {live ? <ComposedPage title={title} systemId={systemId!} contract={contract} tokens={tokens} phone={frame==="phone"}/> : showRich ? (
        <div className="canvas-grid flex justify-center overflow-hidden rounded-xl border border-white/10 p-4">
          <iframe
            title={`${title} preview`}
            sandbox=""
            srcDoc={documentHtml}
            style={{ width: frame === "phone" ? 375 : "100%", minHeight: 500 }}
            className="rounded-lg border border-white/10 bg-zinc-950 transition-all"
          />
        </div>
      ) : contract.scene ? (
        <SceneView
          scene={contract.scene}
          tokens={tokens}
          states={contract.states}
          variants={contract.variants}
        />
      ) : (
        <div className="flex min-h-48 items-center justify-center rounded-xl border border-white/10 bg-[#0e0e10] p-6 text-sm text-zinc-500">
          No preview available yet.
        </div>
      )}
    </div>
  )
}
