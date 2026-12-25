import { scan } from "./scan.mjs"

const args = process.argv.slice(2)
const paths = args.filter(arg => arg !== "--json")
if (paths.length > 1 || paths[0]?.startsWith("-")) {
  console.error("Usage: npm run scan -- [directory] [--json]")
  process.exitCode = 2
} else {
  try {
    const report = scan(paths[0] ?? ".")
    if (args.includes("--json")) console.log(JSON.stringify(report, null, 2))
    else {
      console.log(`Folio · ${report.sourceFiles} source files · ${report.components.length} components · ${report.systems.length} candidate system(s)`)
      const shared = new Set(report.systems.flatMap(system => system.componentIds))
      const describe = c => console.log(`  ${c.name}  ${c.file}:${c.line}  · ${c.uses.length} JSX uses`)
      const byId = new Map(report.components.map(c => [c.id, c]))
      for (const system of report.systems) {
        console.log(`\n${system.name} (${system.root}) · ${system.componentIds.length} components`)
        console.log(system.evidence.join(" · "))
        for (const id of system.componentIds) describe(byId.get(id))
      }
      if (report.components.length > shared.size) console.log("\nOther exported components")
      for (const c of report.components) if (!shared.has(c.id)) describe(c)
      for (const u of report.unresolved) console.error(`Unresolved: ${u.file}:${u.line} — ${u.specifier}`)
      for (const w of report.warnings) console.error(`Warning: ${w.file} — ${w.reason}`)
    }
    if (report.warnings.length) process.exitCode = 1
  } catch (error) {
    console.error("Scan failed:", error.message)
    process.exitCode = 1
  }
}
