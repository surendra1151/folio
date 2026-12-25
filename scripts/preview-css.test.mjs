import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { previewDocument, utilities } from "../src/lib/preview-css.ts"

test("card preview combines utilities, system colors and authored CSS", async () => {
  const html = '<!doctype html><html><head></head><body><div class="flex p-6 bg-card text-primary text-3xl"><svg viewBox="0 0 24 24"></svg><svg width="200" height="36" viewBox="0 0 200 36"></svg></div></body></html>'
  const css = await utilities(html, () => readFile("node_modules/tailwindcss/theme.css", "utf8"))
  const doc = previewDocument(html, {surface:"#18181b", accent:"#7c3aed"}, ".trend{color:green}", css)
  for (const rule of ["display: flex", "padding: calc", "--card:var(--surface)", "background-color: var(--card)", "color: var(--primary)", "font-size: var(--text-3xl)", ".trend{color:green}", ":not([width], [height])"]) {
    assert.ok(doc.includes(rule), rule)
  }
  assert.ok(doc.endsWith(html.slice(html.indexOf("</head>"))))
})

test("plain previews avoid compilation and styles cannot close the style element", async () => {
  assert.equal(await utilities("<p>Revenue</p>", () => assert.fail()), "")
  const doc = previewDocument("<p>Revenue</p>", {}, "</style><script>unexpected</script>")
  assert.ok(!doc.includes("<script>"))
})

test("example changes are escaped and reset to fallback without carrying other values", async () => {
  const {renderExample,sampleProps} = await import("../src/lib/usage-preview.ts")
  const html = '<span data-folio-prop="value">42</span>'
  assert.equal(renderExample(html,sampleProps(html)), "Sample value")
  assert.equal(renderExample(html,{value:"<b>&$1"}), "&lt;b&gt;&amp;$1")
  assert.equal(renderExample(html,{value:""}), "")
})
