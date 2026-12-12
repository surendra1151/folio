# Folio

Folio is a design catalog. You save a system, the components in it, and the pages those components compose. Cursor and Claude read and update that catalog through MCP. There is no component library to install, and the catalog is not copied into a skill.

The product reasoning is in [IDEA.md](./IDEA.md).

## Use it

1. Create an account and sign in.
2. Create a system and choose a component library and a styling template.
3. Save a component: name, description, parts, variants, and states.
4. Save a page: regions, each naming a component.
5. On the account page, create a token URL and put it in the coding tool. The same records show up there, and a save from the tool writes back here.

## Run it locally

```bash
npm install
npm run dev
```

That starts the catalog API on port 3848 and the web app on port 3847.

The account page gives you a token URL. A config looks like this, with the secret filled in:

```json
{
  "mcpServers": {
    "folio": {
      "type": "http",
      "url": "http://127.0.0.1:3848/mcp/t/<token>"
    }
  }
}
```

The catalog is a SQLite file at `server/data/folio.db`.

```bash
npm run lint
npm run build
```
