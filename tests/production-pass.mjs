/**
 * Production pass for Folio.
 *
 * UI cases drive Chrome against the local app. Interface cases call the
 * composer the same way the page does, then say whether the result is a
 * specimen Folio knows how to draw or a brief it folded into a nearer shape.
 *
 * Run with the dev server already up: npm run test:browser
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import puppeteer from "puppeteer-core"

const BASE = process.env.FOLIO_URL ?? "http://127.0.0.1:3847"
const CHROME = process.env.CHROME_PATH ?? "/usr/local/bin/google-chrome"

const results = []

function record(group, id, name, ok, detail) {
  results.push({ group, id, name, ok, detail })
  const mark = ok ? "pass" : "fail"
  console.log(`${mark}  ${id}  ${name}${detail ? ` — ${detail}` : ""}`)
}

async function check(group, id, name, fn) {
  try {
    const detail = await fn()
    record(group, id, name, true, typeof detail === "string" ? detail : "")
  } catch (error) {
    record(group, id, name, false, error instanceof Error ? error.message : String(error))
  }
}

async function text(page, root = "body") {
  return page.$eval(root, (element) => element.innerText)
}

async function setNativeValue(page, selector, value) {
  await page.$eval(
    selector,
    (element, next) => {
      const prototype = Object.getOwnPropertyDescriptor(
        element instanceof HTMLTextAreaElement
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype,
        "value",
      )
      prototype.set.call(element, next)
      element.dispatchEvent(new Event("input", { bubbles: true }))
    },
    value,
  )
}

async function clickExact(page, label) {
  const clicked = await page.evaluate((name) => {
    const button = [...document.querySelectorAll("button")].find(
      (item) => item.textContent.trim() === name && !item.disabled,
    )
    if (!button) return false
    button.click()
    return true
  }, label)
  if (!clicked) throw new Error(`no enabled button named ${label}`)
}

async function waitForText(page, snippet, timeout = 15000) {
  await page.waitForFunction(
    (value) => document.body.innerText.includes(value),
    { timeout },
    snippet,
  )
}

async function composeFromLibrary(page, brief) {
  await page.goto(BASE, { waitUntil: "networkidle0" })
  await page.waitForSelector("#new-brief")
  await page.$eval("#new-brief", (element) => {
    element.value = ""
  })
  await page.click("#new-brief")
  await page.type("#new-brief", brief)
  await clickExact(page, "Compose")
  await page.waitForFunction(() => location.pathname.startsWith("/g/"), { timeout: 20000 })
  await page.waitForSelector("#brief")
}

async function composeAgain(page, brief, ready) {
  await page.$eval("#brief", (element) => {
    const prototype = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")
    prototype.set.call(element, "")
    element.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await page.click("#brief")
  await page.type("#brief", brief)
  await clickExact(page, "Compose again")
  await page.waitForFunction(
    (name) => [...document.querySelectorAll("main p")].some((node) => node.textContent.trim() === name),
    { timeout: 20000 },
    ready,
  )
}

const supported = [
  {
    id: "IF-card",
    brief: "Quiet billing card for an overdue invoice. Show the amount, the due date, and a single pay action.",
    scenario: "card",
    name: "BillingCard",
    sees: ["Pay invoice", "$2,480.00", "Overdue"],
  },
  {
    id: "IF-form",
    brief: "Signup form for a design critique tool. Name, work email, and role. No marketing checkbox.",
    scenario: "form",
    name: "LibraryForm",
    sees: ["Create account", "Work email"],
    misses: ["Email me product updates"],
  },
  {
    id: "IF-list",
    brief: "Dense deploy list for a frontend service: environment, commit, status, and who shipped it.",
    scenario: "list",
    name: "DeployList",
    sees: ["Production", "Shipped", "Staging"],
  },
  {
    id: "IF-dashboard",
    brief: "Dashboard of projects with search, a status filter, and both a list view and a grid view.",
    scenario: "dashboard",
    name: "ProjectsDashboard",
    sees: ["Search", "List", "Grid", "Atlas rebrand", "New project"],
  },
  {
    id: "IF-empty",
    brief: "Empty state for a component library that has no saved facets yet.",
    scenario: "empty",
    name: "LibraryEmpty",
    sees: ["No saved facets"],
  },
  {
    id: "IF-pricing",
    brief: "Three-tier pricing for a studio plan, with the middle tier emphasized.",
    scenario: "pricing",
    name: "StudioPlans",
    sees: ["Emphasized", "$16"],
  },
  {
    id: "IF-dialog",
    brief: "Confirmation dialog before discarding unsaved component revisions.",
    scenario: "dialog",
    name: "LibraryDialog",
    sees: ["Discard this revision?", "Keep working"],
  },
  {
    id: "IF-stats",
    brief: "Deploy stats for success rate, median build time, and failures today.",
    scenario: "stats",
    name: "DeployStats",
    sees: ["98.4%", "Median"],
  },
  {
    id: "IF-banner",
    brief: "Banner for an overdue invoice that still needs a reminder.",
    scenario: "banner",
    name: "BillingBanner",
    sees: ["9 days overdue", "Pay invoice"],
  },
]

const unsupported = [
  ["navbar", "Top navigation bar with logo, four links, and a sign-in button."],
  ["sidebar", "Application sidebar with sections for inbox, projects, and settings."],
  ["table", "Sortable data table of invoices with columns for number, client, amount, and status."],
  ["tabs", "Tabs for overview, activity, and billing on an account page."],
  ["breadcrumb", "Breadcrumb for workspace, then project, then settings."],
  ["pagination", "Pagination control for a list of fifty projects, showing page 2 of 5."],
  ["datepicker", "Date picker for choosing an invoice due date."],
  ["menu", "Dropdown menu on a project row with rename, duplicate, and archive."],
  ["toast", "Toast that confirms the invoice was sent and offers undo."],
  ["chart", "Line chart of deploy success over the last thirty days."],
  ["calendar", "Month calendar of team on-call shifts."],
  ["stepper", "Three-step wizard for inviting a teammate: email, role, then review."],
  ["kanban", "Kanban board with columns for draft, review, and shipped."],
  ["accordion", "Accordion of frequently asked billing questions."],
  ["upload", "File upload dropzone for a brand guidelines PDF."],
  ["slider", "Slider for choosing a contrast target between 3 and 7."],
  ["command", "Command palette for jumping to a component by name."],
  ["hero", "Marketing hero with a headline, a paragraph, and two calls to action."],
]

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: mkdtempSync(join(tmpdir(), "folio-pass-")),
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  const pageErrors = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  await page.setViewport({ width: 1280, height: 900 })
  const context = browser.defaultBrowserContext()
  await context.overridePermissions(BASE, ["clipboard-read", "clipboard-write"])

  await check("library", "UI-01", "Library opens empty", async () => {
    await page.goto(BASE, { waitUntil: "networkidle0" })
    await waitForText(page, "Nothing saved yet.")
    await waitForText(page, "Folio")
  })

  await check("library", "UI-02", "A short brief explains itself", async () => {
    await page.click("#new-brief")
    await page.type("#new-brief", "hi")
    await clickExact(page, "Compose")
    await waitForText(page, "Describe the component in a sentence.")
    if (page.url() !== `${BASE}/`) throw new Error(`left the library: ${page.url()}`)
  })

  await check("studio", "UI-03", "Compose opens the billing card", async () => {
    await composeFromLibrary(page, supported[0].brief)
    const body = await text(page)
    for (const snippet of supported[0].sees) {
      if (!body.includes(snippet)) throw new Error(`missing ${snippet}`)
    }
    if (!body.includes("BillingCard")) throw new Error("component name missing")
  })

  await check("studio", "UI-04", "Empty, loading, and error are separate views", async () => {
    await clickExact(page, "Empty")
    await waitForText(page, "No open invoices")
    await clickExact(page, "Loading")
    await waitForText(page, "Loading")
    await clickExact(page, "Error")
    await waitForText(page, "Invoice didn't load")
    await clickExact(page, "Default")
    await waitForText(page, "Pay invoice")
  })

  await check("studio", "UI-05", "Phone frame narrows the canvas and does not scroll sideways", async () => {
    await clickExact(page, "Phone")
    await page.waitForFunction(() => {
      const frame = document.querySelector("main .max-w-\\[390px\\]")
      return frame instanceof HTMLElement && frame.getBoundingClientRect().width <= 390
    })
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    await clickExact(page, "Desk")
    if (overflow > 1) throw new Error(`horizontal overflow ${overflow}px`)
  })

  await check("studio", "UI-06", "Anatomy, critique, and access describe this revision", async () => {
    await clickExact(page, "Anatomy")
    await waitForText(page, "Primary action")
    await clickExact(page, "Critique")
    await waitForText(page, "One filled action")
    await clickExact(page, "Access")
    await waitForText(page, "4.5:1")
    await clickExact(page, "Code")
    await waitForText(page, "export function BillingCard")
  })

  await check("studio", "UI-07", "Copy puts the component on the clipboard", async () => {
    await clickExact(page, "Copy")
    await page.waitForFunction(
      () => document.body.innerText.includes("Copied") || document.body.innerText.includes("blocked clipboard"),
      { timeout: 5000 },
    )
    const body = await text(page)
    if (body.includes("blocked clipboard")) return "headless Chrome refused the clipboard; the studio says so"
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    if (!copied.includes("export function BillingCard")) throw new Error("clipboard did not hold the component")
  })

  await check("studio", "UI-08", "Download offers a tsx file", async () => {
    const client = await page.createCDPSession()
    const dir = mkdtempSync(join(tmpdir(), "folio-download-"))
    await client.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, eventsEnabled: true })
    await clickExact(page, "Download")
    await page.waitForFunction(
      (folder) => {
        // The file lands asynchronously. The assertion below checks the directory from Node.
        return Boolean(folder)
      },
      {},
      dir,
    )
    await new Promise((resolve) => setTimeout(resolve, 500))
    const { readdirSync } = await import("node:fs")
    const files = readdirSync(dir)
    if (!files.some((file) => file.endsWith(".tsx"))) throw new Error(`no tsx download in ${files.join(", ") || "empty dir"}`)
  })

  await check("studio", "UI-09", "A revision keeps the earlier one", async () => {
    await page.click("#revision")
    await page.type("#revision", "Make it warmer")
    await clickExact(page, "Revise")
    await waitForText(page, "Rev 2")
    await waitForText(page, "Warm")
    await clickExact(page, "Rev 1")
    await waitForText(page, "Quiet")
    await clickExact(page, "Rev 2")
  })

  await check("studio", "UI-10", "Renamed title survives a reload", async () => {
    await page.focus("header input")
    await setNativeValue(page, "header input", "Northwind card")
    await page.$eval("header input", (element) => element.blur())
    await page.reload({ waitUntil: "networkidle0" })
    await page.waitForSelector("header input")
    const value = await page.$eval("header input", (element) => element.value)
    if (value !== "Northwind card") throw new Error(`title is ${value}`)
  })

  for (const specimen of supported.slice(1)) {
    await check("interfaces", specimen.id, `Renders ${specimen.scenario}`, async () => {
      await composeAgain(page, specimen.brief, specimen.name)
      const body = await text(page, "main")
      if (!body.toLowerCase().includes(specimen.scenario)) {
        throw new Error(`scenario badge or summary missing ${specimen.scenario}`)
      }
      for (const snippet of specimen.sees) {
        if (!body.toLowerCase().includes(snippet.toLowerCase())) throw new Error(`missing ${snippet}`)
      }
      for (const snippet of specimen.misses ?? []) {
        if (body.includes(snippet)) throw new Error(`should not show ${snippet}`)
      }
    })
  }

  await check("interfaces", "IF-phone", "A phone number added in the brief appears on the form", async () => {
    await page.$eval("#brief", (element) => {
      const prototype = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")
      prototype.set.call(element, "")
      element.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await page.click("#brief")
    await page.type(
      "#brief",
      "Signup form for a design critique tool. Name, work email, and role. No marketing checkbox. Add a phone number too.",
    )
    await clickExact(page, "Compose again")
    await waitForText(page, "and phone")
    const phone = await page.$eval('main input[type="tel"]', (element) => element.value)
    if (phone !== "+1 415 555 0198") throw new Error(`phone value is ${phone}`)
    const body = await text(page, "main")
    if (!body.includes("Create account")) throw new Error("the signup form was replaced")
    if (body.includes("Email me product updates")) throw new Error("the marketing checkbox came back")
  })

  await check("dashboard", "UI-11", "Search, status, and grid change the same projects", async () => {
    await composeAgain(page, supported.find((item) => item.id === "IF-dashboard").brief, "ProjectsDashboard")
    await clickExact(page, "Grid")
    const search = await page.$('input[type="search"]')
    if (!search) throw new Error("search field missing")
    await setNativeValue(page, 'input[type="search"]', "Harbor")
    await waitForText(page, "Harbor site")
    const narrowed = await text(page, "main")
    if (narrowed.includes("Atlas rebrand")) throw new Error("search did not narrow the projects")
    await clickExact(page, "Archived")
    await waitForText(page, "No projects match")
    await clickExact(page, "Clear")
    await waitForText(page, "Atlas rebrand")
  })

  await check("dashboard", "UI-12", "Revision to cards keeps the dashboard and adds an image", async () => {
    await page.click("#revision")
    await page.type("#revision", "Make the projects list as card and add image place holder")
    await clickExact(page, "Revise")
    await waitForText(page, "image placeholder")
    await waitForText(page, "Image")
    await waitForText(page, "Search")
    const body = await text(page)
    if (body.includes("4 in this list")) throw new Error("revision fell back to the generic list")
    if (!body.includes("Rev 2")) throw new Error("revision was not kept")
  })

  await check("studio", "UI-13", "Preview submit does not leave the studio", async () => {
    await composeAgain(page, supported.find((item) => item.id === "IF-form").brief, "LibraryForm")
    const before = page.url()
    await page.evaluate(() => {
      const form = document.querySelector("main form")
      form?.requestSubmit()
    })
    await new Promise((resolve) => setTimeout(resolve, 300))
    if (page.url() !== before) throw new Error(`submit navigated to ${page.url()}`)
  })

  await check("library", "UI-14", "Search, filter, duplicate, and delete", async () => {
    await page.goto(BASE, { waitUntil: "networkidle0" })
    await waitForText(page, "1 piece")
    await setNativeValue(page, "input[placeholder='Name or brief']", "zzzz-not-a-piece")
    await waitForText(page, "Nothing matches.")
    await setNativeValue(page, "input[placeholder='Name or brief']", "")
    await clickExact(page, "Dashboard")
    await waitForText(page, "Nothing matches.")
    await clickExact(page, "All")
    await waitForText(page, "Open")
    await clickExact(page, "Duplicate")
    await page.waitForFunction(() => location.pathname.startsWith("/g/"), { timeout: 10000 })
    await page.goto(BASE, { waitUntil: "networkidle0" })
    await waitForText(page, "2 pieces")
    await clickExact(page, "Delete")
    await clickExact(page, "Keep")
    await waitForText(page, "2 pieces")
    const deletes = await page.$$("button")
    await clickExact(page, "Delete")
    await waitForText(page, "Delete")
    await page.evaluate(() => {
      const confirm = [...document.querySelectorAll("button")].find(
        (item) => item.textContent.trim() === "Delete" && item.className.includes("destructive"),
      )
      confirm?.click()
    })
    await waitForText(page, "1 piece")
    void deletes
  })

  await check("studio", "UI-15", "A missing piece says so", async () => {
    await page.goto(`${BASE}/g/not-a-real-piece`, { waitUntil: "networkidle0" })
    await waitForText(page, "This piece is not in the library.")
    await clickExact(page, "Back to the library")
    await page.waitForFunction(() => location.pathname === "/", { timeout: 10000 })
  })

  await check("studio", "UI-16", "Phone width does not clip a dashboard", async () => {
    await page.setViewport({ width: 390, height: 844 })
    await composeFromLibrary(
      page,
      "Dashboard of projects with search, a status filter, and both a list view and a grid view.",
    )
    await waitForText(page, "Atlas rebrand")
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    await page.setViewport({ width: 1280, height: 900 })
    if (overflow > 1) throw new Error(`horizontal overflow ${overflow}px`)
  })

  await check("api", "API-01", "Short, huge, and cross-site briefs are refused", async () => {
    const short = await fetch(`${BASE}/api/compose`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "hi", mode: "create" }),
    })
    if (short.status !== 400) throw new Error(`short brief status ${short.status}`)
    const huge = await fetch(`${BASE}/api/compose`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "x".repeat(801), mode: "create" }),
    })
    if (huge.status !== 400) throw new Error(`long brief status ${huge.status}`)
    const cross = await fetch(`${BASE}/api/compose`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ prompt: "A billing card for an overdue invoice.", mode: "create" }),
    })
    if (cross.status !== 403) throw new Error(`cross-site status ${cross.status}`)
  })

  for (const [id, brief] of unsupported) {
    await check("coverage", `GAP-${id}`, `Untaught interface: ${id}`, async () => {
      const response = await fetch(`${BASE}/api/compose`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: brief, mode: "create" }),
      })
      if (!response.ok) throw new Error(`composer status ${response.status}`)
      const payload = await response.json()
      const facet = payload.facet
      if (!facet?.views?.default) throw new Error("no component returned")
      const kind = facet.views.default.kind
      return `folded into ${facet.flags.scenario}/${facet.flags.domain} (${kind}) as ${facet.name}`
    })
  }

  await check("studio", "UI-17", "No page errors during the pass", async () => {
    if (pageErrors.length) throw new Error(pageErrors.join(" | "))
  })

  await browser.close()

  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length) {
    console.log("\nFailed")
    for (const item of failed) console.log(`- ${item.id} ${item.name}: ${item.detail}`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
