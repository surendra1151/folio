import type { BadgeKind, DomainId, Scenario } from "./types"
import { subjectFrom } from "./intent"

export type FieldCopy = {
  label: string
  placeholder: string
  value: string
  type?: "text" | "email" | "tel"
}

export type RowCopy = {
  initials: string
  title: string
  meta: string
  status: string
  kind: BadgeKind
}

export type PlanCopy = {
  name: string
  price: string
  cadence: string
  detail: string
  features: string[]
  featured: boolean
}

export type StatCopy = {
  label: string
  value: string
  hint: string
}

export type Copy = {
  domainLabel: string
  componentBase: string
  eyebrow: string
  title: string
  shortTitle: string
  amount?: string
  lede: string
  meta: string
  badge: string
  badgeKind: BadgeKind
  primary: string
  secondary: string
  fields: FieldCopy[]
  checkLabel: string
  rows: RowCopy[]
  plans: PlanCopy[]
  stats: StatCopy[]
  emptyTitle: string
  emptyBody: string
  emptyAction: string
  errorTitle: string
  errorBody: string
  errorAction: string
  dialogEyebrow: string
  dialogTitle: string
  dialogBody: string
  confirm: string
  cancel: string
  bannerTitle: string
  bannerBody: string
}

const billing: Copy = {
  domainLabel: "billing",
  componentBase: "Billing",
  eyebrow: "Invoice",
  title: "INV-2048",
  shortTitle: "Invoice",
  amount: "$2,480.00",
  lede: "Northwind Studio, brand guidelines and the March retainer.",
  meta: "Due 12 Mar · Net 15 · Sent to accounts",
  badge: "Overdue",
  badgeKind: "warn",
  primary: "Pay invoice",
  secondary: "View details",
  fields: [
    { label: "Client", placeholder: "Studio or company", value: "Northwind Studio" },
    { label: "Amount", placeholder: "0.00", value: "2480.00" },
    { label: "Due date", placeholder: "12 Mar", value: "12 Mar" },
  ],
  checkLabel: "Email the client when this is sent",
  rows: [
    { initials: "IN", title: "INV-2048", meta: "Northwind · Due 12 Mar", status: "Overdue", kind: "warn" },
    { initials: "IN", title: "INV-2041", meta: "Harbor Press · Due 2 Apr", status: "Open", kind: "neutral" },
    { initials: "IN", title: "INV-2036", meta: "Field Notes · Paid 28 Feb", status: "Paid", kind: "good" },
  ],
  plans: [
    { name: "Starter", price: "$0", cadence: "per month", detail: "One client, manual reminders.", features: ["3 open invoices", "PDF export"], featured: false },
    { name: "Studio", price: "$18", cadence: "per month", detail: "For a practice that bills monthly.", features: ["Reminders", "Client portal", "Receipts"], featured: true },
    { name: "House", price: "$42", cadence: "per month", detail: "More than one book of work.", features: ["Seats", "Tax exports", "Audit log"], featured: false },
  ],
  stats: [
    { label: "Open", value: "$6,140", hint: "4 invoices" },
    { label: "Overdue", value: "$2,480", hint: "1 past due" },
    { label: "Collected", value: "$18,200", hint: "This quarter" },
  ],
  emptyTitle: "No open invoices",
  emptyBody: "Payments show up here once a client is billed.",
  emptyAction: "New invoice",
  errorTitle: "Invoice didn't load",
  errorBody: "The billing record didn't come back. The last amounts on screen are stale.",
  errorAction: "Try again",
  dialogEyebrow: "Unsaved invoice",
  dialogTitle: "Discard this invoice?",
  dialogBody: "The line items you added will not be saved.",
  confirm: "Discard invoice",
  cancel: "Keep editing",
  bannerTitle: "This invoice is 9 days overdue",
  bannerBody: "Accounts has the PDF. A reminder has not been sent.",
}

