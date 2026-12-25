import { Suspense } from "react"
import { WorkspaceShell } from "@/components/catalog/nav"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-zinc-400">Opening workspace…</p>}>
      <WorkspaceShell>{children}</WorkspaceShell>
    </Suspense>
  )
}
