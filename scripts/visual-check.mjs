// Run with local synthetic fixtures only. Keep generated markup inside a sandboxed iframe.
import {createRequire} from "node:module"
import {readFileSync} from "node:fs"
import assert from "node:assert/strict"
import {compose,classCandidates} from "../src/lib/compose-preview.ts"
import {utilities} from "../src/lib/preview-css.ts"
const {chromium}=createRequire(import.meta.url)("playwright")
const runtime=readFileSync("public/folio-preview.js","utf8")
const theme=async()=>readFileSync("node_modules/tailwindcss/theme.css","utf8")
const browser=await chromium.launch({channel:"chrome",headless:true})
try {
  for (const path of process.argv.slice(2)) {
    const {page,lib,tokens,expected}=JSON.parse(readFileSync(path,"utf8"))
    const links=Object.entries(lib).map(([name,code])=>({name,alias:name,contract:{code}}))
    const css=await utilities("",theme,classCandidates([page,...links]))
    const doc=compose(page,links,tokens,runtime,css,crypto.randomUUID())
    for (const width of [375,768,1280]) {
      const tab=await browser.newPage({viewport:{width,height:900}})
      await tab.route("**/*",route=>route.abort())
      await tab.route("https://fixture.invalid/",route=>route.fulfill({contentType:"text/html",body:'<body style="margin:0"><iframe style="border:0;width:100%;height:900px" sandbox="allow-scripts"></iframe></body>'}))
      await tab.goto('https://fixture.invalid/')
      await tab.evaluate(html=>{
        window.addEventListener("message",e=>{if(e.source===frames[0]) window.report=e.data})
        document.querySelector("iframe").srcdoc=html
      },doc)
      await tab.waitForFunction(()=>window.report?.type,{},{timeout:5000})
      const report=await tab.evaluate(()=>window.report)
      console.log(page.name,width,report)
      assert.equal(report.type,"folio-rendered")
      assert.equal(report.linked,links.length)
      assert.equal(report.overflow,false)
      assert.equal(report.empty,false)
      assert.equal(report.unnamed,0)
      assert.equal(report.repeated,false)
      const frame=tab.frames()[1]
      if (expected) {
        for (const text of expected) assert.ok((await frame.locator("body").innerText()).includes(text),text)
      }
      if (lib.FinancialSummaryCard) {
        assert.deepEqual(await frame.locator("article").allTextContents(),["Revenue$120","Expenses$70","Net Profit$50"])
        const boxes=await frame.locator("article").evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top))
        assert.equal(new Set(boxes).size,width<768?3:1)
      }
      if (page.name==="EmailSignupForm") {
        assert.equal(await frame.locator('input[type=email]').count(),1)
        await frame.locator('input[type=email]').fill("test@example.org")
        await frame.locator('button[type=submit]').click({timeout:3000})
      }
      await tab.close()
    }
  }
} finally {await browser.close()}
