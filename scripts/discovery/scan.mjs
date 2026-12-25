import fs from "node:fs"
import path from "node:path"
import ts from "typescript"

const ignored = new Set(["node_modules", "dist", "out", "build", "coverage", "storybook-static", "__tests__", "vendor"])
const source = /\.[jt]sx?$/
const example = /\.(stories|story|test|spec)\.[jt]sx?$/
const route = /(?:^|\/)app\/(?:.*\/)?(?:page|layout|template|default|error|loading|not-found|global-error)\.[jt]sx?$/

function inventory(root, warnings) {
  const files = new Map()
  function visit(dir) {
    const entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true })
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name, "en"))) {
      const name = entry.name
      const file = path.posix.join(dir, name)
      if (entry.isDirectory()) {
        if (!ignored.has(name) && (!name.startsWith(".") || name === ".storybook")) visit(file)
      } else if (entry.isFile() && !name.endsWith(".d.ts") &&
          (source.test(name) || name.endsWith(".css") || ["package.json", "tsconfig.json", "components.json"].includes(name))) {
        const full = path.join(root, file)
        if (fs.statSync(full).size > 2_000_000) warnings.push({file, reason: "File exceeds 2 MB"})
        else files.set(file, fs.readFileSync(full, "utf8"))
      }
    }
  }
  visit("")
  return files
}

// Restrict compiler reads to the inventory. No external modules, plugins or project code are loaded.
function project(files, configs) {
  const paths = Object.create(null)
  for (const [file, config] of configs) {
    if (path.posix.basename(file) !== "package.json" || typeof config.name !== "string") continue
    const dir = path.posix.dirname(file)
    const entries = [config.source, config.module, config.main, "src/index", "index"]
    paths[config.name] = entries.filter(v => typeof v === "string").map(v => path.posix.join(dir, v))
  }
  const compiler = configs.get("tsconfig.json")?.compilerOptions
  for (const [alias, targets] of Object.entries(compiler?.paths ?? {})) {
    if (Array.isArray(targets) && targets.every(t => typeof t === "string")) {
      paths[alias] = targets.map(t => path.posix.join(compiler.baseUrl ?? ".", t))
    }
  }
  const options = {
    allowJs: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.Latest, baseUrl: "/", paths,
  }
  const readFile = name => files.get(name.slice(1))
  const host = {
    getCurrentDirectory: () => "/", getDefaultLibFileName: () => "",
    getCanonicalFileName: name => name, useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n", writeFile() {}, readFile,
    fileExists: name => files.has(name.slice(1)),
    getSourceFile(name, target) {
      const text = readFile(name)
      if (text !== undefined) return ts.createSourceFile(name, text, target, true)
    },
  }
  const roots = [...files.keys()].filter(f => source.test(f) && !example.test(f)).map(f => "/" + f)
  return ts.createProgram(roots, options, host)
}

function renders(node) {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true
  if (ts.isCallExpression(node) && /^(React\.)?(createElement|useRender)$/.test(node.expression.getText())) return true
  return ts.forEachChild(node, renders)
}

