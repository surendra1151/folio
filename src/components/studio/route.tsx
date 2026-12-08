"use client"

import { useParams } from "next/navigation"
import { Studio } from "@/components/studio/studio"

export function StudioRoute() {
  const params = useParams<{ id: string }>()
  const id = typeof params.id === "string" ? params.id : ""
  if (!id) return null
  return <Studio pieceId={id} />
}
