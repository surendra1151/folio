// Parse generated TSX as data. Never import, compile or execute the submitted module.
import ts from "typescript"
import { readFileSync } from "node:fs"

const {code, plans} = JSON.parse(readFileSync(0, "utf8"))
const file = ts.createSourceFile("page.tsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const issues = []
if (file.parseDiagnostics.length) issues.push("Fix the page TSX syntax.")
for (const [name, {labels, field, schema}] of Object.entries(plans)) {
  const imported = file.statements.some(s => {
    if (!ts.isImportDeclaration(s) || !s.importClause || s.importClause.isTypeOnly) return false
    const clause = s.importClause
    return clause.name?.text === name || clause.namedBindings?.elements?.some(
      el => !el.isTypeOnly && el.name.text === name && (!el.propertyName || el.propertyName.text === name))
  })
  const tags = []
  function visit(node) {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(file) === name)
      tags.push(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (!imported || tags.length !== labels.length) {
    issues.push(`Import ${name} and render ${labels.length} explicit instances.`)
    continue
  }
  const remaining = new Set(labels.map(label => label.toLowerCase()))
  const money = new Map()
  for (const tag of tags) {
    const attrs = new Map()
    for (const attr of tag.attributes.properties) {
      if (!ts.isJsxAttribute(attr) || attrs.has(attr.name.text)) {
        issues.push(`Use explicit, unique attributes on ${name}.`)
        break
      }
      let v = attr.initializer
      if (v && ts.isJsxExpression(v)) v = v.expression
      attrs.set(attr.name.text, v)
    }
    for (const [key, kind] of Object.entries(schema)) {
      if (!attrs.has(key) && kind.endsWith("?")) continue
      const v = attrs.get(key)
      const type = v && ts.isStringLiteralLike(v) && v.text.trim() ? "string"
        : v && (ts.isNumericLiteral(v) || (ts.isPrefixUnaryExpression(v) &&
           v.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(v.operand))) ? "number"
        : v && [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(v.kind) ? "boolean" : null
      if (type !== kind.replace("?", "")) issues.push(`Supply a literal ${kind} for ${name}.${key}.`)
    }
    const label = attrs.get(field)?.text?.trim().toLowerCase()
    remaining.delete(label)
    const v = attrs.get("amount") ?? attrs.get("value")
    const amount = v && (v.text ?? v.getText(file))
    const match = amount?.match(/^([$£€]?)(-?)([0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.(\d{1,2}))?$/)
    if (match && amount.length < 30) {
      const cents = BigInt(match[2]+match[3].replaceAll(",","")+(match[4]??"").padEnd(2,"0"))
      money.set(label,{currency:match[1],cents})
    }
  }
  const revenue=money.get("revenue"), expenses=money.get("expenses"), profit=money.get("net profit")
  if (revenue && expenses && profit && expenses.cents>=0n &&
      revenue.currency===expenses.currency && revenue.currency===profit.currency &&
      revenue.cents-expenses.cents!==profit.cents) {
    issues.push("Net profit must equal revenue minus expenses.")
  }
  if (remaining.size) issues.push(`Check ${name}.${field} for ${[...remaining].join(", ")}.`)
}
process.stdout.write(JSON.stringify([...new Set(issues)].slice(0, 5)))