function isComponent(declaration) {
  let node = ts.isVariableDeclaration(declaration) ? declaration.initializer :
    ts.isExportAssignment(declaration) ? declaration.expression : declaration
  while (node && ts.isCallExpression(node) && /^(React\.)?(memo|forwardRef)$/.test(node.expression.getText())) {
    node = node.arguments[0]
  }
  if (!node) return false
  if (ts.isClassDeclaration(node)) return node.members.some(m => m.name?.getText() === "render" && renders(m))
  return (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
    node.body && renders(node.body)
}

function line(node) {
  return node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1
}

function componentsOf(program, warnings, capture) {
  const checker = program.getTypeChecker()
  const resolve = s => s && (s.flags & ts.SymbolFlags.Alias) ? checker.getAliasedSymbol(s) : s
  const components = new Map()
  const unresolved = []
  for (const diagnostic of program.getSyntacticDiagnostics()) {
    warnings.push({file: diagnostic.file.fileName.slice(1), reason: "Syntax error TS" + diagnostic.code})
  }
  for (const file of program.getSourceFiles()) {
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
      const spec = statement.moduleSpecifier
      if (!spec || !ts.isStringLiteral(spec) || !spec.text.startsWith(".")) continue
      if (/\.(css|scss|svg|png|jpg|json)$/.test(spec.text)) continue
      if (!checker.getSymbolAtLocation(spec)) {
        unresolved.push({file: file.fileName.slice(1), line: line(statement), specifier: spec.text})
      }
    }
    const fileSymbol = checker.getSymbolAtLocation(file)
    if (!fileSymbol) continue
    for (const item of checker.getExportsOfModule(fileSymbol)) {
      if (item.declarations?.some(d => ts.isExportSpecifier(d) && (d.isTypeOnly || d.parent.parent.isTypeOnly))) continue
      const symbol = resolve(item)
      const decl = symbol?.valueDeclaration
      if (!decl || !isComponent(decl)) continue
      const origin = decl.getSourceFile().fileName.slice(1)
      if (route.test(origin) || example.test(origin) || origin.split("/").includes(".storybook")) continue
      const base = path.posix.parse(origin).name
      const fallback = base === "index" ? path.posix.basename(path.posix.dirname(origin)) : base
      const name = symbol.name === "default" ? fallback.replace(/(^|[-_])(\w)/g, (_, sep, ch) => ch.toUpperCase()) : symbol.name
      if (!/^[A-Z]/.test(name)) continue
      if (!components.has(symbol)) {
        components.set(symbol, {id: origin + "#" + symbol.name, name, ...(capture && /(^|\/)components\/ui\//.test(origin) && snapshot(decl)), file: origin, line: line(decl), exports: [], uses: []})
      }
      components.get(symbol).exports.push({file: file.fileName.slice(1), name: item.name})
    }
  }
  for (const file of program.getSourceFiles()) {
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const symbol = resolve(checker.getSymbolAtLocation(node.tagName))
        const component = components.get(symbol)
        if (component) {
          const location = {file: file.fileName.slice(1), line: line(node)}
          component.uses.push(location)
          if (component.snapshot?.previewHtml) collectExample(component.snapshot, node, location)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  for (const {snapshot} of components.values()) {
    if (!snapshot?.examples?.length) continue
    const counts = new Map()
    for (const {file} of snapshot.examples) counts.set(file, (counts.get(file) ?? 0) + 1)
    snapshot.examples.sort((a,b) => counts.get(b.file) - counts.get(a.file))
    const props = snapshot.examples[0].props
    snapshot.previewHtml = snapshot.previewHtml.replace(/(<span data-folio-prop="(\w+)">)([^<]*)/g,
      (_, start, key, sample) => start + (Object.hasOwn(props,key) ? escapeText(props[key]) : sample))
  }
  return {components: [...components.values()].sort((a,b) => a.id.localeCompare(b.id, "en")), unresolved}
}

export function scan(root, inspectSources, capture = process.env.FOLIO_CAPTURE_SOURCE === "1") {
  const warnings = []
  const files = inventory(root, warnings)
  const configs = new Map()
  for (const [file, text] of files) {
    if (!file.endsWith(".json")) continue
    const {config, error} = ts.parseConfigFileTextToJson(file, text)
    if (error || !config) warnings.push({file, reason: "Invalid configuration"})
    else configs.set(file, config)
  }
  const program = project(files, configs)
  inspectSources?.(program.getSourceFiles())
  const {components, unresolved} = componentsOf(program, warnings, capture)
  const groups = new Map()
  function group(file) {
    let dir = path.posix.dirname(file)
    while (dir !== "." && !files.has(dir + "/package.json")) dir = path.posix.dirname(dir)
    if (!groups.has(dir)) {
      const pkg = configs.get(path.posix.join(dir, "package.json"))
      groups.set(dir, {root: dir, name: pkg?.name ?? dir, version: pkg?.version ?? null,
        evidence: [], tokens: new Set(), componentIds: []})
    }
    return groups.get(dir)
  }
  for (const [file, text] of files) {
    const candidate = group(file)
    if (file.endsWith(".css")) {
      const css = text.replace(/\/\*[\s\S]*?\*\//g, "")
      if (capture) {
        for (const body of css.matchAll(/(?:^|[;}])\s*body\s*\{([^{}]*)}/g)) {
          const font = body[1].match(/(?:^|;)\s*font-family\s*:\s*([\w, " '-]{1,60})(?=;|$)/i)?.[1]?.trim()
          if (font) (candidate.values ??= {}).font = font
          for (const [, key, value] of body[1].matchAll(/(?:^|;)\s*(background(?:-color)?|color)\s*:\s*(#[\da-f]{6})\s*(?=;|$)/gi)) {
            const values = candidate.values ??= {}
            values[key === "color" ? "ink" : "canvas"] = value
          }
        }
        for (const block of css.matchAll(/(?:^|})\s*:root\s*\{([^{}]*)}/g)) {
          for (const [, key, value] of block[1].matchAll(/(--[\w-]+)\s*:\s*(#[\da-f]{6}|[\d.]+(?:rem|px))\s*(?=;|$)/gi)) {
            const values = candidate.values ??= {}
            values[key] = value
          }
        }
      }
      for (const match of css.matchAll(/(--[\w-]+)\s*:/g)) candidate.tokens.add(match[1])
    }
    if (/^https?:\/\/ui\.shadcn\.com\//.test(configs.get(file)?.$schema)) candidate.evidence.push("shadcn: " + file)
    if (/(^|\/)\.storybook\/main\.[jt]s$/.test(file)) candidate.evidence.push("Storybook: " + file)
    if (/\.(story|stories)\.[jt]sx?$/.test(file) && !candidate.evidence.includes("Component stories")) {
      candidate.evidence.push("Component stories")
    }
  }
  for (const component of components) group(component.file).componentIds.push(component.id)
  const systems = []
  for (const candidate of groups.values()) {
    const {tokens, componentIds, evidence} = candidate
    if (!componentIds.length) continue
    if (/(^|[\/-])(ui|design-system|components)$/.test(candidate.name)) evidence.push("UI package name")
    const shared = componentIds.filter(id => /(^|\/)components\/ui\//.test(id))
    if (shared.length) {
      evidence.push("Shared UI directory")
      if (!evidence.includes("UI package name")) candidate.componentIds = shared
    }
    if (tokens.size >= 3 && evidence.length) evidence.push(tokens.size + " CSS custom properties")
    if (evidence.length) systems.push({...candidate, tokens: [...tokens].sort(),
      confidence: evidence.length >= 2 ? "medium" : "low", status: "candidate"})
  }
  return {schemaVersion: 1, sourceFiles: program.getSourceFiles().length, systems, components, unresolved, warnings}
}

// Only emit inert markup. Never evaluate repository modules or JSX expressions.
function snapshot(decl) {
  const variable = ts.isVariableDeclaration(decl)
  const code = variable ? "export const " + decl.getText() : decl.getText()
  if (code.length > 40000) return {}
  const fn = variable ? decl.initializer : decl
  const body = fn?.body
  let root = body && ts.isBlock(body) ? body.statements.find(ts.isReturnStatement)?.expression : body
  while (root && ts.isParenthesizedExpression(root)) root = root.expression
  const escape = escapeText
  const bindings = new Map()
  const param = fn?.parameters?.[0]?.name
  if (param && ts.isObjectBindingPattern(param)) {
    for (const part of param.elements) {
      if (ts.isIdentifier(part.name) && !part.dotDotDotToken)
        bindings.set(part.name.text, part.propertyName?.text ?? part.name.text)
    }
  }
  function render(node) {
    if (ts.isJsxText(node)) return escape(node.text)
    if (ts.isJsxExpression(node)) {
      const expr = node.expression
      if (!expr) return ""
      if (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr)) return escape(expr.text)
      const key = ts.isIdentifier(expr) ? bindings.get(expr.text) :
        ts.isPropertyAccessExpression(expr) && param && ts.isIdentifier(param) &&
        expr.expression.getText() === param.text ? expr.name.text : undefined
      if (!key || !/^[A-Za-z]\w{0,63}$/.test(key) || /password|token|secret|apiKey/i.test(key)) return "…"
      const sample = key === "children" ? "Sample" : "Sample " + key
      return '<span data-folio-prop="' + key + '">' + sample + '</span>'
    }
    if (ts.isJsxFragment(node)) return node.children.map(render).join("")
    if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return ""
    const el = node.openingElement ?? node
    const tag = el.tagName.getText()
    if (!/^(article|section|main|header|footer|div|span|strong|small|p|h[1-6]|button|label|ul|li|em|b|aside|nav)$/.test(tag)) return ""
    const cls = el.attributes.properties.find(a => a.name?.getText() === "className")?.initializer
    const attr = cls && ts.isStringLiteral(cls) ? ' class="' + escape(cls.text) + '"' : ""
    return '<' + tag + attr + '>' + (node.children ?? []).map(render).join("") + '</' + tag + '>'
  }
  const previewHtml = root && render(root)
  return { snapshot: { code, ...(previewHtml && { previewHtml }) } }
}

function escapeText(text) {
  return text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;")
}

// Collect only short, literal text bound to visible slots, never evaluate a spread or call.
function collectExample(snapshot, node, location) {
  if (snapshot.examples?.length >= 20) return
  const props = {}
  function add(key, value) {
    if (value !== undefined && value.length <= 256 && snapshot.previewHtml.includes('data-folio-prop="' + key + '"'))
      props[key] = value
  }
  function literal(expr) {
    if (expr && (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)))
      return expr.text
  }
  for (const attr of node.attributes.properties) {
    if (ts.isJsxSpreadAttribute(attr)) return
    const init = attr.initializer
    add(attr.name.getText(), literal(init && ts.isJsxExpression(init) ? init.expression : init))
  }
  if (ts.isJsxOpeningElement(node) && node.parent.children.length === 1) {
    const child = node.parent.children[0]
    add("children", ts.isJsxText(child) ? child.text.trim() : literal(child.expression))
  }
  if (Object.keys(props).length) (snapshot.examples ??= []).push({...location, props})
}
