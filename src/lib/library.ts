"use client"

import { useEffect, useSyncExternalStore } from "react"
import type { Facet } from "@/lib/compose"

export type Piece = {
  id: string
  title: string
  prompt: string
  createdAt: string
  updatedAt: string
  revisions: Facet[]
  active: number
}

type LibrarySnapshot = {
  ready: boolean
  pieces: Piece[]
}

const STORAGE_KEY = "folio.v1"
const LEGACY_KEYS = ["proof.v1", "galley.v1"]
const EMPTY: LibrarySnapshot = { ready: false, pieces: [] }

let snapshot: LibrarySnapshot = EMPTY
const listeners = new Set<() => void>()

function emit(next: LibrarySnapshot) {
  snapshot = next
  if (next.ready && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.pieces))
    } catch {
      // The library still works for this session if the browser refuses the write.
    }
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return snapshot
}

function getServerSnapshot() {
  return EMPTY
}

export function hydrateLibrary() {
  if (snapshot.ready || typeof window === "undefined") return
  let pieces: Piece[] = []
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      LEGACY_KEYS.map((key) => window.localStorage.getItem(key)).find((value) => value)
    if (raw) {
      const parsed = JSON.parse(raw) as Piece[]
      if (Array.isArray(parsed)) pieces = parsed.filter((piece) => piece && piece.id && Array.isArray(piece.revisions))
    }
  } catch {
    pieces = []
  }
  emit({ ready: true, pieces })
}

export function useLibrary() {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  useEffect(() => {
    hydrateLibrary()
  }, [])
  return current
}

function sortPieces(pieces: Piece[]) {
  return [...pieces].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
}

export function createPiece(input: { prompt: string; revision: Facet }) {
  const now = new Date().toISOString()
  const piece: Piece = {
    id: crypto.randomUUID(),
    title: input.revision.name,
    prompt: input.prompt,
    createdAt: now,
    updatedAt: now,
    revisions: [input.revision],
    active: 0,
  }
  emit({ ready: true, pieces: sortPieces([piece, ...snapshot.pieces]) })
  return piece
}

export function updatePiece(id: string, patch: Partial<Pick<Piece, "title" | "prompt" | "revisions" | "active">>) {
  const pieces = snapshot.pieces.map((piece) =>
    piece.id === id ? { ...piece, ...patch, updatedAt: new Date().toISOString() } : piece,
  )
  emit({ ready: true, pieces: sortPieces(pieces) })
}

export function deletePiece(id: string) {
  emit({ ready: true, pieces: snapshot.pieces.filter((piece) => piece.id !== id) })
}

export function duplicatePiece(id: string) {
  const source = snapshot.pieces.find((piece) => piece.id === id)
  if (!source) return null
  const now = new Date().toISOString()
  const copy: Piece = {
    ...source,
    id: crypto.randomUUID(),
    title: `Copy of ${source.title}`,
    createdAt: now,
    updatedAt: now,
    revisions: source.revisions.map((revision) => ({ ...revision, id: crypto.randomUUID() })),
  }
  emit({ ready: true, pieces: sortPieces([copy, ...snapshot.pieces]) })
  return copy
}
