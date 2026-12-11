"use client"

import type { ReactNode } from "react"
import type { AllowedTag, Node } from "@/lib/compose"
import { ProjectBoard } from "@/components/studio/board"

const TAGS = new Set<AllowedTag>([
  "div",
  "article",
  "section",
  "ul",
  "li",
  "form",
  "header",
  "footer",
  "p",
  "h2",
  "h3",
  "span",
  "label",
  "aside",
])

function Shell({
  tag,
  className,
  ariaBusy,
  ariaLabel,
  children,
}: {
  tag: AllowedTag
  className?: string
  ariaBusy?: boolean
  ariaLabel?: string
  children: ReactNode
}) {
  const props = {
    className,
    "aria-busy": ariaBusy || undefined,
    "aria-label": ariaLabel,
  }
  switch (tag) {
    case "form":
      return (
        <form
          {...props}
          onSubmit={(event) => {
            event.preventDefault()
          }}
        >
          {children}
        </form>
      )
    case "article":
      return <article {...props}>{children}</article>
    case "section":
      return <section {...props}>{children}</section>
    case "ul":
      return <ul {...props}>{children}</ul>
    case "li":
      return <li {...props}>{children}</li>
    case "header":
      return <header {...props}>{children}</header>
    case "footer":
      return <footer {...props}>{children}</footer>
    case "p":
      return <p {...props}>{children}</p>
    case "h2":
      return <h2 {...props}>{children}</h2>
    case "h3":
      return <h3 {...props}>{children}</h3>
    case "span":
      return <span {...props}>{children}</span>
    case "label":
      return <label {...props}>{children}</label>
    case "aside":
      return <aside {...props}>{children}</aside>
    default:
      return <div {...props}>{children}</div>
  }
}

export function PreviewNode({ node }: { node: Node }) {
  switch (node.kind) {
    case "board":
      return (
        <ProjectBoard
          key={`${node.initialLayout}-${node.imagePlaceholder}-${node.projects.length}`}
          node={node}
        />
      )
    case "text":
      return node.text
    case "skeleton":
      return <div className={node.className} />
    case "avatar":
      return (
        <span aria-hidden="true" className={node.className}>
          {node.initials}
        </span>
      )
    case "badge":
      return <span className={node.className}>{node.text}</span>
    case "button":
      return (
        <button type="button" className={node.className}>
          {node.text}
        </button>
      )
    case "check":
      return (
        <label className={node.className}>
          <input
            type="checkbox"
            defaultChecked={node.checked}
            className="size-4 accent-stone-950"
          />
          {node.label}
        </label>
      )
    case "input":
      return (
        <label className="block">
          <span className={node.labelClassName}>{node.label}</span>
          <input
            type={node.type ?? "text"}
            className={node.className}
            placeholder={node.placeholder}
            defaultValue={node.value}
          />
        </label>
      )
    case "el":
      if (!TAGS.has(node.tag)) return null
      return (
        <Shell
          tag={node.tag}
          className={node.className}
          ariaBusy={node.ariaBusy}
          ariaLabel={node.ariaLabel}
        >
          {node.children.map((child, index) => (
            <PreviewNode key={index} node={child} />
          ))}
        </Shell>
      )
    default:
      return null
  }
}
