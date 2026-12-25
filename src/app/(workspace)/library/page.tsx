import { Suspense } from "react"
import { LibraryView } from "@/components/catalog/library"

export default function Page() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted-foreground">Opening library...</p>}>
      <LibraryView />
    </Suspense>
  )
}
