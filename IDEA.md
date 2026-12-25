# Folio — original catalog design

> This document describes the early account-based prototype. The [enterprise production plan](docs/production-plan.md) supersedes its scope and publishing model.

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

MCP clients connect to `http://127.0.0.1:3848/mcp` and request authorization. The user signs in, picks one workspace and approves specific permissions for one hour. Ending the browser session leaves the grant active until expiry or revocation in Integrations.

## How an agent uses it

FastAPI is the store. A coding tool uses the authorized MCP endpoint.

The tools list systems, read one system with its tokens, list and read components and pages, and save or delete them. A change made in Cursor or Claude is the same write Folio makes in the browser, for that account.

There is no installable component package. There is no skill that embeds the catalog. The context the agent uses is the MCP response for the record it just asked for.

Folio, the web app, is another client of the same store. It is where you sign in, design from a brief, choose which system to save into, and edit a component or a page by hand.

The token belongs to the Folio account. It is not issued per design system. An agent lists the systems, then reads the component or the page you name.

## Designing

You write a brief, or start from an example: a side panel, a dropdown, an input, a card, a login page, a signup form. Folio turns that sentence into a preview and a contract. A side panel keeps the buttons you named. A login page keeps the email field, the password field, and the sign in button, and those become components in the system when you save the page.

The description stored on the record is the brief, verbatim. A revision such as “add a phone number” adds that part. It does not replace the brief with a different component.

You then choose the design system. Save writes the component, or the page and the components it uses, into that system. The next time, you pick the same system or the same component.

## What this is not

It does not classify a sentence into a canned card, form, or list and throw away the words you used. The buttons, fields, and options in the brief are the structure.

It is not a place that emits a component library for the next app to import. The next app’s agent writes the interface in that app’s stack, using the contract it read.

## Stack

- The catalog API and the MCP server are Python, FastAPI, SQLite.
- The browser client is Next.js. It calls the API on the same origin. The API refuses a state-changing request whose `Sec-Fetch-Site` is anything other than `same-origin` or `none`.
- MCP is served by FastAPI on loopback. The browser does not call it. A coding tool presents its bearer credential in the authorization header.

## A session

1. Sign in. Design from an example or from your own brief.
2. Save into a design system. A page also saves the components its regions name.
3. Copy the configuration from Integrations and authorize the client in Folio.
4. In the next application, name the system or the component. The agent reads that record and can update it.
