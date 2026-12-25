import { UserRound } from "lucide-react"
import type { Space } from "@/lib/catalog"

export function workspaceLabel(space: Space) {
  return space.organization ? space.organization + " / " + space.name : "Personal"
}

export function WorkspaceMark({ space }: { space: Space }) {
  const colors = ["bg-violet-200", "bg-sky-200", "bg-amber-200", "bg-rose-200", "bg-emerald-200"]
  const tone = Array.from(space.id).reduce((sum, c) => sum + c.charCodeAt(0), 0)
  const [r, g, b] = [1, 3, 5].map(start => {
    const channel = parseInt((space.accent ?? "#ffffff").slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const ink = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff"
  return <span aria-hidden style={{color: ink, backgroundColor: space.accent ?? undefined, backgroundImage: space.logo ? "url("+space.logo+")" : undefined, backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat"}} className={`grid size-10 shrink-0 place-items-center rounded-[13px] text-sm font-bold text-zinc-950 transition-transform group-hover:scale-105 ${space.org ? colors[tone % colors.length] : "bg-zinc-200"}`}>
    {space.logo ? null : space.organization ? (Array.from(space.organization)[0] + Array.from(space.name)[0]).toUpperCase() : <UserRound size={19}/>}
  </span>
}
