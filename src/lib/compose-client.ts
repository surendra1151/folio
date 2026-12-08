import type { Density, Facet, Flags, Tone } from "@/lib/compose"

export async function requestComposition(body: {
  prompt: string
  instruction?: string
  tone?: Tone
  density?: Density
  mode: "create" | "revise"
  previous?: Flags
}) {
  const response = await fetch("/api/compose", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  const payload = (await response.json()) as { facet?: Facet; error?: string }
  if (!response.ok || !payload.facet) {
    return { facet: null, error: payload.error ?? "The component didn't come back." }
  }
  return { facet: payload.facet, error: null }
}
