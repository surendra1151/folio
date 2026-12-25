import { NextResponse, type NextRequest } from "next/server"

export function proxy(request: NextRequest) {
  const signedIn = request.cookies.has("folio_session")
  const path = request.nextUrl.pathname
  if (["/folio-preview.js", "/folio.webp", "/folio.webm", "/folio.mp4"].includes(path)) return NextResponse.next()
  const authPage = path === "/login" || path === "/register"
  if (!signedIn && !authPage && path !== "/connect") {
    return NextResponse.redirect(new URL("/login", request.url))
  }
  if (signedIn && authPage) {
    return NextResponse.redirect(new URL("/", request.url))
  }
  const legacyStudio = path === "/" && ["kind", "system", "example"].some(key => request.nextUrl.searchParams.has(key))
  if (path === "/design" || legacyStudio || path === "/account") {
    const destination = request.nextUrl.clone()
    destination.pathname = path === "/account" ? "/administration" : "/studio"
    return NextResponse.redirect(destination)
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!api|_next|favicon.ico).*)"],
}
