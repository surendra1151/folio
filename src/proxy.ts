import { NextResponse, type NextRequest } from "next/server"

export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has("folio_session")
  const path = request.nextUrl.pathname
  const authPage = path === "/login" || path === "/register"
  if (!signedIn && !authPage) {
    return NextResponse.redirect(new URL("/login", request.url))
  }
  if (signedIn && authPage) {
    return NextResponse.redirect(new URL("/", request.url))
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!api|_next|favicon.ico).*)"],
}
