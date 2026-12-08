import { buildViews, summaryFor } from "./build"
import { componentName, copyFor } from "./copy"
import { readFlags, revisionNote } from "./intent"
import { accessFor, anatomyFor, critiqueFor } from "./review"
import { emitSource } from "./source"
import type { ComposeInput, Facet } from "./types"

export type {
  AllowedTag,
  ComposeInput,
  Density,
  Facet,
  Flags,
  Finding,
  Node,
  Scenario,
  Tone,
  ViewName,
} from "./types"

export function composeFacet(input: ComposeInput): Facet {
  const flags = readFlags(input)
  const copy = copyFor(flags.domain, input.prompt)
  const views = buildViews(copy, flags)
  const name = componentName(copy.componentBase, flags.scenario)

  return {
    id: crypto.randomUUID(),
    name,
    prompt: input.prompt,
    revisionNote: revisionNote(input.mode === "revise" ? input.previous : undefined, flags),
    summary: summaryFor(copy, flags),
    flags,
    views,
    source: emitSource(name, views),
    anatomy: anatomyFor(views.default),
    critique: critiqueFor(copy, flags, views.default),
    a11y: accessFor(copy, flags, views),
    model: "On-device design model",
  }
}
