const API = process.env.FOLIO_API_URL ?? "http://127.0.0.1:3848"

async function forward(request: Request, path: string[]) {
  const site = request.headers.get("sec-fetch-site")
  if (request.method !== "GET" && request.method !== "HEAD" && site && site !== "same-origin" && site !== "none") {
    return Response.json({ detail: "Cross-site request refused." }, { status: 403 })
  }
  const target = new URL(`${API}/${path.join("/")}`)
  target.search = new URL(request.url).search
  const headers = new Headers()
  headers.set("user-agent", request.headers.get("user-agent") ?? "")
  // Only the configured ingress supplies these two headers. Never use X-Forwarded-For.
  const proxyKey = process.env.FOLIO_PROXY_KEY
  if (proxyKey && request.headers.get("x-folio-proxy-key") === proxyKey) {
    headers.set("x-folio-proxy-key", proxyKey)
    headers.set("x-folio-client-ip", request.headers.get("x-folio-client-ip") ?? "")
  }
  const scim = path[0] === "scim" && path[1] === "v2" && path[2] === "Users"
  if (scim) headers.set("authorization", request.headers.get("authorization") ?? "")
  const webhook = path.join("/") === "github/webhook"
  if (webhook) {
    for (const name of ["x-hub-signature-256", "x-github-event"]) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }
  }
  const workspace = request.headers.get("x-folio-workspace")
  if (workspace) headers.set("x-folio-workspace", workspace)
  const contentType = request.headers.get("content-type")
  if (contentType) headers.set("content-type", contentType)
  if (site) headers.set("sec-fetch-site", site)
  const cookie = request.headers.get("cookie")
  if (cookie && !webhook && !scim) headers.set("cookie", cookie)
  let response: Response
  try {
    response = await fetch(target, {
      redirect: "manual",
      cache: "no-store",
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : webhook ? await request.arrayBuffer() : await request.text(),
    })
  } catch {
    return Response.json({ detail: "The catalog API is not running." }, { status: 502 })
  }
  const outbound = new Headers({ "content-type": response.headers.get("content-type") ?? "application/json" })
  const retryAfter = response.headers.get("retry-after")
  if (retryAfter) outbound.set("retry-after", retryAfter)
  for (const setCookie of response.headers.getSetCookie()) {
    outbound.append("set-cookie", setCookie)
  }
  const joined = path.join("/")
  outbound.set("cache-control", "private, no-store")
  if (joined === "github/callback" && response.status === 303) {
    const ok = response.headers.get("location") === "/sources?github=connected"
    outbound.set("location", "/sources?github=" + (ok ? "connected" : "failed"))
    outbound.set("referrer-policy", "no-referrer")
  }
  if (scim && response.headers.has("location")) outbound.set("location", response.headers.get("location")!)
  if (joined === "auth/sso/callback" && response.status === 303) {
    const next = response.headers.get("location") ?? ""
    outbound.set("location", /^\/onboarding#[a-f0-9]{12}$/.test(next) ? next : "/login?sso=failed")
    outbound.set("referrer-policy","no-referrer")
  }
  if (joined === "auth/google/callback" && response.status === 303) {
    const next = response.headers.get("location") ?? ""
    outbound.set("location", /^\/onboarding(#[a-f0-9]{12})?$/.test(next) || next === "/register?google=invite" ? next : "/login?google=failed")
    outbound.set("referrer-policy", "no-referrer")
  }
  if (!scim && response.status === 401 && joined !== "auth/login" && joined !== "auth/register") {
    outbound.append("set-cookie", "folio_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")
  }
  return new Response(response.status === 204 ? null : await response.text(), { status: response.status, headers: outbound })
}

export async function GET(request: Request, context: RouteContext<"/api/catalog/[...path]">) {
  const { path } = await context.params
  return forward(request, path)
}

export async function POST(request: Request, context: RouteContext<"/api/catalog/[...path]">) {
  const { path } = await context.params
  return forward(request, path)
}

export async function PATCH(request: Request, context: RouteContext<"/api/catalog/[...path]">) {
  const { path } = await context.params
  return forward(request, path)
}

export async function PUT(request: Request, context: RouteContext<"/api/catalog/[...path]">) {
  const { path } = await context.params
  return forward(request, path)
}

export async function DELETE(request: Request, context: RouteContext<"/api/catalog/[...path]">) {
  const { path } = await context.params
  return forward(request, path)
}
