# Galley

Galley is a frontend component studio. You write a brief, it plans the component, and you get a live preview of the default, empty, loading, and error states plus React and Tailwind you can copy.

The shape comes from smaller prompt-to-component projects, especially [Compoder](https://github.com/IamLiuLv/compoder): describe a component, preview it, revise it. Galley keeps that workflow on the frontend. There is no database, no account, and no model key. A design model on this machine reads the brief, chooses the anatomy, writes the copy, checks contrast, and emits the component.

The product reasoning — the use case, why this exists, and what it refuses to be — is in [IDEA.md](./IDEA.md).

## Use it

1. From the library, write a brief or start from one. Galley saves the piece in this browser and opens it.
2. Switch Desk and Phone, then walk Default, Empty, Loading, and Error.
3. Read Anatomy, Critique, and Access. Copy or download the React file.
4. Revise in a sentence: "Make it warmer", "Turn it into a list", "Drop the badge". Revisions stay on the piece.
5. Return to the library to search, filter, duplicate, or delete.

Tone and density can be left on Auto. The brief wins when it names them.

## Run it locally

```bash
npm install
npm run dev
```

The dev server listens on port 3847.

```bash
npm run lint
npm run build
```
