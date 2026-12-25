import { Suspense } from "react"
import { Account } from "@/components/catalog/account"

export default function Page() {
  return (
    <Suspense fallback={<p className="px-6 py-10 text-sm text-muted-foreground">Opening your account.</p>}>
      <Account />
    </Suspense>
  )
}
