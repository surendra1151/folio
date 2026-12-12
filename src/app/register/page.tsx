import { Suspense } from "react"
import { AuthForm } from "@/components/catalog/auth-form"

export default function Page() {
  return (
    <Suspense>
      <AuthForm mode="register" />
    </Suspense>
  )
}
