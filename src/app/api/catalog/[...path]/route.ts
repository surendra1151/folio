const API = process.env.FOLIO_API_URL ?? "http://127.0.0.1:3848"

async function forward(request: Request, path: string[]) {
  const site = request.headers.get("sec-fetch-site")
  if (request.method !== "GET" && request.method !== "HEAD" && site && site !== "same-origin" && site !== "none") {
    return Response.json({ detail: "Cross-site request refused." }, { status: 403 })
  }
  const target = new URL(`${API}/${path.join("/")}`)
  target.search = new URL(request.url).search
  const headers = new Headers()
  const contentType = request.headers.get("content-type")
  if (contentType) headers.set("content-type", contentType)
  if (site) headers.set("sec-fetch-site", site)
  const cookie = request.headers.get("cookie")
  if (cookie) headers.set("cookie", cookie)
  const response = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.text(),
  })
  const outbound = new Headers({ "content-type": response.headers.get("content-type") ?? "application/json" })
  for (const setCookie of response.headers.getSetCookie()) {
    outbound.append("set-cookie", setCookie)
  }
  return new Response(await response.text(), { status: response.status, headers: outbound })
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

export async function DELETE(request: Request, context: RouteContext<"/api/catalog/[...path]">) {
  const { path } = await context.params
  return forward(request, path)
}
