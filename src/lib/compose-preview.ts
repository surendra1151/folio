import { transform } from "sucrase"
import type { Contract, RecordItem, Tokens } from "./catalog"

type Source = {name:string; contract:Pick<Contract,"code"|"styles">}
type Linked = Source & {alias:string}

export async function resolveLinks(systemId:string, contract:Pick<Contract,"regions">, read:(id:string)=>Promise<RecordItem>) {
  const ids = new Map<string,string>()
  for (const region of contract.regions ?? []) {
    if (!region.componentId) continue
    if (ids.has(region.component) && ids.get(region.component) !== region.componentId)
      throw new Error("Conflicting library references.")
    ids.set(region.component, region.componentId)
  }
  if (!ids.size || ids.size > 40) throw new Error("No valid library references.")
  return Promise.all([...ids].map(async ([alias,id]) => {
    const record = await read(id)
    if (record.id !== id || record.kind !== "component" || record.systemId !== systemId)
      throw new Error("A linked component is unavailable in this design system.")
    return {alias, name:record.name, contract:record.contract}
  }))
}

function factory(source:Source) {
  if (!source.contract.code?.trim()) throw new Error("Missing React code for " + source.name)
  const {code} = transform(source.contract.code, {
    transforms:["typescript","jsx","imports"], jsxRuntime:"automatic", production:true,
  })
  return JSON.stringify(source.name) + ",function(require,exports){\n" + code + "\n}"
}

export function compose(page:Source, links:Linked[], tokens:Tokens, runtime:string, css:string, nonce:string) {
  const modules = links.map(link=>"["+JSON.stringify(link.alias)+","+factory(link)+"]")
  const script = `
    window.previewFailed = (error) => parent.postMessage({type:"folio-render-error",detail:String(error?.message || "React error").slice(0,160)}, "*")
    window.addEventListener("error",window.previewFailed);
    ${runtime}
    window.mountFolio([${factory(page)}],[${modules.join(",")}])
  `
  const variables = Object.entries(tokens).map(([k,v]) =>
    "--folio-"+k.replace(/[A-Z]/g, c=>"-"+c.toLowerCase())+":"+v+";").join("")
  const styles = [
    "@layer base {*,::before,::after{box-sizing:border-box;border:0 solid;margin:0;padding:0}button,input,select{font:inherit;color:inherit;background:transparent}button{cursor:pointer}svg{display:block}body{font-family:var(--folio-font);background:var(--folio-canvas);color:var(--folio-ink)}}",
    ...links.map(l=>l.contract.styles), page.contract.styles, ":root{"+variables+"}", css,
  ].join("\n").replace(/</g,"\\3c ")
  const policy = "default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"
  return '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer"><style>'+styles+'</style></head><body><div id="root"></div><script nonce="'+nonce+'">'+script.replace(/<\/script/gi,"<\\/script")+'</script></body></html>'
}

export function classCandidates(sources:Source[]) {
  return sources.flatMap(s => (s.contract.code ?? "").match(/[a-zA-Z0-9_:/!%.[\]#(),-]+/g) ?? [])
    .filter(name=>!name.startsWith("//") && !name.includes("url("))
}
