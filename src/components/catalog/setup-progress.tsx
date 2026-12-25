import { Check } from "lucide-react"

export function SetupProgress({ current, labels }: { current: number; labels: string[] }) {
  return <ol aria-label="Setup progress" className="flex gap-3">
    {labels.map((label, i) => <li key={label} className="flex-1" aria-current={current === i ? "step" : undefined}>
      <div className="mb-2 h-1 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full origin-left rounded-full bg-violet-300 motion-safe:transition-transform motion-safe:duration-500 ${i <= current ? "scale-x-100" : "scale-x-0"}`}/>
      </div>
      <span className={`flex items-center gap-1.5 text-xs ${i <= current ? "text-violet-200" : "text-zinc-400"}`}>
        {i < current && <Check size={13}/>}{label}
      </span>
    </li>)}
  </ol>
}
