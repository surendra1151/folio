"use client"

import { createContext, useContext } from "react"
import type { Profile } from "@/lib/catalog"

export const WorkspaceAccess = createContext<Profile | undefined>(undefined)

export function useWorkspaceAccess() {
  const profile = useContext(WorkspaceAccess)
  const role = profile?.active.role
  const canDelete = role === "owner" || role === "admin"
  const plan = profile?.plan
  const builtinOnly = !plan?.features.externalAI || plan.companyPaused || plan.aiUsed >= plan.aiBudget
  return { role, plan, builtinOnly, canDelete, canEdit: canDelete || role === "editor" }
}
