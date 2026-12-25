export const permissions = {
  "catalog:read": ["Read catalog", "View design systems, components, pages and their source code."],
  "draft:write": ["Save drafts", "Create or update design systems, components and pages."],
  generate: ["Generate with AI", "Use the workspace’s generation allowance and configured AI provider."],
}

export function Permissions({ requested, viewer }: { requested: string[]; viewer: boolean }) {
  return <fieldset className="grid gap-3">
    <legend className="mb-3 font-medium">Permissions</legend>
    {Object.entries(permissions).filter(([scope]) => requested.includes(scope)).map(([scope, [label, detail]]) => {
      const read = scope === "catalog:read"
      const disabled = viewer && !read
      return <label key={scope} className="flex items-start gap-3 has-disabled:opacity-50">
        <input type="checkbox" className="mt-1 size-4 accent-violet-400" disabled={disabled} name="scope" value={scope} defaultChecked={read}/>
        <span>{label}<span className="mt-0.5 block text-xs leading-5 text-zinc-400">{disabled ? "Unavailable for viewers." : detail}</span></span>
      </label>
    })}
  </fieldset>
}
