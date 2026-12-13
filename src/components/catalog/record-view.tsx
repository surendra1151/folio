"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SceneView } from "@/components/catalog/scene"
import { api, type Contract, type RecordItem, type Tokens } from "@/lib/catalog"

const empty: Contract = { parts: [], variants: ["default"], states: ["default"], regions: [] }

export function RecordView({ id, recordId }: { id: string; recordId: string }) {
  const router = useRouter()
  const [record, setRecord] = useState<RecordItem | null>(null)
  const [missing, setMissing] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [contract, setContract] = useState<Contract>(empty)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [tokens, setTokens] = useState<Tokens | null>(null)

  useEffect(() => {
    api.record(recordId).then((next) => {
      setRecord(next)
      setName(next.name)
      setDescription(next.description)
      setContract({ ...empty, ...next.contract })
    }).catch(() => setMissing(true))
    api.system(id).then((system) => setTokens(system.tokens)).catch(() => undefined)
  }, [recordId, id])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setError("")
    setSaved(false)
    try {
      const next = await api.updateRecord(recordId, { name, description, contract })
      setRecord(next)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.")
    }
  }

  async function remove() {
    await api.deleteRecord(recordId)
    router.push(`/systems/${id}`)
  }

  if (missing) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="font-[family-name:var(--font-fraunces)] text-3xl italic">This record is not in the catalog.</p>
        <Button type="button" onClick={() => router.push(`/systems/${id}`)}>Back to the system</Button>
      </div>
    )
  }

  if (!record) {
    return <p className="px-6 py-10 text-sm text-muted-foreground">Opening this record.</p>
  }

  const component = record.kind === "component"

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/" className="font-[family-name:var(--font-fraunces)] text-2xl italic leading-none tracking-tight">Folio</Link>
          <Link href={`/systems/${id}`} className="truncate text-sm text-muted-foreground">System</Link>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={() => void remove()}>Delete</Button>
      </header>
      <main className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8 sm:px-6">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">{record.kind}</p>
          <h1 className="font-[family-name:var(--font-fraunces)] text-4xl italic tracking-tight">{name || record.name}</h1>
        </div>
        {contract.scene && tokens ? <SceneView scene={contract.scene} tokens={tokens} /> : null}
        <form className="grid gap-5" onSubmit={(event) => void save(event)}>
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
            <ListEditor
              title="Regions"
              hint="Each region names the component that fills it."
              rows={contract.regions}
              columns={["name", "component"]}
              onChange={(regions) => setContract({ ...contract, regions })}
            />
          )}

          <div className="flex items-center gap-3">
            <Button type="submit">Save</Button>
            {saved ? <p className="text-sm text-muted-foreground">Saved. MCP will return this contract.</p> : null}
          </div>
          {error ? <p className="text-sm font-medium text-rose-800" role="alert">{error}</p> : null}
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
