"use client"

import Link from "next/link"
import { useState } from "react"
import { ArrowRightLeft, Download, Plus, X } from "lucide-react"
import { MigrationRuns } from "@/components/catalog/migration-runs"
import type { MappingRule } from "@/lib/catalog"

const blank = { from: "", legacy: "", to: "", replacement: "" }
const fields = [
  ["from", "Legacy module", "@legacy/ui"], ["legacy", "Export", "Button"],
  ["to", "Target module", "@/components/ui/button"], ["replacement", "Export", "Button"],
] as const
const field = "mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white"

export default function Page() {
  const [repository, setRepository] = useState("")
  const [rules, setRules] = useState<MappingRule[]>([blank])
  const [error, setError] = useState("")
  function download() {
    const sources = new Set(rules.map(r => r.from + ":" + r.legacy))
    if (sources.size !== rules.length || rules.some(r => sources.has(r.to + ":" + r.replacement))) {
      setError("Use unique legacy exports and final replacements. Remove duplicate or chained mappings.")
      return
    }
    setError("")
    const url = URL.createObjectURL(new Blob([JSON.stringify({repository, rules}, null, 2)], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "folio.policy.json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <main className="mx-auto max-w-6xl space-y-8 px-5 py-10 sm:px-8">
    <header>
      <h1 className="text-3xl font-medium tracking-tight">Design system migrations</h1>
      <p className="mt-2 text-sm text-zinc-400">Map named imports, review suggested replacements and track remaining work.</p>
    </header>
    <form onSubmit={e => { e.preventDefault(); download() }} className="space-y-5 rounded-2xl border border-white/10 bg-linear-to-br from-[#1a1728] to-[#101014] p-6">
      <h2 className="flex items-center gap-2 text-lg"><ArrowRightLeft className="size-5 text-violet-300"/>Component mappings</h2>
      <label className="block max-w-sm text-xs text-zinc-300">Repository
        <input required className={field} maxLength={200} pattern="[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+" placeholder="company/product" value={repository} onChange={e => setRepository(e.target.value)} />
      </label>
      {rules.map((rule, index) => <div key={index} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_2fr_1fr_auto]">
        {fields.map(([key, label, example]) => <label key={key} className="min-w-0 text-xs text-zinc-300">{label}
          <input className={field} required placeholder={example} value={rule[key]}
            pattern={key === "from" || key === "to" ? "[@A-Za-z0-9_][@A-Za-z0-9_.\\/\\-]{0,159}" : "[A-Z][A-Za-z0-9_]{0,79}"}
            onChange={e => setRules(rules.map((r,i) => i === index ? {...r, [key]: e.target.value} : r))} />
        </label>)}
        <button type="button" disabled={rules.length === 1} aria-label={"Remove mapping " + (index + 1)} className="p-2 disabled:opacity-25"
          onClick={() => setRules(rules.filter((_,i) => i !== index))}><X className="size-4" /></button>
      </div>)}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
        <button type="button" className="flex items-center gap-2 text-violet-200" disabled={rules.length >= 100} onClick={() => setRules([...rules, blank])}><Plus className="size-4"/>Add mapping</button>
        <button className="flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-black"><Download className="size-4"/>Download policy</button>
      </div>
    </form>
    <section className="space-y-3 text-sm leading-6 text-zinc-400">
      <h2 className="font-medium text-white">Run from the Folio checkout</h2>
      <p>Save folio.policy.json in the target repository. Replace ../product with its local path.</p>
      <pre className="overflow-x-auto rounded-xl border border-white/10 bg-black p-4 text-violet-200">npm run automation -- ../product ../product/folio.policy.json .folio</pre>
      <p>Review .folio/migration.patch locally. Import .folio/report.json below and open inventory.json in <Link href="/sources" className="text-violet-200">Sources</Link>. The scanner leaves existing files untouched.</p>
    </section>
    <MigrationRuns />
  </main>
}
