# Folio — idea

Folio is a workbench for one interface component. You describe the job of the component in a sentence. Folio plans the anatomy, renders the component in the states a real screen actually has, critiques the decisions, and hands you React and Tailwind that matches the preview.

The unit of work is a component, not a page and not an app. The application around that unit is a library. Each piece is saved in the browser with its brief and its revisions. You can leave, come back, duplicate a piece, delete it, or download the React file. Nothing is sent to a model provider, and nothing is stored on a server.

## The use case

A frontend engineer is about to add a piece of UI that has a job: collect a payment, show who shipped a deploy, confirm a destructive action, explain that a library is empty. They already know the constraint. "One pay action." "No marketing checkbox." "The middle tier is the one we want chosen." "The empty state has to offer a next step."

What they do not have yet is the specimen. The first hour on that component is usually spent on four things that are easy to get wrong and annoying to redo inside the product codebase:

- Which element is the focus, and which action is the only filled button.
- What the empty, loading, and error states say, in words, not as a spinner and a blank.
- Whether the status can be read without its color, and whether the text clears contrast.
- A first cut of the markup that matches those decisions, so review is about the component and not about a description of it.

Folio is the place that hour happens. You leave with a component you can argue with, revise in a sentence, and paste.

### Who it is for

Someone who already writes production UI and wants a faster first pass that is still specific. A design engineer checking a brief before it enters the system. A frontend engineer who would rather react to a real component than to a paragraph about one.

It is not a tool for generating a marketing site, a multi-page app, or a design system from a prompt.

### A concrete session

Brief: "Quiet billing card for an overdue invoice. Show the amount, the due date, and a single pay action."

What comes back:

- A card named `BillingCard`. The amount is the figure. The status is the word "Overdue", not a red border. There is one button, "Pay invoice".
- Four views of that same component: the invoice, an empty book of invoices, a loading state that says "Loading", and an error that says the invoice did not load and offers "Try again".
- Anatomy: title, status, primary action, and the role of each.
- A critique that notices the secondary action is gone and says where that path still has to exist in the real flow.
- An access pass: contrast ratios for the body, the secondary text, the button label, and the badge, plus names on controls and target size.
- The React file, with a `view` prop, so the code and the canvas are the same tree.

Then a revision: "Make it warmer and turn it into a list." Revision 2 is a list of invoices. Revision 1 is still there.

That is the whole product. One brief, one component, its states, a critique, the code.

## Why it is useful

The expensive mistakes in component work are decisions, not syntax.

A generated page hides them. It gives you a hero, three cards, and a footer, and the empty state is whatever the model remembered. Folio refuses that shape. If you asked for a billing card, you get a billing card, and you are forced to look at what happens when there is no invoice, when the record is late, and when the request failed. Those three views are where most components are unfinished when they ship.

The critique is on the same screen as the pixels. "One filled action" is not a blog post. It is a note on the revision you are looking at, next to the button that is actually filled. Contrast is a measured ratio for the colors in that revision, not a reminder to check contrast later.

Revision is the other half of the use. The first composition is a proposal. "Drop the badge", "shorten the title", "turn it into a dialog" changes the proposal and keeps the earlier one. You can put two readings next to each other the way you would with two branches of a component, without opening a second file.

The copied code is the deliverable a frontend engineer can use. It is a function component, Tailwind classes, visible labels, button text that is a verb, and a `view` prop for the four states. Preview inputs are live so you can feel the form. The preview swallows submit so the studio stays put. The file you copy does not.

## Why we built it

We looked for a frontend project that already included AI and was not a famous one. The account this work is for has no repositories of its own, so the search was public GitHub: TypeScript, topics that mark the work as frontend and AI, star counts in a band that excludes the platforms everyone already knows.

