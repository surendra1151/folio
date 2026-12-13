# Folio

Folio is a design catalog. You describe a component or a page, see it, and save it into a design system. Cursor and Claude read and update that catalog through one MCP token for your account. There is no component library to install, and the catalog is not copied into a skill.

The product reasoning is in [IDEA.md](./IDEA.md).

## Use it

1. Create an account and sign in.
2. Open Design. Start from an example, or write a brief: a dropdown, an input, a card, a login page.
3. Save it into a design system. Pick that system the next time you want the same component or page.
4. On the account page, create one token URL for the whole account. In Cursor or Claude, name the system or the component you want. A save from the tool writes back here.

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
