import test from "node:test"
import assert from "node:assert/strict"
import { Script } from "node:vm"
import { readFile } from "node:fs/promises"
import { resolveLinks, compose, classCandidates } from "../src/lib/compose-preview.ts"

const region = {name:"Revenue",component:"SummaryCard",componentId:"abc"}
const contract = {regions:[region,region]}
const saved = {id:"abc",systemId:"sys",kind:"component",name:"SummaryCard",contract:{code:'export function SummaryCard({title="Revenue"}){return <strong className="text-xl">{title}</strong>}' }}
const page = {name:"Dashboard",contract:{code:`import {SummaryCard} from './SummaryCard'
export function Dashboard(){return <section><SummaryCard/><SummaryCard title="Cost"/></section>}`}}

test("page resolves by ID once per component and reads the latest revision on reload", async()=>{
  let reads=0
  const load=async id=>{reads++;assert.equal(id,"abc");return saved}
  const links=await resolveLinks("sys",contract,load)
  assert.equal(reads,1)
  assert.equal(links.length,1)
  const updated=await resolveLinks("sys",contract,async()=>({...saved,name:"RenamedCard"}))
  assert.equal(updated[0].name,"RenamedCard")
  assert.equal(updated[0].alias,"SummaryCard")
})

test("rejects unrelated records and conflicting aliases",async()=>{
  for (const patch of [{systemId:"other"},{id:"other"},{kind:"page"}])
    await assert.rejects(resolveLinks("sys",contract,async()=>({...saved,...patch})))
  await assert.rejects(resolveLinks("sys",{regions:[region,{...region,componentId:"other"}]},async()=>saved))
})

test("composed document contains the saved TSX, allows no remote dependencies and parses with the production runtime", async()=>{
  const runtime=await readFile("public/folio-preview.js","utf8")
  const links=await resolveLinks("sys",contract,async()=>saved)
  const html=compose(page,links,{accent:"#abcdef"},runtime,"","test")
  assert.ok(classCandidates([page,...links]).includes("text-xl"))
  assert.ok(html.includes("default-src 'none'"))
  assert.ok(html.includes("--folio-accent:#abcdef"))
  assert.ok(html.includes("Revenue"))
  assert.ok(html.includes("Cost"))
  const body=html.split('<script nonce="test">')[1].split('</script>')[0]
  assert.doesNotThrow(()=>new Script(body))
  assert.throws(()=>compose(page,[{...links[0],contract:{}}],{},runtime,"","test"), /Missing React code/)
})
