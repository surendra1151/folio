"use client"

import { useWorkspaceAccess } from "../catalog/workspace-access"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { UsagePreview } from "./usage-preview"
import { LivePreview } from "@/components/catalog/live-preview"
import { api, type Contract, type RecordItem, type System } from "@/lib/catalog"

const empty: Contract = { parts: [], variants: ["default"], states: ["default"], regions: [] }

export function RecordView({ id, recordId }: { id: string; recordId: string }) {
  const router = useRouter()
  const { canEdit, canDelete, builtinOnly } = useWorkspaceAccess()
  const [record, setRecord] = useState<RecordItem | null>(null)
  const [system, setSystem] = useState<System | null>(null)
  const [missing, setMissing] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [contract, setContract] = useState<Contract>(empty)
  const [instruction, setInstruction] = useState("")
  const [revising, setRevising] = useState(false)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    api.record(recordId).then((next) => {
      if (!active) return
      setRecord(next)
      setName(next.name)
      setDescription(next.description)
      setContract({ ...empty, ...next.contract })
    }).catch((cause) => {
      if (!active) return
      if (cause instanceof Error && cause.message === "Sign in.") {
        router.replace("/login")
        return
      }
      setMissing(true)
    })
    api.system(id).then((next) => {
      if (active) setSystem(next)
    }).catch((cause) => {
      if (active && cause instanceof Error && cause.message === "Sign in.") {
        router.replace("/login")
      }
    })
    return () => {
      active = false
    }
  }, [recordId, id, router])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setError("")
    setSaved(false)
    try {
      const next = await api.updateRecord(recordId, { name, description, contract, expectedUpdatedAt: record?.updatedAt, syncScene: true })
      setRecord(next)
      setContract({ ...empty, ...next.contract })
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.")
    }
  }

  async function revise(event: React.FormEvent) {
    event.preventDefault()
    if (!record || instruction.trim().length < 3) return
    setRevising(true)
    setError("")
    setSaved(false)
    try {
      const designed = await api.design(
        description || record.description,
        instruction.trim(),
        {
          name: name || record.name,
          kind: record.kind,
          description: description || record.description,
          contract,
          components: [],
        },
        { kind: record.kind, systemId: id, useBuiltin: builtinOnly },
      )
      if (designed.kind === "system") return
      const nextContract: Contract = {
        ...designed.contract,
        ...(contract.code && !designed.contract.code ? { code: contract.code } : {}),
        ...(contract.styles && !designed.contract.styles ? { styles: contract.styles } : {}),
      }
      setContract(nextContract)
      setInstruction("")
      const next = await api.updateRecord(recordId, { name, description, contract: nextContract, components: designed.components, expectedUpdatedAt: record.updatedAt })
      setRecord(next)
      setContract({ ...empty, ...next.contract })
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revise.")
    } finally {
      setRevising(false)
    }
  }

  async function remove() {
    try {
      await api.deleteRecord(recordId)
      router.push(`/systems/${id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this item.")
    }
  }

  async function copyMcpPrompt() {
    if (!record) return
    const sysPart = system ? ` in the "${system.name}" design system` : ""
    const text = `Use the "${record.name}" ${record.kind}${sysPart} from Folio (get_record) and reuse its tokens, contract, and reference code.`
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
        <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">This record is not in the catalog.</p>
        <Button type="button" onClick={() => router.push(`/systems/${id}`)}>Back to the system</Button>
      </div>
    )
  }

  if (!record) {
    return <p className="px-6 py-10 text-sm text-muted-foreground">Opening this record.</p>
  }

  const component = record.kind === "component"
  const systemComponents = (system?.records ?? []).filter((item) => item.kind === "component")

  return (
    <div className="min-h-full">
      <main className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground">
              <Link href="/library" className="underline">Library</Link> /{" "}
              <Link href={`/systems/${id}`} className="underline">{system?.name ?? "System"}</Link> / {record.kind}
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-white">{name || record.name}</h1>
            {record.source && (
              <details className="mt-3 text-xs text-zinc-400">
                <summary className="cursor-pointer break-all text-violet-300">{record.source.file}:{record.source.line} · {record.source.uses} JSX uses</summary>
                {record.source.exports.map((e, i) => <p key={i} className="mt-2 break-all font-mono">{e.name} · {e.file}</p>)}
              </details>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" size="xs" variant="outline" onClick={() => void copyMcpPrompt()}>
              {copiedPrompt ? "Copied prompt" : "Copy MCP prompt"}
            </Button>
            {canDelete && <Button type="button" size="xs" variant="ghost" onClick={() => void remove()}>Delete</Button>}
          </div>
        </div>
        {system?.tokens && (contract.previewHtml || contract.scene || contract.code && contract.regions.some(r=>r.componentId)) ? (
          record.source && contract.previewHtml?.includes("data-folio-prop=") ?
          <UsagePreview key={record.id} examples={record.source.examples ?? []}
            title={name || record.name} contract={contract} tokens={system.tokens} /> :
          <LivePreview
            systemId={record.systemId}
            title={name || record.name}
            contract={contract}
            tokens={system.tokens}
          />
        ) : null}

        {canEdit && <form className="grid gap-2 rounded-2xl border bg-card p-4" onSubmit={(event) => void revise(event)}>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Revise this {record.kind}
            <Input
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
              placeholder={component ? "Add a phone number or drop a button" : "Add a footer button"}
              className="bg-background"
            />
          </label>
          <Button type="submit" size="xs" variant="outline" className="w-fit" disabled={revising || instruction.trim().length < 3}>
            {revising ? "Revising" : "Revise and save"}
          </Button>
        </form>}

        <form onSubmit={(event) => void save(event)}>
          <fieldset disabled={!canEdit} className="grid min-w-0 gap-5">
          <label className="grid gap-1 text-sm">
            Name
            <Input value={name} onChange={(event) => setName(event.target.value)} required className="bg-card" />
          </label>
          <label className="grid gap-1 text-sm">
            Description
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} required className="min-h-28 bg-card" />
          </label>

          {component ? (
            <>
              <ListEditor
                title="Parts"
                hint="The pieces of the component. A dropdown is a trigger, a menu, and an item."
                rows={contract.parts}
                columns={["name", "role"]}
                onChange={(parts) => setContract({ ...contract, parts })}
              />
              <Chips title="Variants" values={contract.variants} onChange={(variants) => setContract({ ...contract, variants })} />
              <Chips title="States" values={contract.states} onChange={(states) => setContract({ ...contract, states })} />
            </>
          ) : (
            <>
              <ListEditor
                title="Regions"
                hint="Each region names the component that fills it."
                rows={contract.regions}
                columns={["name", "component"]}
                onChange={(regions) => setContract({ ...contract, regions })}
              />
              {contract.regions.length > 0 && systemComponents.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {contract.regions.map((region, index) => {
                    const match = systemComponents.find((c) => c.name.toLowerCase() === region.component.toLowerCase())
                    if (!match) return null
                    return (
                      <Link
                        key={`${region.name}-${index}`}
                        href={`/systems/${id}/records/${match.id}`}
                        className="rounded-full border bg-card px-2.5 py-1 text-xs underline"
                      >
                        {region.name}: {match.name}
                      </Link>
                    )
                  })}
                </div>
              ) : null}
            </>
          )}

          <label className="grid gap-1 text-sm">
            Reference code (optional)
            <Textarea
              value={contract.code ?? ""}
              onChange={(event) => setContract({ ...contract, code: event.target.value })}
              placeholder="Paste JSX/TSX or interface code you want AI tools to reuse verbatim."
              className="min-h-36 bg-card font-mono text-xs"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Styling / CSS (optional)
            <Textarea
              value={contract.styles ?? ""}
              onChange={(event) => setContract({ ...contract, styles: event.target.value })}
              placeholder="Paste CSS, Tailwind classes, or styling notes."
              className="min-h-24 bg-card font-mono text-xs"
            />
          </label>

          <div className="flex items-center gap-3">
            {canEdit && <Button type="submit">Save</Button>}
            {saved ? <p className="text-sm text-muted-foreground">Saved. MCP will return this contract.</p> : null}
          </div>
          </fieldset>
          {error ? <p className="text-sm font-medium text-rose-400" role="alert">{error}</p> : null}
        </form>
      </main>
    </div>
  )
}

function Chips({ title, values, onChange }: { title: string; values: string[]; onChange: (values: string[]) => void }) {
  const [draft, setDraft] = useState("")
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">{title}</legend>
      <div className="flex flex-wrap gap-1">
        {values.map((value) => (
          <button key={value} type="button" className="rounded-full border bg-card px-2.5 py-1 text-xs" onClick={() => onChange(values.filter((item) => item !== value))}>
            {value}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add one" className="bg-card" />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const next = draft.trim()
            if (!next || values.includes(next)) return
            onChange([...values, next])
            setDraft("")
          }}
        >
          Add
        </Button>
      </div>
    </fieldset>
  )
}

function ListEditor<T extends Record<string, string>>({
  title,
  hint,
  rows,
  columns,
  onChange,
}: {
  title: string
  hint: string
  rows: T[]
  columns: (keyof T)[]
  onChange: (rows: T[]) => void
}) {
  function update(index: number, key: keyof T, value: string) {
    onChange(rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)))
  }
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">{title}</legend>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {rows.map((row, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          {columns.map((column) => (
            <Input
              key={String(column)}
              value={row[column] ?? ""}
              placeholder={String(column)}
              onChange={(event) => update(index, column, event.target.value)}
              className="bg-card"
            />
          ))}
          <Button type="button" variant="ghost" onClick={() => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}>
            Remove
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        onClick={() => onChange([...rows, Object.fromEntries(columns.map((column) => [column, ""])) as T])}
      >
        Add {title.slice(0, -1).toLowerCase()}
      </Button>
    </fieldset>
  )
}