const deploy: Copy = {
  domainLabel: "deploys",
  componentBase: "Deploy",
  eyebrow: "Production",
  title: "web · main",
  shortTitle: "Production",
  lede: "a1c4e90 · Canvas polish for the component studio.",
  meta: "Shipped 14 minutes ago by Mira Chen",
  badge: "Shipped",
  badgeKind: "good",
  primary: "Open deploy",
  secondary: "Compare",
  fields: [
    { label: "Service", placeholder: "web", value: "web" },
    { label: "Branch", placeholder: "main", value: "main" },
    { label: "Commit", placeholder: "a1c4e90", value: "a1c4e90" },
  ],
  checkLabel: "Promote this preview to production",
  rows: [
    { initials: "PR", title: "Production", meta: "main · a1c4e90 · Mira Chen", status: "Shipped", kind: "good" },
    { initials: "PV", title: "Preview", meta: "pr-188 · b70d21a · Jonah Hale", status: "Building", kind: "neutral" },
    { initials: "ST", title: "Staging", meta: "main · 9ff01c2 · Mira Chen", status: "Failed", kind: "bad" },
  ],
  plans: [
    { name: "Preview", price: "Included", cadence: "per branch", detail: "A URL for every pull request.", features: ["7-day logs", "One reviewer"], featured: false },
    { name: "Production", price: "$24", cadence: "per service", detail: "The environment people actually use.", features: ["Instant rollback", "Alerts", "90-day logs"], featured: true },
    { name: "Platform", price: "$80", cadence: "per service", detail: "When more than one team ships.", features: ["Protected env", "Audit log", "SSO"], featured: false },
  ],
  stats: [
    { label: "Success", value: "98.4%", hint: "Last 30 days" },
    { label: "Median", value: "1m 12s", hint: "Build and ship" },
    { label: "Failed", value: "2", hint: "Today" },
  ],
  emptyTitle: "No deploys for this service",
  emptyBody: "The first push to this repo will land here with its commit and author.",
  emptyAction: "View the repo",
  errorTitle: "Deploy status didn't load",
  errorBody: "The pipeline answered too late. Don't treat the last badge as current.",
  errorAction: "Retry",
  dialogEyebrow: "Production",
  dialogTitle: "Roll back this deploy?",
  dialogBody: "Production returns to 9ff01c2. The current build stays in the history.",
  confirm: "Roll back",
  cancel: "Keep this build",
  bannerTitle: "Staging failed on 9ff01c2",
  bannerBody: "Typecheck passed. The preview step exited before the URL was published.",
}

const support: Copy = {
  domainLabel: "support",
  componentBase: "Support",
  eyebrow: "Ticket",
  title: "Keyboard trap in the dialog",
  shortTitle: "Ticket 418",
  lede: "Focus never leaves the confirm button. Reported from the billing flow.",
  meta: "Opened 2 hours ago · Waiting on design",
  badge: "Waiting",
  badgeKind: "warn",
  primary: "Reply",
  secondary: "Assign",
  fields: [
    { label: "Subject", placeholder: "What broke", value: "Focus is trapped in the dialog" },
    { label: "Requester", placeholder: "name@studio.com", value: "ada@northwind.studio", type: "email" },
    { label: "Product area", placeholder: "Billing", value: "Billing" },
  ],
  checkLabel: "Send a copy to the requester",
  rows: [
    { initials: "AD", title: "Keyboard trap in the dialog", meta: "Ada · Billing · 2h", status: "Waiting", kind: "warn" },
    { initials: "JO", title: "Invoice PDF clips the total", meta: "Jonah · Billing · 5h", status: "Open", kind: "neutral" },
    { initials: "MI", title: "Empty state has no next step", meta: "Mira · Library · 1d", status: "Solved", kind: "good" },
  ],
  plans: [
    { name: "Inbox", price: "$0", cadence: "per month", detail: "A shared queue for a small team.", features: ["3 seats", "Email in"], featured: false },
    { name: "Desk", price: "$12", cadence: "per seat", detail: "When more than one person answers.", features: ["Assignment", "Macros", "Notes"], featured: true },
    { name: "Floor", price: "$28", cadence: "per seat", detail: "A queue with a real audit.", features: ["SLAs", "CSAT", "Exports"], featured: false },
  ],
  stats: [
    { label: "Open", value: "14", hint: "Across billing" },
    { label: "Waiting", value: "6", hint: "On us" },
    { label: "Median reply", value: "38m", hint: "This week" },
  ],
  emptyTitle: "Inbox is clear",
  emptyBody: "New tickets land here with the product area already attached.",
  emptyAction: "Write a reply template",
  errorTitle: "Ticket didn't load",
  errorBody: "The thread is still in the queue. This panel doesn't have the latest reply.",
  errorAction: "Reload ticket",
  dialogEyebrow: "Ticket 418",
  dialogTitle: "Close this ticket?",
  dialogBody: "Ada will get the solved note. You can reopen it from the queue.",
  confirm: "Close ticket",
  cancel: "Keep it open",
  bannerTitle: "This ticket has been waiting for 2 hours",
  bannerBody: "The last reply asked for a keyboard path through the dialog.",
}

