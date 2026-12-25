import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { analyze, validate } from "./analyze.mjs"

const rule = { from: "@old/ui", legacy: "Button", to: "@new/ui", replacement: "Action" }
const policy = { repository: "team/app", rules: [rule] }
function fixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "folio-mapping-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const [file, source] of Object.entries(files)) fs.writeFileSync(path.join(root, file), source)
  return root
}
const old = "import { Button } from '@old/ui'\nexport const Example = () => <Button />\n"

test("patch preserves JSX and aliases, applies with Git, and rescans cleanly", t => {
  const root = fixture(t, { "a.tsx": old, "b.tsx": "import {Button as B} from '@old/ui'\n" })
  const result = analyze(root, policy)
  assert.equal(result.findings.length, 2)
  assert.equal(fs.readFileSync(path.join(root, "a.tsx"), "utf8"), old)
  execFileSync("git", ["apply", "-"], { cwd: root, input: result.patch })
  assert.match(fs.readFileSync(path.join(root, "a.tsx"), "utf8"), /Action as Button/)
  assert.match(fs.readFileSync(path.join(root, "b.tsx"), "utf8"), /Action as B/)
  assert.equal(analyze(root, policy).findings.length, 0)
})

test("base comparison ignores moved lines, patch limits files and skips mixed clauses", t => {
  const root = fixture(t, { "a.tsx": old })
  const base = analyze(root, policy)
  fs.writeFileSync(path.join(root, "a.tsx"), "\n" + old)
  fs.writeFileSync(path.join(root, "b.tsx"), old)
  fs.writeFileSync(path.join(root, "c.tsx"), "import { Button, Unmapped } from '@old/ui'\n")
  const result = analyze(root, policy, base.findings, 1)
  assert.deepEqual(result.findings.map(f => [f.added, f.patched]), [[false,true],[true,false],[true,false]])
  assert.doesNotMatch(analyze(root, policy).patch, /Unmapped/)
})

test("invalid source remains manual, comments and type-only imports are ignored", t => {
  const root = fixture(t, { "a.tsx": old + "export const broken = (",
    "b.ts": "// " + old.split("\n")[0] + "\nimport type { Button } from '@old/ui'\n" })
  const result = analyze(root, policy)
  assert.equal(result.findings.length, 1)
  assert.ok(result.inventory.warnings.length)
  assert.equal(result.patch, "")
})

test("rejects ambiguous and recursive migrations", () => {
  assert.throws(() => validate({ ...policy, rules: [rule, rule] }))
  assert.throws(() => validate({ ...policy, rules: [rule, { ...rule, from: "@new/ui", legacy: "Action" }] }))
})
