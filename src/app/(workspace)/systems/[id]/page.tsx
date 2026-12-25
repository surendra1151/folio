import { Suspense } from "react"
import { SystemView } from "@/components/catalog/system-view"

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted-foreground">Opening this system.</p>}>
      <SystemGate params={params} />
    </Suspense>
  )
}

async function SystemGate({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <SystemView id={id} />
}
