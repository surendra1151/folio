import type { BadgeKind, ButtonIntent, Density, Tone } from "./types"

export function buttonClass(tone: Tone, density: Density, intent: ButtonIntent) {
  const height =
    density === "compact"
      ? "h-9 px-3 text-[13px]"
      : density === "generous"
        ? "h-12 px-4 text-[15px]"
        : "h-11 px-3.5 text-sm"
  const base = `${height} inline-flex items-center justify-center rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950`

  if (intent === "primary") {
    const fill =
      tone === "warm"
        ? "bg-orange-900 text-orange-50 hover:bg-orange-950"
        : tone === "confident"
          ? "bg-teal-900 text-teal-50 hover:bg-teal-950"
          : "bg-stone-950 text-stone-50 hover:bg-stone-800"
    return `${base} ${fill}`
  }

  if (intent === "danger") {
    return `${base} bg-rose-900 text-rose-50 hover:bg-rose-950`
  }

  return `${base} bg-white text-stone-800 ring-1 ring-stone-300 hover:bg-stone-50`
}

export function surface(density: Density) {
  const pad = density === "compact" ? "p-3.5" : density === "generous" ? "p-7" : "p-5"
  return `w-full min-w-0 max-w-full rounded-2xl bg-white text-stone-950 ring-1 ring-stone-900/10 shadow-[0_18px_40px_-28px_rgba(28,25,23,0.55)] ${pad}`
}

export const eyebrow =
  "text-[11px] font-medium uppercase tracking-[0.16em] text-stone-600"
export const titleClass = "font-semibold tracking-tight text-stone-950"
export const bodyClass = "text-sm leading-relaxed text-stone-700"
export const metaClass = "text-sm text-stone-600"
export const fieldLabel = "text-sm font-medium text-stone-800"
export const fieldInput =
  "mt-1.5 h-11 w-full rounded-lg bg-white px-3 text-sm text-stone-950 ring-1 ring-stone-300 outline-none placeholder:text-stone-500 focus-visible:ring-2 focus-visible:ring-stone-950"

export function titleSize(density: Density) {
  if (density === "compact") return "text-base"
  if (density === "generous") return "text-2xl"
  return "text-lg"
}

export function badgeClass(kind: BadgeKind) {
  if (kind === "warn") {
    return "inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-950"
  }
  if (kind === "good") {
    return "inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-950"
  }
  if (kind === "bad") {
    return "inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-950"
  }
  return "inline-flex items-center rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700"
}

export function toneButtonColors(tone: Tone) {
  if (tone === "warm") return { fg: "#fff7ed", bg: "#7c2d12" }
  if (tone === "confident") return { fg: "#f0fdfa", bg: "#134e4a" }
  return { fg: "#fafaf9", bg: "#1c1917" }
}

export function badgeColors(kind: BadgeKind) {
  if (kind === "warn") return { fg: "#451a03", bg: "#fef3c7" }
  if (kind === "good") return { fg: "#022c22", bg: "#d1fae5" }
  if (kind === "bad") return { fg: "#4c0519", bg: "#ffe4e6" }
  return { fg: "#44403c", bg: "#f5f5f4" }
}
