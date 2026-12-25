"use client"

import { useWorkspaceAccess } from "./workspace-access"

import { McpConnections } from "./mcp-connections"
import { Team } from "./team"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, type AiModelOption, type AiSettings } from "@/lib/catalog"

const DEFAULT_MODELS: Record<AiSettings["provider"], string> = {
  openai: "gpt-4.1",
  anthropic: "claude-sonnet-4-20250514",
  gemini: "gemini-2.5-flash",
}

export function Account({ integrations = false }: { integrations?: boolean }) {
  const router = useRouter()
  const { plan } = useWorkspaceAccess()
  const [email, setEmail] = useState("")
  const [aiInfo, setAiInfo] = useState<AiSettings | null>(null)
  const [provider, setProvider] = useState<AiSettings["provider"]>("openai")
  const [model, setModel] = useState(DEFAULT_MODELS.openai)
  const [models, setModels] = useState<AiModelOption[]>([])
  const [modelsSource, setModelsSource] = useState<"live" | "fallback">("fallback")
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsNote, setModelsNote] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [aiSaved, setAiSaved] = useState(false)
  const [error, setError] = useState("")

  const loadModels = useCallback(
    async (
      targetProvider: AiSettings["provider"],
      keyOverride = "",
      preferredModel = "",
    ) => {
      setModelsLoading(true)
      setModelsNote("")
      try {
        const res = await api.aiModels(targetProvider, keyOverride)
        setModels(res.models)
        setModelsSource(res.source)
        if (res.error) setModelsNote(res.error)
        const desired = preferredModel || DEFAULT_MODELS[targetProvider]
        if (res.models.some((item) => item.id === desired)) {
          setModel(desired)
        } else if (res.models.length > 0) {
          setModel(res.models[0].id)
        }
      } catch {
        setModelsSource("fallback")
      } finally {
        setModelsLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    api.me().then((user) => setEmail(user.email)).catch((cause) => {
      if (cause instanceof Error && cause.message === "Sign in.") router.replace("/login")
    })
    if (integrations) return
    api.aiSettings().then((settings) => {
      setAiInfo(settings)
      setProvider(settings.provider)
      setModel(settings.model)
      void loadModels(settings.provider, "", settings.model)
    }).catch(() => {
      void loadModels("openai", "", DEFAULT_MODELS.openai)
    })
  }, [router, loadModels, integrations])

  async function saveAi(event: React.FormEvent) {
    event.preventDefault()
    setError("")
    setAiSaved(false)
    try {
      const saved = await api.saveAiSettings({ provider, model, apiKey })
      setAiInfo(saved)
      setApiKey("")
      setAiSaved(true)
      void loadModels(saved.provider, "", saved.model)
      window.setTimeout(() => setAiSaved(false), 1800)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save AI settings.")
    }
  }

  async function clearAi() {
    setError("")
    setAiSaved(false)
    await api.deleteAiSettings()
    const next = await api.aiSettings()
    setAiInfo(next)
    setProvider(next.provider)
    setModel(next.model)
    setApiKey("")
    void loadModels(next.provider, "", next.model)
  }

  const modelOptions =
    model && !models.some((item) => item.id === model)
      ? [{ id: model, label: model }, ...models]
      : models

  return (
    <div className="min-h-full bg-[#09090c] text-white">
      <main className="mx-auto grid w-full max-w-2xl gap-6 px-5 py-12">
        <div>
          <h1 className="text-3xl font-medium tracking-tight">{integrations ? "Integrations" : "Administration"}</h1>
          <p className="mt-2 break-all text-sm text-zinc-400">{email}</p>
        </div>
        {integrations && <Link href="/sources#github" className="block rounded-xl border border-white/10 p-5 text-violet-200 hover:border-violet-400">Manage GitHub repositories in Sources →</Link>}
        {!integrations && <Team />}
        {!integrations ? (
          <section className="grid gap-3 rounded-2xl border border-white/10 bg-[#0e0e10] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">Personal AI provider</h2>
              <Badge variant="outline">
                {aiInfo?.configured ? `${aiInfo.provider} (${aiInfo.keyHint})` : "No personal key"}
              </Badge>
            </div>
            <p className="text-sm leading-relaxed text-zinc-400">
              Connect an OpenAI, Anthropic, or Gemini key to fetch live frontier models and generate custom design systems, React components, and pages. {plan?.sharedProvider ? "This workspace uses the company provider (" + plan.sharedProvider.provider + " · " + plan.sharedProvider.model + ") in place of your personal key." : "Without a key, Folio uses its built-in generator."}
            </p>
            <form className="grid gap-3" onSubmit={(event) => void saveAi(event)}>
              <div className="grid items-start gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5 text-xs text-zinc-400">
                  <label htmlFor="ai-provider-select" className="leading-4">Provider</label>
                  <select
                    id="ai-provider-select"
                    value={provider}
                    onChange={(event) => {
                      const nextProvider = event.target.value as AiSettings["provider"]
                      const fallbackId = DEFAULT_MODELS[nextProvider]
                      setProvider(nextProvider)
                      setModel(fallbackId)
                      setModels([{ id: fallbackId, label: fallbackId }])
                      setApiKey("")
                      void loadModels(nextProvider, "", fallbackId)
                    }}
                    className="h-9 rounded-lg border border-white/12 bg-black px-2.5 text-sm text-white outline-none focus:border-white/35"
                  >
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="gemini">Google Gemini</option>
                  </select>
                </div>
                <div className="grid gap-1.5 text-xs text-zinc-400">
                  <div className="flex items-center justify-between gap-2 leading-4">
                    <label htmlFor="ai-model-select">Model</label>
                    <button
                      type="button"
                      onClick={() => void loadModels(provider, apiKey, model)}
                      disabled={modelsLoading}
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`size-3 ${modelsLoading ? "animate-spin" : ""}`} />
                      {modelsLoading ? "Loading..." : "Refresh"}
                    </button>
                  </div>
                  <select
                    id="ai-model-select"
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    className="h-9 truncate rounded-lg border border-white/12 bg-black px-2.5 text-sm text-white outline-none focus:border-white/35"
                  >
                    {modelOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-zinc-500">
                    {modelsNote
                      ? modelsNote
                      : modelsSource === "live"
                        ? `Live models loaded from ${provider}`
                        : "Frontier defaults (paste API key & refresh for live list)"}
                  </span>
                </div>
              </div>
              <label className="grid gap-1 text-xs text-zinc-400">
                API key {aiInfo?.source === "account" && aiInfo.provider === provider ? `(saved: ${aiInfo.keyHint})` : ""}
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  onBlur={() => {
                    if (apiKey.trim().length > 10) {
                      void loadModels(provider, apiKey, model)
                    }
                  }}
                  placeholder={
                    aiInfo?.source === "account" && aiInfo.provider === provider
                      ? "Leave blank to keep existing key"
                      : "Paste your API key"
                  }
                  className="border-white/12 bg-black text-white"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" className="bg-white text-black hover:bg-zinc-200">Save AI key</Button>
                {aiInfo?.source === "account" ? (
                  <Button type="button" variant="outline" className="border-white/15 bg-zinc-900 text-white" onClick={() => void clearAi()}>
                    Use built-in only
                  </Button>
                ) : null}
                {aiSaved ? <span className="text-xs text-zinc-400">Saved</span> : null}
              </div>
            </form>
          </section>
        ) : (
          <McpConnections />
        )}
        {error && <p className="text-sm font-medium text-rose-400" role="alert">{error}</p>}
        <Link className="text-sm text-violet-200 hover:underline" href={integrations ? "/administration" : "/integrations"}>
          {integrations ? "Manage AI providers in Administration" : "Configure MCP in Integrations"} →
        </Link>
        {integrations && <div className="rounded-xl border border-white/10 p-5 text-sm text-zinc-400">
          <p className="mb-2 text-xs font-medium tracking-widest uppercase">Planned</p>
          GitHub, GitLab, Storybook and Figma connections
        </div>}
      </main>
    </div>
  )
}
