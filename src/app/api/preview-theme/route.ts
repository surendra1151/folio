import { readFile } from "node:fs/promises"
import { join } from "node:path"

export async function GET() {
  const theme = await readFile(join(process.cwd(), "node_modules/tailwindcss/theme.css"), "utf8")
  return new Response(theme, { headers: { "Content-Type": "text/css; charset=utf-8" } })
}
