import { Suspense } from "react"
import { Studio } from "@/components/catalog/studio"

export default function Page() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted-foreground">Opening the studio.</p>}>
      <Studio />
    </Suspense>
  )
}
