"use client"

import { useState, type CSSProperties } from "react"
import type { Scene, Tokens } from "@/lib/catalog"

export function SceneView({
  scene,
  tokens,
  states,
  variants,
}: {
  scene: Scene
  tokens: Tokens
  states?: string[]
  variants?: string[]
}) {
  const [selectedState, setSelectedState] = useState<string>("")
  const [selectedVariant, setSelectedVariant] = useState<string>("")

  const stateList = (states ?? []).filter(Boolean)
  const variantList = (variants ?? []).filter(Boolean)
  const activeState = stateList.includes(selectedState) ? selectedState : stateList[0] ?? "default"
  const activeVariant = variantList.includes(selectedVariant) ? selectedVariant : variantList[0] ?? "default"

  return (
    <div className="grid gap-2">
      {stateList.length > 1 || variantList.length > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {stateList.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Preview state">
              <span className="mr-1 text-muted-foreground">State</span>
              {stateList.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setSelectedState(item)}
                  className={
                    item === activeState
                      ? "rounded-full bg-foreground px-2.5 py-0.5 text-background"
                      : "rounded-full border bg-card px-2.5 py-0.5 text-foreground hover:bg-muted"
                  }
                >
                  {item}
                </button>
              ))}
            </div>
          ) : (
            <span />
          )}
          {variantList.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Preview variant">
              <span className="mr-1 text-muted-foreground">Variant</span>
              {variantList.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setSelectedVariant(item)}
                  className={
                    item === activeVariant
                      ? "rounded-full bg-foreground px-2.5 py-0.5 text-background"
                      : "rounded-full border bg-card px-2.5 py-0.5 text-foreground hover:bg-muted"
                  }
                >
                  {item}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div
        className="min-h-72 overflow-hidden"
        style={{
          background: tokens.canvas,
          color: tokens.ink,
          fontFamily: `${tokens.font}, sans-serif`,
          borderRadius: tokens.radius,
          border: `1px solid ${tokens.line}`,
        }}
      >
        <SceneNode scene={scene} tokens={tokens} activeState={activeState} activeVariant={activeVariant} />
      </div>
    </div>
  )
}

