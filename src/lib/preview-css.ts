import type { Tokens } from "./catalog"

const aliases = {
  background: "canvas", foreground: "ink", card: "surface", "card-foreground": "ink",
  primary: "accent", "primary-foreground": "accentInk", "muted-foreground": "muted",
  border: "line", ring: "accent", "accent-foreground": "accentInk",
  surface: "surface", ink: "ink", line: "line", canvas: "canvas", accent: "accent", muted: "muted",
} as const

let themePromise: Promise<string> | undefined
function loadTheme() {
  return themePromise ??= fetch("/api/preview-theme").then(response => {
    if (!response.ok) throw new Error("Preview theme unavailable")
    return response.text()
  }).catch(error => {
    themePromise = undefined
    throw error
  })
}

export async function utilities(html: string, theme = loadTheme, candidates: string[] = []) {
  const names = new Set<string>()
  for (const match of html.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    for (const name of (match[1] ?? match[2]).split(/\s+/)) {
      if (name && name.length <= 128 && names.size < 512) names.add(name)
    }
  }
  for (const name of candidates) {
    if (name.length <= 128 && names.size < 1024) names.add(name)
  }
  if (!names.size) return ""
  const [{ compile }, css] = await Promise.all([import("tailwindcss"), theme()])
  const colors = Object.keys(aliases).map(key => `--color-${key}:var(--${key});`).join("")
  const compiler = await compile(css + `\n@theme inline { ${colors} }\n@tailwind utilities;`)
  return compiler.build([...names])
}

export function previewDocument(html: string | undefined, tokens: Tokens, styles = "", classes = "") {
  if (!html) return html
  const vars = Object.entries(tokens).map(([key, value]) =>
    `--${key}:${value};--folio-${key.replace(/[A-Z]/g,c=>"-"+c.toLowerCase())}:${value};`).join("")
  const colors = Object.entries(aliases).map(([key, token]) =>
    key === token ? "" : `--${key}:var(--${token});`).join("")
  const css = `
    :root { ${vars} ${colors} }
    :where(body) { background:var(--canvas); color:var(--ink); font-family:var(--font); }
    :where(*, *::before, *::after) { box-sizing:border-box; }
    :where(svg:is(.lucide, .icon, [viewBox="0 0 24 24"], [viewBox="0 0 20 20"], [viewBox="0 0 16 16"]):not([width], [height])) {
      width:1em; height:1em;
    }
    ${classes}
    ${styles}
  `.replace(/</g, "\\3c ")
  const head = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:"><style>' + css + '</style>'
  return html.replace(/^(\s*(?:<!doctype\s+html\s*>)?\s*(?:<html[^>]*>)?\s*(?:<head[^>]*>)?)/i, prefix => prefix + head)
}