const team: Copy = {
  domainLabel: "the team",
  componentBase: "Team",
  eyebrow: "Member",
  title: "Mira Chen",
  shortTitle: "Mira",
  lede: "Design engineer. Ships the component library and reviews the dense screens.",
  meta: "Studio seat · Joined March 2024",
  badge: "Owner",
  badgeKind: "neutral",
  primary: "Invite",
  secondary: "Manage seat",
  fields: [
    { label: "Name", placeholder: "Mira Chen", value: "Mira Chen" },
    { label: "Work email", placeholder: "mira@studio.com", value: "mira@studio.com", type: "email" },
    { label: "Role", placeholder: "Design engineer", value: "Design engineer" },
  ],
  checkLabel: "Email me product updates",
  rows: [
    { initials: "MC", title: "Mira Chen", meta: "Design engineer · Owner", status: "Active", kind: "good" },
    { initials: "JH", title: "Jonah Hale", meta: "Frontend · Editor", status: "Active", kind: "good" },
    { initials: "AL", title: "Ada Lorne", meta: "Invite sent · Viewer", status: "Pending", kind: "warn" },
  ],
  plans: [
    { name: "Solo", price: "$0", cadence: "per month", detail: "One person, the full studio.", features: ["1 seat", "Local history"], featured: false },
    { name: "Studio", price: "$15", cadence: "per seat", detail: "A team that reviews together.", features: ["Roles", "Shared briefs", "Comments"], featured: true },
    { name: "Practice", price: "$32", cadence: "per seat", detail: "When the library is the product.", features: ["SSO", "Audit", "Guests"], featured: false },
  ],
  stats: [
    { label: "Seats", value: "8", hint: "6 filled" },
    { label: "Pending", value: "1", hint: "Invite open" },
    { label: "Editors", value: "4", hint: "Can ship" },
  ],
  emptyTitle: "No teammates yet",
  emptyBody: "Invites stay pending until the person accepts. You keep the owner seat.",
  emptyAction: "Invite someone",
  errorTitle: "Directory didn't load",
  errorBody: "Seats are unchanged. This list may be missing someone who joined today.",
  errorAction: "Reload directory",
  dialogEyebrow: "Seat",
  dialogTitle: "Remove Ada Lorne?",
  dialogBody: "The pending invite is revoked. Her viewer access never started.",
  confirm: "Remove member",
  cancel: "Keep the invite",
  bannerTitle: "One invite is still pending",
  bannerBody: "Ada Lorne hasn't accepted the viewer seat sent on Monday.",
}

const design: Copy = {
  domainLabel: "the library",
  componentBase: "Library",
  eyebrow: "Component",
  title: "Button, quiet",
  shortTitle: "Button",
  lede: "One filled action, a visible focus ring, and a label that says what happens.",
  meta: "Reviewed today · React and Tailwind",
  badge: "Ready",
  badgeKind: "good",
  primary: "Save facet",
  secondary: "Open critique",
  fields: [
    { label: "Name", placeholder: "Your name", value: "Mira Chen" },
    { label: "Work email", placeholder: "you@studio.com", value: "mira@studio.com", type: "email" },
    { label: "Role", placeholder: "Design engineer", value: "Design engineer" },
  ],
  checkLabel: "Email me product updates",
  rows: [
    { initials: "BT", title: "Button", meta: "Action · 4 states", status: "Ready", kind: "good" },
    { initials: "DL", title: "Dialog", meta: "Confirm · Focus trap open", status: "Review", kind: "warn" },
    { initials: "EM", title: "Empty state", meta: "Library · No next step", status: "Draft", kind: "neutral" },
  ],
  plans: [
    { name: "Bench", price: "$0", cadence: "per month", detail: "A private library for one person.", features: ["20 facets", "Local export"], featured: false },
    { name: "Studio", price: "$16", cadence: "per seat", detail: "The middle plan, for a team that ships UI.", features: ["Shared library", "Critique", "History"], featured: true },
    { name: "Archive", price: "$40", cadence: "per seat", detail: "When the system itself is the work.", features: ["Tokens", "Guests", "Audit"], featured: false },
  ],
  stats: [
    { label: "Pieces", value: "36", hint: "12 ready" },
    { label: "In review", value: "5", hint: "Need a pass" },
    { label: "A11y warns", value: "3", hint: "Open" },
  ],
  emptyTitle: "No saved facets",
  emptyBody: "Components you keep will sit here, with their states and the code beside them.",
  emptyAction: "New facet",
  errorTitle: "Library didn't load",
  errorBody: "Saved facets are still in the account. This view doesn't have them yet.",
  errorAction: "Try again",
  dialogEyebrow: "Unsaved revision",
  dialogTitle: "Discard this revision?",
  dialogBody: "The brief stays. The component on the canvas goes back to the last save.",
  confirm: "Discard revision",
  cancel: "Keep working",
  bannerTitle: "Three facets still have an access warning",
  bannerBody: "Two are contrast. One is a button under 44 pixels.",
}