function SceneNode({
  scene,
  tokens,
  activeState,
  activeVariant,
}: {
  scene: Scene
  tokens: Tokens
  activeState: string
  activeVariant: string
}) {
  const pad = `calc(${tokens.space} * 4)`
  const gap = `calc(${tokens.space} * 3)`
  const radius = tokens.radius
  const line = `1px solid ${tokens.line}`

  if (scene.type === "page") {
    const hasSidebar = Boolean(scene.children?.some((child) => child.type === "sidebar"))
    const workspace = scene.layout === "workspace" && hasSidebar
    return (
      <div style={{ display: "grid", gridTemplateColumns: workspace ? "220px 1fr" : "1fr", minHeight: 280 }}>
        {workspace ? (
          <div style={{ borderRight: line }}>
            {scene.children?.filter((child) => child.type === "sidebar").map((child, index) => (
              <SceneNode key={index} scene={child} tokens={tokens} activeState={activeState} activeVariant={activeVariant} />
            ))}
          </div>
        ) : null}
        <div
          style={{
            display: "grid",
            gap,
            padding: pad,
            alignContent: scene.layout === "center" ? "center" : "start",
            justifyItems: scene.layout === "center" ? "center" : "stretch",
          }}
        >
          {scene.layout === "center" ? <p style={{ fontSize: 22, fontWeight: 560 }}>{scene.title}</p> : null}
          <div style={{ display: "grid", gap, width: scene.layout === "center" ? "min(100%, 320px)" : "100%" }}>
            {(scene.children ?? [])
              .filter((child) => child.type !== "sidebar")
              .map((child, index) => (
                <SceneNode key={index} scene={child} tokens={tokens} activeState={activeState} activeVariant={activeVariant} />
              ))}
          </div>
        </div>
      </div>
    )
  }

  if (scene.type === "sidebar") {
    return (
      <div style={{ display: "grid", gap: `calc(${tokens.space} * 1)`, padding: pad, alignContent: "start" }}>
        <p style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.6 }}>{scene.title}</p>
        {(scene.items ?? []).map((item) => (
          <div key={item} style={{ padding: "8px 10px", borderRadius: radius, background: item === scene.active ? tokens.ink : "transparent", color: item === scene.active ? tokens.canvas : tokens.ink, fontSize: 14 }}>
            {item}
          </div>
        ))}
      </div>
    )
  }

  if (scene.type === "navbar") {
    return (
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap, padding: pad, borderBottom: line, background: "#fff" }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{scene.title}</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {(scene.items ?? []).map((item) => (
            <span
              key={item}
              style={{
                padding: "6px 10px",
                borderRadius: radius,
                background: item === scene.active ? tokens.ink : "transparent",
                color: item === scene.active ? tokens.canvas : tokens.ink,
                fontSize: 13,
              }}
            >
              {item}
            </span>
          ))}
        </div>
      </div>
    )
  }

  if (scene.type === "dropdown") {
    const items = scene.items ?? []
    const isClosed = activeState === "closed"
    const activeItem = activeState === "selected" ? items[1] ?? scene.active ?? items[0] : scene.active
    return (
      <div style={{ display: "grid", gap: `calc(${tokens.space} * 1)`, maxWidth: 280, padding: pad }}>
        <div style={{ display: "flex", justifyContent: "space-between", border: line, borderRadius: radius, padding: "8px 12px", background: "#fff", fontSize: 14 }}>
          <span>{activeItem || scene.title}</span>
          <span aria-hidden>{isClosed ? "▸" : "▾"}</span>
        </div>
        {!isClosed ? (
          <div style={{ border: line, borderRadius: radius, background: "#fff", overflow: "hidden" }}>
            {items.map((item) => (
              <div key={item} style={{ padding: "8px 12px", fontSize: 14, background: item === activeItem ? tokens.canvas : "#fff" }}>
                {item}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    )
  }

  if (scene.type === "field") {
    const secret = scene.kind === "password"
    const showError = Boolean(scene.error) && (activeState === "invalid" || activeState === "error")
    return (
      <label style={{ display: "grid", gap: 6, fontSize: 13 }}>
        <span>{scene.title}</span>
        <span
          style={{
            display: "block",
            border: showError ? "1px solid #9f1239" : line,
            borderRadius: radius,
            background: "#fff",
            padding: "8px 12px",
            color: secret ? tokens.ink : scene.note ? tokens.ink : "#a8a29e",
          }}
        >
          {secret ? "••••••••" : scene.note || scene.title}
        </span>
        {showError ? <span style={{ color: "#9f1239" }}>{scene.error}</span> : null}
      </label>
    )
  }

  if (scene.type === "button") {
    return (
      <div style={{ display: "inline-flex", width: "fit-content", background: tokens.accent, color: tokens.canvas, borderRadius: radius, padding: "8px 14px", fontSize: 14 }}>
        {scene.title}
      </div>
    )
  }

  if (scene.type === "card") {
    return (
      <div style={{ display: "grid", gap, maxWidth: 360, margin: pad, border: line, borderRadius: radius, background: "#fff", padding: pad }}>
        <p style={{ fontSize: 16, fontWeight: 560 }}>{scene.title}</p>
        <div style={{ display: "grid", gap: 8 }}>
          {(scene.facts ?? []).map((fact) => (
            <div key={fact.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14 }}>
              <span style={{ opacity: 0.65 }}>{fact.label}</span>
              <span>{fact.value}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {(scene.items ?? []).map((item) => (
            <SceneNode key={item} scene={{ type: "button", title: item }} tokens={tokens} activeState={activeState} activeVariant={activeVariant} />
          ))}
        </div>
      </div>
    )
  }

  if (scene.type === "list") {
    const columns = scene.columns ?? []
    const rows = scene.rows ?? []
    if (activeVariant === "grid") {
      return (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap }}>
          {rows.map((row, index) => (
            <div key={index} style={{ border: line, borderRadius: radius, background: "#fff", padding: pad, display: "grid", gap: 4 }}>
              {row.map((cell, cellIndex) => (
                <span key={cellIndex} style={{ fontSize: cellIndex === 0 ? 14 : 12, opacity: cellIndex === 0 ? 1 : 0.7 }}>
                  {columns[cellIndex] ? `${columns[cellIndex]}: ${cell}` : cell}
                </span>
              ))}
            </div>
          ))}
        </div>
      )
    }
    return (
      <div style={{ border: line, borderRadius: radius, background: "#fff", overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, 1fr)`, gap: 8, padding: "8px 12px", fontSize: 12, opacity: 0.65, borderBottom: line }}>
          {columns.map((column) => <span key={column}>{column}</span>)}
        </div>
        {rows.map((row, index) => (
          <div key={index} style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, 1fr)`, gap: 8, padding: "10px 12px", fontSize: 14, borderTop: index ? line : undefined }}>
            {row.map((cell, cellIndex) => <span key={cellIndex}>{cell}</span>)}
          </div>
        ))}
      </div>
    )
  }

  if (scene.type === "switcher") {
    const items = scene.items ?? []
    const current = items.find((i) => i.toLowerCase() === activeVariant.toLowerCase()) ?? scene.active
    return (
      <div style={{ display: "flex", width: "fit-content", border: line, borderRadius: radius, overflow: "hidden", background: "#fff" }}>
        {items.map((item) => (
          <span key={item} style={{ padding: "6px 12px", fontSize: 13, background: item === current ? tokens.ink : "transparent", color: item === current ? tokens.canvas : tokens.ink }}>
            {item}
          </span>
        ))}
      </div>
    )
  }

  if (scene.type === "dialog") {
    return (
      <div style={{ display: "grid", gap, maxWidth: 380, margin: pad, border: line, borderRadius: radius, background: "#fff", padding: pad }}>
        <p style={{ fontSize: 18 }}>{scene.title}</p>
        {scene.note ? <p style={{ fontSize: 14, opacity: 0.75 }}>{scene.note}</p> : null}
        <div style={{ display: "flex", gap: 8 }}>
          {(scene.items ?? []).map((item) => <SceneNode key={item} scene={{ type: "button", title: item }} tokens={tokens} activeState={activeState} activeVariant={activeVariant} />)}
        </div>
      </div>
    )
  }

  const children = scene.children ?? []
  return (
    <div style={{ display: "grid", gap, padding: pad, margin: scene.type === "form" ? pad : 0, border: scene.type === "form" ? line : undefined, borderRadius: scene.type === "form" ? radius : undefined, background: scene.type === "form" ? "#fff" : undefined, maxWidth: scene.type === "form" ? 360 : undefined } as CSSProperties}>
      {scene.type === "form" && scene.title ? <p style={{ fontSize: 16 }}>{scene.title}</p> : null}
      {children.map((child, index) => <SceneNode key={index} scene={child} tokens={tokens} activeState={activeState} activeVariant={activeVariant} />)}
    </div>
  )
}
