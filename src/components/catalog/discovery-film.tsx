"use client"

import { Pause, Play } from "lucide-react"
import { useEffect, useRef, useState } from "react"

export function DiscoveryFilm({ compact = false }: { compact?: boolean }) {
  const film = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const video = film.current!
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const visible = window.matchMedia(compact ? "(min-width: 640px)" : "(min-width: 1024px)")
    function update() {
      if (motion.matches || !visible.matches) video.pause()
      else void video.play().catch(() => {})
    }
    update()
    motion.addEventListener("change", update)
    visible.addEventListener("change", update)
    return () => {
      motion.removeEventListener("change", update)
      visible.removeEventListener("change", update)
      video.pause()
    }
  }, [compact])

  return (
    <aside aria-label={compact ? "Folio animation" : "Sample discovery report"} className={compact ? "absolute inset-y-0 right-0 hidden w-[42%] overflow-hidden sm:block" : "relative hidden overflow-hidden rounded-3xl border border-white/10 bg-[#090914] lg:flex lg:flex-col lg:justify-between"}>
      <div className={compact ? "absolute inset-0 mix-blend-screen [mask-image:radial-gradient(ellipse_49%_68%_at_center,black_55%,transparent_100%)]" : ""}>
        <video
          ref={film}
          className={compact ? "absolute top-1/2 h-[118%] w-full -translate-y-1/2 object-contain" : "absolute inset-x-0 top-[46%] h-[78%] w-full -translate-y-1/2 object-contain"}
          aria-hidden="true"
          muted loop playsInline preload="none"
          hidden={failed} poster="/folio.webp"
          onPlaying={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => setFailed(true)}
        >
          <source src="/folio.webm" type="video/webm" />
          <source src="/folio.mp4" type="video/mp4" onError={() => setFailed(true)} />
        </video>
        {failed && <div className="absolute inset-0 bg-[url('/folio.webp')] bg-contain bg-center bg-no-repeat" />}
      </div>
      <div className={compact ? "absolute right-3 bottom-3" : "relative flex items-center justify-between p-8"}>
        {!compact && <span className="font-mono text-xs tracking-widest text-violet-200 uppercase">Folio / Sample scan</span>}
        {!failed && (
          <button type="button" aria-label={playing ? "Pause animation" : "Play animation"}
            onClick={() => {
              const video = film.current!
              if (video.paused) void video.play().catch(() => setFailed(true))
              else video.pause()
            }}
            className="grid size-10 place-items-center rounded-full border border-white/20 bg-white/5 transition-colors hover:bg-white/15">
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
        )}
      </div>
      {!compact && <div className="relative bg-linear-to-t from-[#090914] via-[#090914]/95 to-transparent px-9 pt-20 pb-9 xl:px-12 xl:pb-12">
        <h2 className="text-[clamp(1.75rem,3vw,3.5rem)] leading-tight font-medium tracking-[-.045em]">
          Four components. <em className="font-heading font-normal text-violet-200">55 uses.</em>
        </h2>
        <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 font-mono text-xs text-zinc-300">
          {[["Button", 28], ["Input", 16], ["Textarea", 9], ["Badge", 2]].map(([name, count]) => (
            <div key={name} className="flex gap-2"><dt>{name}</dt><dd className="text-violet-300">{count}</dd></div>
          ))}
        </dl>
      </div>}
    </aside>
  )
}