const reading: Copy = {
  domainLabel: "reading",
  componentBase: "Reading",
  eyebrow: "Essay",
  title: "The weight of a quiet button",
  shortTitle: "Quiet button",
  lede: "Why a filled action should be rare, and what to do with the second choice.",
  meta: "18 min · Saved from the studio notes",
  badge: "Saved",
  badgeKind: "neutral",
  primary: "Continue reading",
  secondary: "Archive",
  fields: [
    { label: "Title", placeholder: "Essay title", value: "The weight of a quiet button" },
    { label: "Author", placeholder: "Name", value: "Mira Chen" },
    { label: "Topic", placeholder: "Interface", value: "Interface" },
  ],
  checkLabel: "Keep this on the reading list",
  rows: [
    { initials: "01", title: "The weight of a quiet button", meta: "Interface · 18 min", status: "Saved", kind: "neutral" },
    { initials: "02", title: "Empty states that earn the click", meta: "Writing · 11 min", status: "New", kind: "good" },
    { initials: "03", title: "Contrast is a layout decision", meta: "Access · 9 min", status: "Read", kind: "neutral" },
  ],
  plans: [
    { name: "Shelf", price: "$0", cadence: "per month", detail: "A short list, nothing social.", features: ["30 saves", "Notes"], featured: false },
    { name: "Study", price: "$6", cadence: "per month", detail: "For someone who reads for the work.", features: ["Highlights", "Export", "Offline"], featured: true },
    { name: "Desk", price: "$14", cadence: "per month", detail: "A shared shelf for a studio.", features: ["Seats", "Tags", "Archive"], featured: false },
  ],
  stats: [
    { label: "Saved", value: "22", hint: "Unread 7" },
    { label: "This week", value: "3", hint: "Essays finished" },
    { label: "Average", value: "14m", hint: "Time on a piece" },
  ],
  emptyTitle: "Nothing saved",
  emptyBody: "Essays you keep will collect here, with the time it takes to read them.",
  emptyAction: "Add a link",
  errorTitle: "Reading list didn't load",
  errorBody: "Your saves are still there. This shelf is missing them for the moment.",
  errorAction: "Reload shelf",
  dialogEyebrow: "Saved essay",
  dialogTitle: "Remove this from the shelf?",
  dialogBody: "The essay leaves the list. The highlight notes go with it.",
  confirm: "Remove essay",
  cancel: "Keep it",
  bannerTitle: "You left this essay at the second section",
  bannerBody: "The note on secondary actions is still unmarked.",
}

const projects: Copy = {
  domainLabel: "projects",
  componentBase: "Projects",
  eyebrow: "Workspace",
  title: "Projects",
  shortTitle: "Projects",
  lede: "Search by name, filter by status, and read the same projects as a list or a grid.",
  meta: "Four projects · Two active",
  badge: "Active",
  badgeKind: "good",
  primary: "New project",
  secondary: "Clear",
  fields: [
    { label: "Name", placeholder: "Project name", value: "Atlas rebrand" },
    { label: "Owner", placeholder: "Who leads it", value: "Mira Chen" },
    { label: "Status", placeholder: "Active", value: "Active" },
  ],
  checkLabel: "Email me when a project changes status",
  rows: [
    { initials: "AR", title: "Atlas rebrand", meta: "Mira Chen · Updated today", status: "Active", kind: "good" },
    { initials: "HS", title: "Harbor site", meta: "Jonah Hale · Updated yesterday", status: "Draft", kind: "warn" },
    { initials: "FN", title: "Field notes", meta: "Ada Lorne · Updated last week", status: "Archived", kind: "neutral" },
    { initials: "SL", title: "Studio ledger", meta: "Noah Pell · Updated Monday", status: "Active", kind: "good" },
  ],
  plans: [
    { name: "Bench", price: "$0", cadence: "per month", detail: "Enough to try the workflow.", features: ["3 projects", "List view"], featured: false },
    { name: "Studio", price: "$16", cadence: "per month", detail: "The plan most teams actually pick.", features: ["Search", "Filters", "Grid"], featured: true },
    { name: "House", price: "$40", cadence: "per month", detail: "When several groups share it.", features: ["Roles", "Audit", "Guests"], featured: false },
  ],
  stats: [
    { label: "Active", value: "2", hint: "In progress" },
    { label: "Draft", value: "1", hint: "Not shared" },
    { label: "Archived", value: "1", hint: "Still on file" },
  ],
  emptyTitle: "No projects yet",
  emptyBody: "Create a project and it shows up here, in the list and in the grid.",
  emptyAction: "New project",
  errorTitle: "Projects didn't load",
  errorBody: "The workspace is still there. This board doesn't have the current list.",
  errorAction: "Try again",
  dialogEyebrow: "Project",
  dialogTitle: "Archive this project?",
  dialogBody: "It leaves the active list and stays available under Archived.",
  confirm: "Archive project",
  cancel: "Keep it active",
  bannerTitle: "Harbor site is still a draft",
  bannerBody: "Jonah hasn't shared it. The grid and the list both show that status.",
}

