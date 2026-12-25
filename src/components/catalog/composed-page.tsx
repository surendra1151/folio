"use client"

import {useEffect, useRef, useState} from "react"
import {api, type Contract, type Tokens} from "@/lib/catalog"
import {utilities} from "@/lib/preview-css"

let bundle: Promise<string> | undefined
function loadRuntime() {
  return bundle ??= fetch("/folio-preview.js").then(async response => {
    if (!response.ok || !response.headers.get("content-type")?.includes("javascript")) throw new Error("Preview runtime unavailable")
    return response.text()
  }).catch(error => {bundle=undefined; throw error})
}

export function ComposedPage({title,systemId,contract,tokens,phone,expanded=false}:{
  title:string;systemId:string;contract:Contract;tokens:Tokens;phone:boolean;expanded?:boolean
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [refresh,setRefresh] = useState(0)
  const [state,setState] = useState<{doc?:string;message:string;failed?:boolean;warning?:boolean}>({message:"Loading library components…"})
  const regions = JSON.stringify(contract.regions)
  const expected = new Set(contract.regions?.filter(r=>r.componentId).map(r=>r.component)).size
  const palette = JSON.stringify(tokens)
  const {code,styles} = contract
  useEffect(()=>{
    let active=true
    let timeout: ReturnType<typeof setTimeout>
    function fail(error?: unknown) {
      clearTimeout(timeout)
      if (active) setState({failed:true,message:"Live render unavailable. " + (error instanceof Error ? error.message.slice(0,180) : "The frame did not respond.")})
    }
    function receive(event:MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== "null") return
      if (event.data?.type === "folio-render-error") return fail(new Error(String(event.data.detail ?? "Invalid render result")))
      if (event.data?.type !== "folio-rendered") return
      clearTimeout(timeout)
      const {instances, linked} = event.data
      if (!Number.isSafeInteger(instances) || !Number.isSafeInteger(linked)) return fail(new Error(String(event.data.detail ?? "Invalid render result")))
      const issues = [
        event.data.empty && "Preview appears empty",
        event.data.overflow && "Horizontal overflow",
        event.data.repeated && "Repeated defaults",
        Number.isSafeInteger(event.data.unnamed) && event.data.unnamed > 0 && "Check control labels",
        linked < expected && "Some links did not render",
      ].filter(Boolean)
      const message = [`Live React · ${linked} linked · ${instances} rendered`, ...issues].join(" · ")
      setState(prev=>({...prev,message,warning:issues.length>0}))
    }
    window.addEventListener("message",receive)
    async function run() {
      const [{compose,resolveLinks,classCandidates},runtime] = await Promise.all([import("@/lib/compose-preview"),loadRuntime()])
      const page={name:title,contract:{code,styles}}
      const links=await resolveLinks(systemId,{regions:JSON.parse(regions)},api.record)
      if (!active) return
      const css=await utilities("",undefined,classCandidates([page,...links]))
      if (!active) return
      const doc=compose(page,links,JSON.parse(palette),runtime,css,crypto.randomUUID())
      setState({doc,message:"Rendering library components…"})
      timeout=setTimeout(fail,10000)
    }
    const timer=setTimeout(()=>{
      setState({message:"Loading library components…"})
      run().catch(fail)
    },100)
    return ()=>{active=false;clearTimeout(timer);clearTimeout(timeout);window.removeEventListener("message",receive)}
  },[title,systemId,code,styles,regions,palette,refresh,expected])
  return <div className={"flex min-h-0 w-full flex-col "+(expanded ? "flex-1" : "")}>
    <div className="flex items-center justify-between gap-3 px-2 py-2 text-xs">
      <span role="status" className={state.failed || state.warning ? "text-amber-300" : "text-zinc-300"}>{state.message}</span>
      <button type="button" className="shrink-0 text-violet-200" onClick={()=>setRefresh(n=>n+1)}>Reload components</button>
    </div>
    {state.doc && <iframe ref={frame} sandbox="allow-scripts" referrerPolicy="no-referrer" title={title+" live React preview"} srcDoc={state.doc}
      className="mx-auto min-h-0 max-w-full flex-1 rounded-lg border border-white/10 bg-zinc-950"
      style={{width:phone?375:"100%", minHeight:expanded?0:500}}/>}
  </div>
}
