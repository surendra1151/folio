import { useState } from "react"
import type { Contract, Tokens } from "@/lib/catalog"
import type { UsageExample } from "@/lib/inventory"
import { renderExample, sampleProps } from "@/lib/usage-preview"
import { LivePreview } from "./live-preview"

const field = "rounded-lg border border-white/15 bg-zinc-950 px-3 py-2 text-sm text-white"

export function UsagePreview({ examples, title, contract, tokens }: {
  examples: UsageExample[]; title: string; contract: Contract; tokens: Tokens
}) {
  const [index, setIndex] = useState(0)
  const [edits, setEdits] = useState<Record<string,string>>({})
  const html = contract.previewHtml ?? ""
  const defaults = sampleProps(html)
  const props = { ...defaults, ...examples[index]?.props, ...edits }
  const preview = { ...contract, previewHtml: renderExample(html, props),
    styles: ":where(body){padding:1rem;font-family:var(--font),system-ui,sans-serif;line-height:1.5}:where(h1,h2,h3,h4,h5,h6,p){margin:0;font:inherit}" + (contract.styles ?? "") }
  return <>
    <section className="grid gap-3 rounded-xl border p-4 text-xs text-zinc-400">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{examples.length ? "Repository examples" : "Sample props"} · Preview only</span>
        <button type="button" className="text-violet-300 disabled:opacity-40"
          disabled={!Object.keys(edits).length} onClick={() => setEdits({})}>Reset props</button>
      </div>
      {!!examples.length && <select aria-label="Repository example" className={field + " min-w-0 w-full"}
        value={index} onChange={e => { setIndex(Number(e.target.value)); setEdits({}) }}>
        {examples.map((example, i) => <option key={i} value={i}>
          {Object.values(example.props).join(" · ")} — {example.file}:{example.line}
        </option>)}
      </select>}
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.keys(defaults).map(key => <label key={key} className="grid min-w-0 gap-1">{key}
          <input className={field + " min-w-0"} value={props[key]} maxLength={256}
            onChange={e => setEdits({...edits, [key]: e.target.value})} />
        </label>)}
      </div>
    </section>
    <LivePreview title={title} contract={preview} tokens={tokens}/>
  </>
}
