import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { scan } from "./scan.mjs"

function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folio-scan-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  return root
}

test("resolves barrel and JSX aliases across packages without merging local namesakes", t => {
  const root = fixture(t, {
    "packages/ui/package.json": '{"name":"@team/ui","version":"1.0.0"}',
    "packages/ui/src/button.tsx": "export const Button = memo(forwardRef(() => <button/>))",
    "packages/ui/src/index.ts": "export {Button as Action} from './button'",
    "packages/other/package.json": '{"name":"@other/design-system"}',
    "packages/other/index.jsx": "export function Button(){return <span/>}",
    "app/page.tsx": "import { Action as Save } from '@team/ui'; export default function Page(){return <Save/>}",
    "local.tsx": "function Save(){return <a/>} const local = <Save/>",
  })
  const report = scan(root)
  assert.deepEqual(report.warnings, [])
  assert.equal(report.systems.length, 2)
  assert.equal(report.components.length, 2)
  const button = report.components.find(c => c.file.endsWith("button.tsx"))
  assert.deepEqual(button.uses, [{file: "app/page.tsx", line: 1}])
  assert.equal(report.components.find(c => c !== button).uses.length, 0)
  assert.deepEqual(button.exports.map(e => e.name), ["Button", "Action"])
  assert.deepEqual(scan(root), report)
})

test("separates app views from UI, tracks tokens and aliases, and never executes source", t => {
  const root = fixture(t, {
    "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["src/*"]}}}',
    "components.json": '{"$schema":"https://ui.shadcn.com/schema.json"}',
    "src/components/ui/badge.tsx": "export function Badge(){return useRender({})}",
    "src/components/ui/input.jsx": "export default () => <input/>",
    "src/views.tsx": "import {Badge} from '@/components/ui/badge'; export function Screen(){return <Badge/>}",
    "src/theme.css": "/* --skip: x */ :root{--ink:red;--space:4px;--line:2px} .dark{--ink:white}",
    "src/views.stories.tsx": "export const Example=()=> <div/>",
    "src/skip.test.tsx": "export const Example=()=> <div/>",
    "node_modules/library/index.tsx": "export const Hidden=()=> <div/>",
    "src/util.ts": "throw Error('never run'); export function Format(){return 1}",
  })
  fs.symlinkSync(root, path.join(root, "loop"))
  const report = scan(root)
  assert.deepEqual(report.components.map(c => c.name), ["Badge", "Input", "Screen"])
  assert.equal(report.components[0].uses.length, 1)
  assert.deepEqual(report.systems[0].componentIds, report.components.slice(0,2).map(c => c.id))
  assert.deepEqual(report.systems[0].tokens, ["--ink", "--line", "--space"])
  assert.ok(report.systems[0].evidence.includes("Component stories"))
  assert.ok(!JSON.stringify(report).includes("never run"))
})

test("reports partial scans and avoids inferring a system from CSS alone", t => {
  const root = fixture(t, {
    "theme.css": ":root{--a:1;--b:2;--c:3}",
    "view.tsx": "export class Panel extends React.Component {render(){return <div/>}}",
    "bad.tsx": "export const Broken = (",
    "package.json": "{",
  })
  const report = scan(root)
  assert.equal(report.systems.length, 0)
  assert.equal(report.components[0].name, "Panel")
  assert.deepEqual(report.warnings.map(w => w.file), ["package.json", "bad.tsx"])
})

test("reports unresolved relative re-exports without inventing components", t => {
  const root = fixture(t, {"index.ts": "export { Button } from './missing'"})
  const report = scan(root)
  assert.deepEqual(report.components, [])
  assert.deepEqual(report.unresolved, [{file: "index.ts", line: 1, specifier: "./missing"}])
})

test("source capture is opt-in and previews omit handlers and scripts", t => {
  const root = fixture(t, {
    "src/components/ui/button.tsx": 'export const Button = () => <button className="p-2" onClick={run}>Go<script>bad</script></button>',
    "src/style.css": ':root { --primary: #123456; --radius: 4px; } body {background:#abcdef;}'
  })
  assert.equal(scan(root, undefined, false).components[0].snapshot, undefined)
  const result = scan(root, undefined, true)
  assert.match(result.components[0].snapshot.code, /onClick/)
  assert.equal(result.components[0].snapshot.previewHtml, '<button class="p-2">Go</button>')
  assert.deepEqual(result.systems[0].values, {"--primary":"#123456","--radius":"4px",canvas:"#abcdef"})
})

test("captures aliased literal usage and body typography without evaluating expressions", t => {
  const root = fixture(t, {
    "components/ui/card.tsx": "export const Card = ({label: title, value}) => <article>{title}{value}</article>",
    "app.tsx": 'import {Card as Metric} from "./components/ui/card"; export const App = () => <div><Metric label="Revenue" value={32} private="omit"/><Metric label="Net" value={compute()}/></div>',
    "app.css": "body {font-family: system-ui, sans-serif;}"
  })
  const result = scan(root, undefined, true)
  const card = result.components.find(c => c.name === "Card")
  assert.deepEqual(card.snapshot.examples.map(e => e.props), [{label:"Revenue",value:"32"},{label:"Net"}])
  assert.match(card.snapshot.previewHtml, /Revenue/)
  assert.equal(result.systems[0].values.font, "system-ui, sans-serif")
})
