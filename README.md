# Folio

Folio is a design catalog. You save a system, the components in it, and the pages those components compose. Cursor and Claude read and update that catalog through MCP. There is no component library to install, and the catalog is not copied into a skill.

The product reasoning is in [IDEA.md](./IDEA.md).

## Use it

1. Create a system and choose a component library and a styling template.
2. Save a component: name, description, parts, variants, and states.
3. Save a page: regions, each naming a component.
4. Point a coding tool at the MCP server below. The same records show up there, and a save from the tool writes back here.

## Run it locally

```bash
npm install
npm run dev
```

That starts the catalog API on port 3848 and the web app on port 3847.

MCP endpoint:

```json
{
  "mcpServers": {
    "folio": {
      "type": "http",
      "url": "http://127.0.0.1:3848/mcp"
    }
  }
}
```

The catalog is a SQLite file at `server/data/folio.db`.

```bash
npm run lint
npm run build
```
