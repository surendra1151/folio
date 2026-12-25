import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Signal } from "@/components/sources/signal"

export function Planned({ title, description, features }: {title: string; description: string; features: string[]}) {
  return (
    <main className="mx-auto max-w-[1240px] px-5 py-10 sm:px-8">
      <h1 className="mb-7 text-3xl font-medium tracking-tight">{title}</h1>
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#151329] p-7 sm:p-10">
        <Signal />
        <div className="relative md:max-w-[54%]">
          <p className="font-mono text-xs tracking-widest text-violet-200 uppercase">Planned module</p>
          <h2 className="mt-4 text-2xl tracking-tight">{description}</h2>
          <p className="mt-4 text-sm leading-6 text-zinc-300">You can prepare now by importing your current components and reviewing their usage.</p>
          <Link href="/sources" className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-violet-200">Review sources <ArrowRight size={16}/></Link>
        </div>
      </section>
      <h2 className="mt-9 mb-3 font-medium">Planned capabilities</h2>
      <ul className="divide-y divide-white/10 rounded-xl border border-white/10 bg-[#111115]">{features.map(item => <li key={item} className="px-5 py-4 text-sm text-zinc-300">{item}</li>)}</ul>
    </main>
  )
}
