import ts from "typescript"
import { createTwoFilesPatch } from "diff"
import { scan } from "../discovery/scan.mjs"

const symbol = /^[A-Z][A-Za-z0-9_]{0,79}$/
const moduleName = /^[@A-Za-z0-9_][@A-Za-z0-9_./-]{0,159}$/
export function validate(policy) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(policy?.repository ?? "") || !Array.isArray(policy.rules) ||
      !policy.rules.length || policy.rules.length > 100) throw Error("Expected owner/repository and 1–100 mappings")
  const seen = new Set()
  for (const rule of policy.rules) {
    for (const key of ["from", "to", "legacy", "replacement"]) {
      if (typeof rule?.[key] !== "string" || !(["from", "to"].includes(key) ? moduleName : symbol).test(rule[key]))
        throw Error("Invalid mapping field " + key)
    }
    const key = rule.from + ":" + rule.legacy
    if (seen.has(key)) throw Error("Duplicate mapping " + key)
    seen.add(key)
  }
  for (const rule of policy.rules)
    if (seen.has(rule.to + ":" + rule.replacement)) throw Error("Use final targets only, no chained mappings")
}

function analyzeFile(source, rules, findings, batch) {
  const file = source.fileName.slice(1)
  const edits = []
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue
    const clause = node.importClause
    const bindings = clause?.namedBindings
    if (!bindings || clause.isTypeOnly || !ts.isNamedImports(bindings)) continue
    const matches = bindings.elements.map(item => {
      const name = (item.propertyName ?? item.name).text
      return item.isTypeOnly ? -1 : rules.findIndex(r => r.from === node.moduleSpecifier.text && r.legacy === name)
    })
    const destinations = new Set(matches.map(index => rules[index]?.to))
    const eligible = !source.parseDiagnostics.length && !node.attributes && !clause.name &&
      !matches.includes(-1) && destinations.size === 1 && /^[\w./@-]+$/.test(file) &&
      !file.split("/").some(part => part === ".." || part === ".git") && !file.startsWith("/")
    matches.forEach((index, i) => {
      if (index < 0) return
      const item = bindings.elements[i]
      const rule = rules[index]
      const line = source.getLineAndCharacterOfPosition(item.getStart(source)).line + 1
      const patched = eligible && batch.hasRoom()
      findings.push({ file, line, rule: index, patched })
      if (!patched) return
      const imported = item.propertyName ?? item.name
      const alias = item.propertyName || rule.legacy === rule.replacement ? "" : " as " + item.name.text
      edits.push([imported.getStart(source), imported.end, rule.replacement + alias])
    })
    if (eligible && matches.length && batch.hasRoom()) {
      edits.push([node.moduleSpecifier.getStart(source) + 1, node.moduleSpecifier.end - 1, rules[matches[0]].to])
    }
  }
  if (!edits.length) return ""
  let text = source.text
  for (const [start, end, replacement] of edits.reverse()) text = text.slice(0, start) + replacement + text.slice(end)
  batch.files++
  return createTwoFilesPatch("a/" + file, "b/" + file, source.text, text, "", "")
}

export function analyze(root, policy, baseline = [], limit = 20) {
  validate(policy)
  const findings = []
  const batch = { files: 0, hasRoom() { return this.files < limit } }
  let patch = ""
  const inventory = scan(root, sources => {
    for (const source of [...sources].sort((a, b) => a.fileName.localeCompare(b.fileName, "en")))
      patch += analyzeFile(source, policy.rules, findings, batch)
  })
  // Compare multisets per file and rule so line shifts do not create regressions.
  const key = f => JSON.stringify([f.file, f.rule])
  const counts = new Map()
  for (const f of baseline) counts.set(key(f), (counts.get(key(f)) ?? 0) + 1)
  for (const f of findings) {
    const remaining = counts.get(key(f)) ?? 0
    f.added = remaining === 0
    if (remaining) counts.set(key(f), remaining - 1)
  }
  return { inventory, patch, findings }
}
