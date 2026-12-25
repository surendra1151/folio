import { Suspense } from "react"
import { Sources } from "@/components/sources/dashboard"

export default function Page() {
  return (
    <Suspense fallback={<p className="p-10">Opening sources…</p>}>
      <Sources />
    </Suspense>
  )
}
