"use client"

import { WorkspaceAccess } from "./workspace-access"
import { WorkspaceMark, workspaceLabel } from "./workspace-mark"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import {
  ArrowRightLeft, Blocks, ChartNoAxesColumn, CheckCheck, ChevronRight, FolderGit2,
  Layers, Plus, LayoutDashboard, Library, LogOut, Menu, PanelLeftClose, PanelLeftOpen,
  Search, Settings2, ShieldCheck, Sparkles, X,
} from "lucide-react"
import { api, chosenUsername, switchWorkspace, type Profile, type WorkspaceEntry } from "@/lib/catalog"

const groups = [
  { title: "Workspace", items: [
    { href: "/", label: "Overview", Icon: LayoutDashboard },
    { href: "/studio", label: "Studio", Icon: Sparkles },
    { href: "/library", label: "Library", Icon: Library },
    { href: "/sources", label: "Sources", Icon: FolderGit2 },
  ] },
  { title: "Governance", items: [
    { href: "/checks", label: "Checks", Icon: CheckCheck },
    { href: "/migrations", label: "Migrations", Icon: ArrowRightLeft },
    { href: "/insights", label: "Insights", Icon: ChartNoAxesColumn },
  ] },
  { title: "Settings", items: [
    { href: "/integrations", label: "Integrations", Icon: Blocks },
    { href: "/security", label: "Security", Icon: ShieldCheck },
    { href: "/administration", label: "Administration", Icon: Settings2 },
  ] },
]
const modules = groups.flatMap(group => group.items)