The project that matched the job was [Compoder](https://github.com/IamLiuLv/compoder), around 285 stars. Its idea is the right one: describe a component, generate it, preview it, revise it, and let the stack be React and Tailwind. The product around that idea is an engine. It wants Docker, MongoDB, an account, a model key, and a separate renderer for each component library before a card appears on screen.

Folio keeps the idea and drops the engine. The frontend is the product: the brief, the canvas, the states, the critique, the code. A design model in the session classifies the brief, writes copy for the domain it recognized, composes a render tree from known pieces, and scores the result. There is no database, no account, and no model provider. The brief is not sent anywhere.

Other projects in the same search were real and were the wrong shape for this:

| Project | Stars, roughly | What it actually is | Why it was not the one |
| --- | --- | --- | --- |
| Compoder | 285 | Prompt to a component, preview, revise | Right idea. Too much infrastructure in front of the canvas. |
| design-intelligence | 248 | Design judgment for coding agents | A skill pack, not a surface you design in. |
| gaia-ui | 227 | Components for building agent UIs | A library. The use case is assembling an agent, not reviewing one component. |
| iFace | 159 | Interview questions with an AI assist | A study tool. Frontend is the subject, not the product. |
| zodiac | 136 | Chat UI for roleplay | A chat shell. |
| design-memory | 131 | Pull a design system off a URL | Extraction. You start from a site, not from a brief. |

Compoder was the one whose idea survived contact with "we will do this better, on the frontend, and host it."

## What the design model does

It is not a chat with a hosted model. It is a small design model with a fixed job:

1. Read the brief for the scenario (card, form, list, dashboard, pricing, empty state, dialog, stats, banner), the domain (billing, deploys, support, team, a component library, reading, projects), the tone, and the density.
2. Honor constraints that are easy to say and easy for a generator to ignore: a single action, no marketing checkbox, a shorter title, no status badge.
3. Write specimen copy for that domain. An overdue invoice is INV-2048 for Northwind Studio, due 12 Mar, $2,480. A deploy list has an author and a commit. The words are part of the design.
4. Compose a tree of known elements: stack, text, button, field, badge, list row, or a project board with search, a status filter, and a list or grid. The preview renders that tree. It does not evaluate generated source.
5. Emit the same tree as a React component.
6. Critique the tree that was just built, and measure contrast on the color pairs that tree uses.

A revision reapplies the instruction to the previous reading. "Make it warmer" changes tone. "Turn it into a list" changes scenario. The domain stays unless the instruction names a new one. The original brief is not re-read as if it were a new component, so an earlier "single pay action" does not silently undo "bring the secondary action back."

Tone and density controls exist for when the brief does not say. If the brief says "quiet" or "dense", the brief wins.

## What a revision is judged on

The critique is specific to the component on the canvas.

- A dialog whose only button is the destructive one is a warning. Cancel has to come back before that ships.
- Two filled buttons is a warning. One filled button is the point.
- A compact form with too many fields is a warning. Density is a choice, and it can be the wrong choice.
- An empty state with a next action passes. An empty state that only says nothing happened is a dead end, so Folio does not produce that.
- Compact buttons are 36 pixels. The critique says so, and says that 44 is the comfort target. Regular and generous densities clear it.
- Contrast is reported as a ratio against 4.5:1, for body text, secondary text, the filled button label, and the status badge.

Access notes that are about integration stay notes. A dialog specimen does not trap focus. The access panel says to move focus to the title and return it on close when the component is mounted for real.

## What this is not

- Not an application generator. Ask it for a product and it will still return one component.
- Not a sandbox that runs arbitrary model output. The preview cannot be scripted by the brief. That is a product decision: a studio that evals generated React is an XSS bug with a canvas around it.
- Not a Figma file, and not a token pipeline. The specimen uses a small set of tones and densities so the critique has something stable to measure.
- Not a hosted model. There is no API key because the model is the planner in the session. If a later version calls a provider, that provider has to be chosen on purpose. The brief should still work with the key unset.

## How to know it worked

You can tell the session was useful when three things are true:

1. You can point at the primary action and say why it is the only filled one.
2. You have read the empty and error copy out loud and you would ship those sentences.
3. The file you copied is the component you were looking at, including the states, and the critique told you the one thing you would still change before it enters the codebase.
