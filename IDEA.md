# Folio — design

Folio is the catalog for a design system you want an agent to keep using. You save a system, the components in it, and the pages those components compose. Cursor, Claude, and any other coding tool that speaks MCP read that catalog and write back to it. Folio does not publish a component library, and it does not copy the catalog into a skill file.

## The problem

The hard part of building the next application is not drawing one screen. It is drawing it in the same system as the last one. A dropdown, a side panel, a settings page: the agent invents a new one unless the system is somewhere it can look up and update.

## What is stored

One system has a name, a component library, a styling template, and tokens (canvas, ink, accent, line, radius, space, type).

A component is a contract in that system: the name, the description you wrote, the parts, the variants, and the states. A dropdown is a trigger, a menu, and items, with one item selected. The description is the requirement. The parts are the structure an agent must follow.

A page is a contract too: a description and regions. Each region names a component already in the system. A workspace page can be a side region using the side panel, and a main region using whatever component belongs there.

The description is kept verbatim. The contract is the structure. Together they are what “the same interface” means. A React file is not the record.

## Accounts

You sign in on the Folio page. The session is an httpOnly cookie. Every system belongs to that account, and every read or write is limited to it.

MCP does not have its own login form. On the account page you create a token URL, shown once:

`http://127.0.0.1:3848/mcp/t/<token>`

Cursor or Claude uses that URL. FastAPI resolves the token to the same account. A call with no token, or a revoked token, is refused. Creating a new URL revokes the previous one. Logging out of the browser ends the site session and leaves the token until you revoke it.

## How an agent uses it

FastAPI is the store. The token URL is the only door into that store for a coding tool.

The tools list systems, read one system with its tokens, list and read components and pages, and save or delete them. A change made in Cursor or Claude is the same write Folio makes in the browser, for that account.

There is no installable component package. There is no skill that embeds the catalog. The context the agent uses is the MCP response for the record it just asked for.

Folio, the web app, is another client of the same store. It is where you sign in, create a system, choose the library and the styling template, and edit a component or a page by hand.

## What this is not

It is not a generator that classifies a sentence into a card, a form, or a list and fills a canned layout. That model could not draw a side panel, because the sentence never became the structure.

It is not a place that emits a component library for the next app to import. The next app’s agent writes the interface in that app’s stack, using the contract it read.

## Stack

- The catalog API and the MCP server are Python, FastAPI, SQLite.
- The browser client is Next.js. It calls the API on the same origin. The API refuses a state-changing request whose `Sec-Fetch-Site` is anything other than `same-origin` or `none`.
- MCP is served by FastAPI on loopback. The browser does not call it. A coding tool calls the token URL created after login.

## A session

1. Create a system. Choose shadcn and Tailwind, or another library and another styling template.
2. Save a component. Name it, describe it, list its parts, variants, and states.
3. Save a page. Name the regions and which component each region uses.
4. On the account page, create a token URL and put it in Cursor or Claude.
5. In the next application, the agent calls the MCP tools as you, reuses the component or the page, and can update the contract when the system changes.
