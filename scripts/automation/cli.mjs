import fs from "node:fs"
import path from "node:path"
import { analyze } from "./analyze.mjs"

try {
  const [root = ".", config = "folio.policy.json", output = ".folio", base, limit = "20"] = process.argv.slice(2)
  if (!/^([1-9]|[1-9]\d|100)$/.test(limit)) throw Error("Batch size must be 1–100 files")
  const policy = JSON.parse(fs.readFileSync(config, "utf8"))
  if (process.env.FOLIO_REPOSITORY) policy.repository = process.env.FOLIO_REPOSITORY
  const baseline = base && base !== "-" ? analyze(base, policy, [], 0) : null
  const { inventory, findings, patch } = analyze(root, policy, baseline?.findings, Number(limit))
  const warnings = inventory.warnings.length + (baseline?.inventory.warnings.length ?? 0)
  const report = { repository: policy.repository, rules: policy.rules, findings, warnings,
    comparison: !!baseline, revision: process.env.FOLIO_REVISION || "local", files: inventory.sourceFiles }
  fs.mkdirSync(output, { recursive: true })
  for (const [name, value] of Object.entries({ "inventory.json": inventory, "report.json": report, "migration.patch": patch }))
    fs.writeFileSync(path.join(output, name), typeof value === "string" ? value : JSON.stringify(value, null, 2))
  const added = findings.filter(f => f.added)
  const summary = "Folio · " + inventory.sourceFiles + " files · " + findings.length + " mapped legacy imports · " +
    (baseline ? added.length + " new · " : "") + findings.filter(f => f.patched).length + " in patch · " + warnings + " scan warnings"
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n")
  for (const f of added.slice(0, 50)) {
    const r = policy.rules[f.rule]
    const message = "Replace " + r.legacy + " from " + r.from + " with " + r.replacement + " from " + r.to
    const file = encodeURIComponent(f.file).replaceAll("%2F", "/")
    console.log(process.env.GITHUB_ACTIONS ? "::warning file=" + file + ",line=" + f.line + "::" + message :
      file + ":" + f.line + " " + message)
  }
  if (warnings) console.warn("Incomplete scan. Review inventory warnings before accepting this run.")
} catch (error) {
  console.error("Folio automation failed", error.message.replace(/[\r\n]/g, " "))
  process.exitCode = 1
}
