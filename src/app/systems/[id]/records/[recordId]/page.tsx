import { Suspense } from "react"
import { RecordView } from "@/components/catalog/record-view"

export default function Page({ params }: { params: Promise<{ id: string; recordId: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted-foreground">Opening this record.</p>}>
      <RecordGate params={params} />
    </Suspense>
  )
}

async function RecordGate({ params }: { params: Promise<{ id: string; recordId: string }> }) {
  const { id, recordId } = await params
  return <RecordView id={id} recordId={recordId} />
}
