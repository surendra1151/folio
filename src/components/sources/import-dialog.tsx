import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Check, X } from "lucide-react"
import { useWorkspaceAccess } from "../catalog/workspace-access"
import { api, type System } from "@/lib/catalog"
import type { ImportResult, SourceComponent, SourceSystem } from "@/lib/inventory"

export function ImportDialog({ candidate, components, onClose }: {
  candidate?: SourceSystem
  components: SourceComponent[]
  onClose: (imported: boolean) => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [systems, setSystems] = useState<System[]>()
  const { plan } = useWorkspaceAccess()
  const atLimit = plan?.systemLimit != null && !!systems && systems.length >= plan.systemLimit
  const [name, setName] = useState(candidate?.name ?? "")
  const [target, setTarget] = useState("")
  const [include, setInclude] = useState(false)
  const count = components.filter(c => c.snapshot).length
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<ImportResult>()

  useEffect(() => {
    const el = modal.current!
    el.showModal()
    let active = true
    api.systems().then(list => {
      if (active) setSystems(list)
    }).catch(e => { if (active) setError(e.message) })
    return () => { active = false; el.close() }
  }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError("")
    try {
      const metadata = candidate && {
        values: candidate.values, root: candidate.root, name: candidate.name, version: candidate.version,
        evidence: candidate.evidence, tokens: candidate.tokens,
      }
      setResult(await api.importSource({
        ...(target ? { systemId: target } : {
          name: name.trim(), candidate: metadata,
          library: candidate?.evidence.some(e => e.startsWith("shadcn:")) ? "shadcn" : "none",
        }),
        components: components.map(({ id, name, file, line, exports, uses, snapshot }) => ({
          snapshot: include ? snapshot : undefined,
          id, name, file, line, exports: exports.map(e => ({ name: e.name, file: e.file })), uses: uses.length,
        })),
      }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Import failed. Please retry.")
    } finally {
      setPending(false)
    }
  }

  return (
    <dialog ref={modal} aria-labelledby="import-title" onCancel={e => {
      e.preventDefault()
      if (!pending) onClose(!!result)
    }} className="m-auto w-[min(92vw,470px)] rounded-2xl border border-white/15 bg-[#131318] p-6 text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm motion-safe:animate-in motion-safe:zoom-in-95">
      <div className="mb-5 flex items-center justify-between">
        <h2 id="import-title" className="text-xl font-medium tracking-tight">{result ? "Import summary" : "Import to library"}</h2>
        <button disabled={pending} onClick={() => onClose(!!result)} aria-label="Close import" className="p-1 text-zinc-400 hover:text-white"><X size={18}/></button>
      </div>
      {result ? <div className="grid gap-4 text-sm">
        <p className="flex items-center gap-2"><Check size={18} className="text-emerald-300"/>{target ? "Existing system" : "System created"} · {result.added.length} saved</p>
        {!!result.skipped.length && <p className="break-words text-zinc-400">Already in library, skipped {result.skipped.join(", ")}.</p>}
        <Link onNavigate={() => onClose(true)} href={`/systems/${result.systemId}`} className="flex items-center gap-1 text-violet-300">View system <ArrowUpRight size={16}/></Link>
      </div> : <form onSubmit={submit} className="grid gap-4 text-sm">
        <label className="grid gap-2">Destination
          <select className="rounded-lg border border-white/15 bg-zinc-950 p-3" disabled={!systems || pending} value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">Create a new design system</option>
            {!!components.length && systems?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {atLimit && !target && <p role="status" className="text-amber-200">Design system limit reached. {components.length ? "Select an existing destination." : "Select components to import into an existing system."}</p>}
        {!target && !atLimit && <label className="grid gap-2">System name
          <input required maxLength={80} disabled={pending} value={name} onChange={e => setName(e.target.value)} className="rounded-lg border border-white/15 bg-black/50 p-3"/>
        </label>}
        <div className="max-h-32 overflow-auto text-xs leading-6 text-zinc-400">
          {components.map(c => <p key={c.id} className="break-all"><strong className="text-white">{c.name}</strong> · {c.file}</p>)}
        </div>
        {!!count && <label><input type="checkbox" checked={include} onChange={e => setInclude(e.target.checked)}/> Include source for {count} components with available static previews and literal usage examples. Only import trusted code. This fills unchanged references with matching metadata.</label>}
        <p className="text-xs leading-5 text-zinc-400">{include ? "Existing code and edits are preserved." : "Components are saved as references only."} {!target && "Recognized CSS values override Folio defaults."}</p>
        {error && <p role="alert" className="text-rose-300">{error}</p>}
        <button disabled={!systems || pending || (!target && (atLimit || !name.trim()))} className="rounded-lg bg-violet-200 p-3 font-medium text-black hover:bg-violet-100 disabled:opacity-50">
          {pending ? "Importing…" : components.length ? `Import ${components.length} component${components.length === 1 ? "" : "s"}` : "Import system only"}
        </button>
      </form>}
    </dialog>
  )
}
