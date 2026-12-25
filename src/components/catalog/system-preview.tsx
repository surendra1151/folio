"use client"

import type { Tokens } from "@/lib/catalog"

export function SystemPreview({
  name,
  library,
  styling,
  tokens,
  compact = false,
}: {
  name: string
  library?: string
  styling?: string
  tokens: Tokens
  compact?: boolean
}) {
  const surface = tokens.surface || "#ffffff"
  const muted = tokens.muted || "#57534e"
  const accentInk = tokens.accentInk || tokens.canvas
  const headingFont = tokens.headingFont || tokens.font

  const swatches = [
    { label: "Canvas", value: tokens.canvas },
    { label: "Surface", value: surface },
    { label: "Ink", value: tokens.ink },
    { label: "Accent", value: tokens.accent },
    { label: "Line", value: tokens.line },
  ]

  return (
    <div
      className={compact ? "flex h-full flex-col justify-between gap-3 overflow-hidden p-4" : "grid gap-5 overflow-hidden p-5 sm:p-6"}
      style={{
        background: tokens.canvas,
        color: tokens.ink,
        fontFamily: `${tokens.font}, sans-serif`,
        borderRadius: compact ? 0 : tokens.radius,
        border: compact ? "0" : `1px solid ${tokens.line}`,
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p style={{ fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: muted }}>
            {[library, styling].filter(Boolean).join(" · ") || "Design system"}
          </p>
          <p style={{ fontFamily: `${headingFont}, serif`, fontSize: compact ? 20 : 26, fontWeight: 600, lineHeight: 1.15 }}>
            {name}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {swatches.map((swatch) => (
            <span
              key={swatch.label}
              title={`${swatch.label}: ${swatch.value}`}
              className="size-5 rounded-full border"
              style={{ background: swatch.value, borderColor: tokens.line }}
            />
          ))}
        </div>
      </div>

      {!compact ? (
        <div className="grid gap-2 sm:grid-cols-5">
          {swatches.map((swatch) => (
            <div
              key={swatch.label}
              className="grid gap-1.5 p-2"
              style={{
                background: surface,
                border: `1px solid ${tokens.line}`,
                borderRadius: tokens.radius,
              }}
            >
              <div className="h-7 w-full" style={{ background: swatch.value, borderRadius: `calc(${tokens.radius} * 0.6)`, border: `1px solid ${tokens.line}` }} />
              <span style={{ fontSize: 11, fontWeight: 600 }}>{swatch.label}</span>
              <span style={{ fontSize: 10, color: muted, fontFamily: "monospace" }}>{swatch.value}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div
        className="grid gap-3 p-4"
        style={{
          background: surface,
          border: `1px solid ${tokens.line}`,
          borderRadius: tokens.radius,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span style={{ fontSize: 13, fontWeight: 600 }}>Interface specimen</span>
          <span
            style={{
              fontSize: 11,
              padding: "2px 8px",
              borderRadius: tokens.radius,
              background: tokens.canvas,
              border: `1px solid ${tokens.line}`,
              color: muted,
            }}
          >
            radius {tokens.radius} · {tokens.font}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            style={{
              padding: "7px 13px",
              borderRadius: tokens.radius,
              background: tokens.accent,
              color: accentInk,
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            Primary action
          </span>
          <span
            style={{
              padding: "7px 13px",
              borderRadius: tokens.radius,
              background: surface,
              color: tokens.ink,
              border: `1px solid ${tokens.line}`,
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            Secondary
          </span>
          {!compact ? (
            <span
              style={{
                padding: "7px 10px",
                borderRadius: tokens.radius,
                color: muted,
                fontSize: 13,
              }}
            >
              Ghost
            </span>
          ) : null}
        </div>

        {!compact ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <div
              style={{
                padding: "8px 11px",
                borderRadius: tokens.radius,
                border: `1px solid ${tokens.line}`,
                background: tokens.canvas,
                color: muted,
                fontSize: 13,
              }}
            >
              work@studio.dev
            </div>
            <div className="flex items-center justify-between px-3 py-2" style={{ borderRadius: tokens.radius, border: `1px solid ${tokens.line}` }}>
              <span style={{ fontSize: 13 }}>Status</span>
              <span style={{ fontSize: 12, color: tokens.accent, fontWeight: 600 }}>Active</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
