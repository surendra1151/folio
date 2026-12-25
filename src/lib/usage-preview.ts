const slot = /<span data-folio-prop="([A-Za-z]\w{0,63})">[^<]*<\/span>/g

export function sampleProps(html: string) {
  return Object.fromEntries(Array.from(html.matchAll(slot), ([, key]) =>
    [key, key === "children" ? "Sample" : "Sample " + key]))
}

export function renderExample(html: string, props: Record<string,string>) {
  return html.replace(slot, (original, key) => {
    if (!Object.hasOwn(props, key)) return original
    return props[key].replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  })
}
