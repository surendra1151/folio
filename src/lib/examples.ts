export const systemExamples = [
  {
    id: "obsidian",
    label: "Dark developer",
    prompt: "Dark obsidian developer UI with indigo accents, crisp 1px borders, and shadcn + Tailwind.",
  },
  {
    id: "fintech",
    label: "Fintech blue",
    prompt: "Clean enterprise fintech system with slate text, cobalt blue actions, and tight 8px radius.",
  },
  {
    id: "editorial",
    label: "Warm editorial",
    prompt: "Warm studio editorial system with cream canvas, burnt orange accent, and Fraunces headings.",
  },
  {
    id: "harbor",
    label: "Calm teal",
    prompt: "Calm healthcare portal system in soft teal with generous 14px rounded corners.",
  },
] as const

export const examples = [
  {
    id: "side-panel",
    label: "Side panel",
    kind: "component" as const,
    prompt: "Create a side panel with buttons of Overview, Projects, Deployments, Analytics, Settings",
  },
  {
    id: "dropdown",
    label: "Dropdown",
    kind: "component" as const,
    prompt: "Custom dropdown for invoice status. Options of Draft, Open, Paid, and Void. One item selected.",
  },
  {
    id: "navbar",
    label: "Navigation bar",
    kind: "component" as const,
    prompt: "Navigation bar with Home, Pricing, Docs, and Sign in.",
  },
  {
    id: "card",
    label: "Billing card",
    kind: "component" as const,
    prompt: "Quiet billing card for an overdue invoice. Show the amount, the due date, and a single pay action.",
  },
  {
    id: "login",
    label: "Login page",
    kind: "page" as const,
    prompt: "Login page with an email field, a password field, and a sign in button.",
  },
  {
    id: "dashboard",
    label: "Dashboard page",
    kind: "page" as const,
    prompt: "Project dashboard with search, status filter, and list/grid view.",
  },
] as const
