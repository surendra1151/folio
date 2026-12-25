// Only the trusted declaration files below are read from disk. TSX stays in memory.
import ts from "typescript"
import {readFileSync} from "node:fs"
import {createRequire} from "node:module"
import {dirname, join} from "node:path"

const require = createRequire(import.meta.url)
const {code, modules, required, tokens = {}} = JSON.parse(readFileSync(0, "utf8"))
const options = {target:ts.ScriptTarget.ES2021, module:ts.ModuleKind.ESNext,
  jsx:ts.JsxEmit.ReactJSX, types:[], skipLibCheck:true, noEmit:true,
  strictNullChecks:true, allowSyntheticDefaultImports:true, noLib:true}
const files = new Map()
const declarations = new Map()
function add(path, body) {
  const file = ts.createSourceFile(path,body,options.target,true)
  files.set(path,file)
  return file
}
const libDir = dirname(require.resolve("typescript"))
function lib(name) {
  const path = "/lib."+name+".d.ts"
  if (files.has(path)) return
  const file = add(path,readFileSync(join(libDir,path.slice(1)),"utf8"))
  for (const ref of file.libReferenceDirectives) lib(ref.fileName)
}
lib("es2021")
lib("dom")
lib("dom.iterable")
function declare(name,pkg,rel) {
  const path = "/"+name+".d.ts"
  add(path,readFileSync(join(dirname(require.resolve(pkg+"/package.json")),rel),"utf8"))
  declarations.set(name,path)
}
declare("react","@types/react","index.d.ts")
declare("react/jsx-runtime","@types/react","jsx-runtime.d.ts")
declare("csstype","csstype","index.d.ts")
declare("global","@types/react","global.d.ts")
if ([code,...Object.values(modules)].some(c=>c.includes("lucide-react")))
  declare("lucide-react","lucide-react","dist/lucide-react.d.ts")
const issues = [], repairs = [], imports = [], referenced = new Set()
const source = add("/entry.tsx",code)
const edits = []
let labelsAdded=0
function labelControl(node) {
  const tag=node.tagName.getText(source)
  if (!["input","select","textarea"].includes(tag)) return
  const attrs=node.attributes.properties
  if (attrs.some(a=>!ts.isJsxAttribute(a)||["aria-label","aria-labelledby","title","id"].includes(a.name.text))) return
  for (let parent=node.parent;parent;parent=parent.parent)
    if (ts.isJsxElement(parent) && parent.openingElement.tagName.getText(source)==="label") return
  const placeholder=attrs.find(a=>a.name.text==="placeholder")?.initializer
  let label=placeholder && ts.isStringLiteral(placeholder) && /^search\b/i.test(placeholder.text)
    ? placeholder.text.replace(/[.…]+$/,"") : ""
  if (tag==="select" && ts.isJsxElement(node.parent)) {
    const options=node.parent.children.filter(ts.isJsxElement)
    if (options.length>=2 && options.every(o=>/\b(day|week|month|quarter|year)s?\b/i.test(o.getText(source))))
      label="Date range"
  }
  if (label) {
    edits.push([node.tagName.end,node.tagName.end," aria-label={"+JSON.stringify(label)+"}"])
    labelsAdded++
  }
}
function visit(node) {
  // Edit only literal string spans. Never transform executable expressions.
  if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
    const before=node.getText(source)
    const after=before.replace(/var\(--([\w-]+)(?=[,)])/g,(match,key)=>
      Object.hasOwn(tokens,key) ? "var(--folio-"+tokens[key] : match)
    if (after!==before) edits.push([node.getStart(source),node.end,after])
  }
  if (ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))
    { referenced.add(node.tagName.getText(source)); labelControl(node) }
  ts.forEachChild(node,visit)
}
visit(source)
const clean = path=>path.split("/").pop().replace(/\.[jt]sx?$/,"")
for (const [name,tsx] of Object.entries(modules)) {
  if (!/^[A-Z]\w*$/.test(name)) continue
  const mod = add("/"+name+".tsx",tsx)
  if (!referenced.has(name)) continue
  const statement=source.statements.find(s=>ts.isImportDeclaration(s) &&
    !s.importClause?.isTypeOnly && (s.importClause?.name?.text===name ||
    s.importClause?.namedBindings?.elements?.some(e=>!e.isTypeOnly && e.name.text===name && (!e.propertyName || e.propertyName.text===name))))
  if (!statement) {
    const isDefault=mod.statements.some(s=>s.modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword))
    imports.push("import "+(isDefault?name:"{"+name+"}")+' from "./'+name+'";')
    repairs.push("Added missing import for "+name)
  } else if (clean(statement.moduleSpecifier.text)!==name) issues.push("Import "+name+" from ./"+name)
}
for (const name of required) if (!referenced.has(name)) issues.push("Missing JSX for "+name)
let output=code
for (const [start,end,replacement] of edits.reverse())
  output=output.slice(0,start)+replacement+output.slice(end)
if (labelsAdded) repairs.push("Labeled "+labelsAdded+" controls")
if (edits.length>labelsAdded) repairs.push("Bound style references to Folio tokens")
if (imports.length) output=imports.join("\n")+"\n"+output
add("/entry.tsx",output)
const host = {
  fileExists:p=>files.has(p), readFile:p=>files.get(p)?.text,
  getSourceFile:p=>files.get(p),getCurrentDirectory:()=>"/", getDirectories:()=>[],
  getDefaultLibFileName:()=>"/lib.es2021.d.ts", getCanonicalFileName:p=>p,
  useCaseSensitiveFileNames:()=>true, getNewLine:()=>"\n",writeFile:()=>{},
  resolveModuleNames:names=>names.map(name=>{
    if (declarations.has(name)) return {resolvedFileName:declarations.get(name),extension:ts.Extension.Dts}
    const key=clean(name)
    if (Object.hasOwn(modules,key)) return {resolvedFileName:"/"+key+".tsx",extension:ts.Extension.Tsx}
  })
}
const program=ts.createProgram([...files.keys()],options,host)
for (const file of files.values()) {
  if (file.isDeclarationFile) continue
  for (const d of [...program.getSyntacticDiagnostics(file),...program.getSemanticDiagnostics(file)]) {
    const line=file.getLineAndCharacterOfPosition(d.start||0).line+1
    issues.push(file.fileName.slice(1)+":"+line+" TS"+d.code+" "+ts.flattenDiagnosticMessageText(d.messageText," ").slice(0,160))
    if (issues.length>=6) break
  }
}
process.stdout.write(JSON.stringify({code:output,repairs,referenced:[...referenced],issues:issues.slice(0,6)}))