function generic(subject: string): Copy {
  const short = subject.split(" ").slice(0, 2).join(" ")
  return {
    domainLabel: subject.toLowerCase(),
    componentBase: subject,
    eyebrow: "Record",
    title: subject,
    shortTitle: short || subject,
    lede: `The few facts someone needs before they act on ${subject.toLowerCase()}.`,
    meta: "Updated this morning · Ready for review",
    badge: "Ready",
    badgeKind: "neutral",
    primary: "Continue",
    secondary: "Details",
    fields: [
      { label: "Name", placeholder: subject, value: subject },
      { label: "Owner", placeholder: "Who keeps this", value: "Mira Chen" },
      { label: "Note", placeholder: "What changed", value: "Ready for a pass" },
    ],
    checkLabel: "Email me when this changes",
    rows: [
      { initials: "01", title: subject, meta: "Mira Chen · Today", status: "Ready", kind: "neutral" },
      { initials: "02", title: `${short} draft`, meta: "Jonah Hale · Yesterday", status: "Draft", kind: "warn" },
      { initials: "03", title: `${short} archive`, meta: "Ada Lorne · Last week", status: "Filed", kind: "good" },
    ],
    plans: [
      { name: "Bench", price: "$0", cadence: "per month", detail: "Enough to try the workflow.", features: ["1 seat", "Export"], featured: false },
      { name: "Studio", price: "$16", cadence: "per month", detail: "The plan most teams actually pick.", features: ["Shared work", "History", "Review"], featured: true },
      { name: "House", price: "$40", cadence: "per month", detail: "When several groups share it.", features: ["Roles", "Audit", "Guests"], featured: false },
    ],
    stats: [
      { label: "Open", value: "12", hint: "Need a look" },
      { label: "Ready", value: "7", hint: "Can ship" },
      { label: "Filed", value: "28", hint: "This month" },
    ],
    emptyTitle: `No ${subject.toLowerCase()} yet`,
    emptyBody: "What you add will show up here with a status you can read, not just a color.",
    emptyAction: `Add ${short.toLowerCase() || "one"}`,
    errorTitle: `${subject} didn't load`,
    errorBody: "The record is still stored. This panel doesn't have the current copy.",
    errorAction: "Try again",
    dialogEyebrow: "Unsaved changes",
    dialogTitle: `Discard this ${short.toLowerCase() || "draft"}?`,
    dialogBody: "The last saved version stays. What you wrote just now does not.",
    confirm: "Discard",
    cancel: "Keep editing",
    bannerTitle: `${subject} needs a review`,
    bannerBody: "The last edit is still a draft. Nothing has been published.",
  }
}

const PACKS: Record<Exclude<DomainId, "generic">, Copy> = {
  billing,
  deploy,
  support,
  team,
  design,
  reading,
  projects,
}

export function copyFor(domain: DomainId, prompt: string) {
  if (domain === "generic") return generic(subjectFrom(prompt))
  return PACKS[domain]
}

export function componentName(base: string, scenario: Scenario) {
  const suffix: Record<string, string> = {
    card: "Card",
    form: "Form",
    list: "List",
    dashboard: "Dashboard",
    pricing: "Plans",
    empty: "Empty",
    dialog: "Dialog",
    stats: "Stats",
    banner: "Banner",
  }
  const pascal = base
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("")
  let name = `${pascal || "Piece"}${suffix[scenario] ?? "Card"}`
  if (scenario === "pricing") {
    if (/plans$/i.test(pascal)) name = pascal
    else if (/plan$/i.test(pascal)) name = `${pascal}s`
    else name = `${pascal || "Piece"}Plans`
  }
  return /^[A-Za-z]/.test(name) ? name : `Piece${name}`
}