export function entryUrl(item: WorkspaceEntry) {
  return item.kind === "system" ? `/systems/${item.id}` : `/systems/${item.systemId}/records/${item.id}`
}

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const path = usePathname()
  const router = useRouter()
  const current = modules.find(m => m.href === (path.startsWith("/systems/") ? "/library" : path))
  const [collapsed, setCollapsed] = useState(false)
  const [profile, setProfile] = useState<Profile>()
  const business = Boolean(profile?.active.org)
  const showSwitcher = business || (profile?.workspaces.length ?? 0) > 1
  const contentPadding = business
    ? (collapsed ? "lg:pl-[136px]" : "lg:pl-72")
    : (collapsed ? "lg:pl-[72px]" : "lg:pl-56")
  const username = chosenUsername(profile)
  const displayName = username ? `@${username}` : profile?.fullName?.trim() || (profile ? "Set username" : "Account")
  const [error, setError] = useState("")
  const reauth = useRef<HTMLDialogElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)
  const palette = useRef<HTMLDialogElement>(null)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    try {
      const compact = localStorage.getItem("folio.sidebar") === "compact"
      queueMicrotask(() => setCollapsed(compact))
    } catch { /* Storage is optional. */ }
    const loadProfile = () => api.me().then(setProfile).catch(e => {
      if (e.message === "Sign in.") router.replace("/login")
      else setError("Could not load account.")
    })
    const confirmIdentity = () => reauth.current?.showModal()
    window.addEventListener("folio:reauthenticate", confirmIdentity)
    void loadProfile()
    window.addEventListener("focus", loadProfile)
    window.addEventListener("folio:refresh-profile", loadProfile)
    // A restored document may contain a different workspace's draft.
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload()
    }
    window.addEventListener("pageshow", restore)
    const hotkey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        e.preventDefault()
        setSearching(true)
        palette.current?.showModal()
      }
    }
    window.addEventListener("keydown", hotkey)
    return () => {
      window.removeEventListener("folio:reauthenticate", confirmIdentity)
      window.removeEventListener("focus", loadProfile)
      window.removeEventListener("folio:refresh-profile", loadProfile)
      window.removeEventListener("keydown", hotkey)
      window.removeEventListener("pageshow", restore)
    }
  }, [router])

  function toggle() {
    setCollapsed(!collapsed)
    try { localStorage.setItem("folio.sidebar", collapsed ? "expanded" : "compact") } catch { /* Session only. */ }
  }

  async function logout() {
    try {
      await api.logout()
      window.location.replace("/login")
    } catch {
      setError("Could not log out. Try again.")
    }
  }

  function sidebar(mobile: boolean) {
    const compact = collapsed && !mobile
    return (
      <div className="flex h-full flex-col overflow-y-auto bg-[#101014]">
        <div className={`flex h-16 shrink-0 items-center px-5 ${compact ? "justify-center" : "justify-between"}`}>
          <Link href="/" aria-label="Folio home" onClick={() => drawer.current?.close()} className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Layers className="size-6 text-violet-300"/>{!compact && "Folio"}
          </Link>
          {mobile ? <button aria-label="Close menu" onClick={() => drawer.current?.close()}><X size={18}/></button> :
            !compact && <button aria-label="Collapse sidebar" onClick={toggle} className="p-1 text-zinc-400 hover:text-white"><PanelLeftClose size={17}/></button>}
        </div>
        {profile && showSwitcher && !compact && <div className="mx-3 rounded-xl border border-white/10 bg-white/[.035] p-3">
          <select aria-label="Switch workspace" className="w-full truncate bg-[#18181d] text-sm text-white" value={profile.active.id}
            onChange={e => switchWorkspace(e.target.value)}>
            {profile.workspaces.map(w => <option key={w.id} value={w.id}>{workspaceLabel(w)}</option>)}
          </select>
          <Link onClick={() => drawer.current?.close()} href="/administration" className="mt-1 block text-xs text-violet-300 capitalize">{profile.active.role} · Manage</Link>
        </div>}
        {mobile && business && <a href="/onboarding" className="mx-5 mt-3 text-sm text-violet-200">+ Create or join a workspace</a>}
        <nav aria-label="Workspace navigation" className="flex-1 space-y-7 px-3 py-5">
          {groups.map(group => <div key={group.title} className="space-y-1">
            {compact ? <hr className="mx-2 mb-3 border-white/10"/> :
              <p className="mb-2 px-3 text-[10px] font-medium tracking-[.15em] text-zinc-500 uppercase">{group.title}</p>}
            {group.items.map(({ href, label, Icon }) => (
              <Link key={href} href={href} title={compact ? label : undefined} aria-label={label}
                aria-current={current?.href === href ? "page" : undefined} onClick={() => drawer.current?.close()}
                className={`flex h-10 items-center gap-3 rounded-lg px-3 text-sm whitespace-nowrap transition-colors ${compact ? "justify-center" : ""} ${current?.href === href ? "bg-violet-400/15 font-medium text-violet-200" : "text-zinc-400 hover:bg-white/5 hover:text-white"}`}>
                <Icon className="size-[17px] shrink-0" strokeWidth={1.7}/>{!compact && label}
              </Link>
            ))}
          </div>)}
        </nav>
        <div className="flex items-center gap-2 border-t border-white/10 p-4">
          {!compact && <Link href={username ? "/administration" : "/administration#profile-username"} onClick={() => drawer.current?.close()} className="flex min-w-0 flex-1 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-violet-200 text-sm font-semibold text-violet-950">{(username || profile?.fullName?.trim())?.[0]?.toUpperCase() || "F"}</span>
            <span className="truncate text-xs text-zinc-300" title={displayName}>{displayName}</span>
          </Link>}
          <button title="Log out" aria-label="Log out" onClick={logout} className="mx-auto p-2 text-zinc-400 hover:text-white"><LogOut size={16}/></button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-[#09090c] text-white">
      {business && <nav aria-label="Switch workspaces" className="fixed inset-y-0 left-0 z-40 hidden w-16 flex-col items-center gap-4 overflow-y-auto border-r border-white/10 bg-[#08080b] py-4 lg:flex">
        {profile?.workspaces.map(space => <button key={space.id} aria-label={workspaceLabel(space)} title={workspaceLabel(space)}
          aria-pressed={space.id === profile.active.id} onClick={() => { if (space.id !== profile.active.id) switchWorkspace(space.id) }}
          className="group rounded-[13px] opacity-65 ring-violet-300 ring-offset-4 ring-offset-[#08080b] transition-opacity hover:opacity-100 aria-pressed:opacity-100 aria-pressed:ring-2">
          <WorkspaceMark space={space}/>
        </button>)}
        <a href="/onboarding" aria-label="Create or join a workspace" title="Create or join a workspace"
          className="grid size-10 shrink-0 place-items-center rounded-[13px] border border-dashed border-white/25 text-zinc-400 transition-colors hover:bg-violet-300/10 hover:text-violet-200"><Plus size={19}/></a>
      </nav>}
      <aside className={`fixed inset-y-0 ${business ? "left-16" : "left-0"} z-40 hidden border-r border-white/10 motion-safe:transition-[width] motion-safe:duration-200 lg:block ${collapsed ? "w-[72px]" : "w-56"}`}>
        {sidebar(false)}
      </aside>
      <dialog ref={drawer} aria-label="Mobile navigation" className="m-0 h-dvh max-h-none w-64 text-white backdrop:bg-black/65 motion-safe:animate-in motion-safe:slide-in-from-left-8" onClick={e => { if (e.target === e.currentTarget) drawer.current?.close() }}>
        {sidebar(true)}
      </dialog>
      <div className={`motion-safe:transition-[padding] motion-safe:duration-200 ${contentPadding}`}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-white/10 bg-[#09090c]/95 px-4 backdrop-blur-xl sm:px-8">
          <button className="lg:hidden" aria-label="Open menu" onClick={() => drawer.current?.showModal()}><Menu size={20}/></button>
          {collapsed && <button className="hidden lg:block" aria-label="Expand sidebar" onClick={toggle}><PanelLeftOpen size={18}/></button>}
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm">
            <Link href="/" className="hidden max-w-48 truncate text-zinc-400 hover:text-white sm:block">{profile ? workspaceLabel(profile.active) : "Workspace"}</Link>
            <ChevronRight size={14} className="hidden text-zinc-600 sm:block"/>
            {path.startsWith("/systems/") ? <><Link href="/library">Library</Link><ChevronRight size={14}/>{path.includes("/records/") ? "Record" : "System"}</> : current?.label}
          </nav>
          <button aria-label="Search workspace" onClick={() => { setSearching(true); palette.current?.showModal() }}
            className="ml-auto flex items-center gap-2 rounded-lg border border-white/10 bg-white/4 px-3 py-2 text-xs text-zinc-400 hover:text-white">
            <Search size={15}/><span className="hidden sm:block">Search workspace</span><kbd className="ml-5 hidden text-zinc-500 sm:block">⌘ K</kbd>
          </button>
        </header>
        {error && <p role="alert" className="p-3 text-rose-300">{error}</p>}
        <WorkspaceAccess.Provider value={profile}>
          {profile?.active.role === "viewer" && <p className="border-b border-white/10 px-4 py-2 text-sm text-violet-200 sm:px-8">View only · Ask a workspace admin for editor access to make changes.</p>}
          {children}
        </WorkspaceAccess.Provider>
      </div>
      <dialog ref={reauth} aria-labelledby="reauth-title" className="m-auto max-w-sm space-y-4 rounded-2xl border border-white/15 bg-zinc-900 p-6 text-sm text-white backdrop:bg-black/75">
        <h2 id="reauth-title" className="text-lg font-semibold">Confirm your identity</h2>
        <p className="leading-6 text-zinc-300">This change requires a sign-in within the last 15 minutes. Save any work first, then sign in again and retry the change.</p>
        <div className="flex justify-end gap-4">
          <button onClick={() => reauth.current?.close()}>Cancel</button>
          <button className="rounded-lg bg-violet-200 px-4 py-2 font-medium text-black" onClick={() => void logout()}>Sign out to continue</button>
        </div>
      </dialog>
      <dialog ref={palette} aria-label="Search workspace" onClose={() => setSearching(false)}
        className="mx-auto mt-[12vh] w-[min(92vw,540px)] rounded-2xl border border-white/15 bg-[#141419] p-4 text-white backdrop:bg-black/70 backdrop:backdrop-blur-sm">
        {searching && <SearchPanel close={() => palette.current?.close()}/>}
      </dialog>
    </div>
  )
}

function SearchPanel({ close }: { close: () => void }) {
  const [value, setValue] = useState("")
  const [result, setResult] = useState<{ query: string; rows: WorkspaceEntry[]; failed?: boolean }>()
  const query = value.trim()
  const pages = modules.filter(m => m.label.toLowerCase().includes(query.toLowerCase()))
  useEffect(() => {
    if (!query) return
    const abort = new AbortController()
    const timer = window.setTimeout(() => {
      api.search(query, abort.signal).then(rows => setResult({ query, rows })).catch(() => {
        if (!abort.signal.aborted) setResult({ query, rows: [], failed: true })
      })
    }, 180)
    return () => { window.clearTimeout(timer); abort.abort() }
  }, [query])
  const link = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-white/5 focus:bg-white/10"
  return (
    <>
      <div className="mb-3 flex items-center gap-3 border-b border-white/10 pb-4">
        <Search size={18}/><input autoFocus aria-label="Search modules and library" placeholder="Search modules and library" className="min-w-0 flex-1 outline-none" maxLength={100} value={value} onChange={e => setValue(e.target.value)}/>
        <button onClick={close} aria-label="Close search"><X size={18}/></button>
      </div>
      {pages.map(({href, label, Icon}) => <Link href={href} key={href} onClick={close} className={link}><Icon size={16}/>{label}</Link>)}
      {query && (result?.query !== query ? <p className="p-3 text-sm">Searching…</p> : result.failed ? <p role="alert">Library search unavailable.</p> :
        result.rows.length ? result.rows.map(item => <Link key={entryUrl(item)} href={entryUrl(item)} onClick={close} className={link}>
          <span className="truncate">{item.name}</span><span className="ml-auto truncate text-xs text-zinc-400">{item.systemName} · {item.kind}</span>
        </Link>) : !pages.length && <p className="p-3 text-sm text-zinc-400">No matches found.</p>)}
    </>
  )
}
