'use client'

import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import {
  Search, Shield, User, Globe, Server, Calendar, Download, Copy, ExternalLink, Loader2,
  AlertTriangle, MapPin, Network, UserSearch, AlertCircle, CheckCheck,
  Hash, Users, Clock, FolderDown, Link2, Image, EyeOff, Activity, Fingerprint, Sparkles,
  BellPlus, BellOff, MessageSquare, FileText, Paperclip, Filter, Video, Send, History, X,
  Radar, Trash2, ArrowRight, Wand2, Layers, Archive, BellRing, RefreshCw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useTokens } from "@/hooks/use-tokens"
import { api } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import { EmptyState, PageHero, SectionCard, StatTile } from "@/components/ui/premium"

type SearchType = "deep" | "avatars" | "messages" | "user" | "social" | "invite" | "ip" | "batch" | "history" | "assets" | "watchlist"

const ASSET_BASE = "http://127.0.0.1:3777/api/tools/osint/assets"

function assetUrl(userId: string, file: string) {
  return `${ASSET_BASE}/${userId}/${encodeURIComponent(file)}`
}

function isSnowflake(value: string) {
  return /^\d{15,21}$/.test(value.trim())
}

function IdText({ value }: { value?: string | null }) {
  const [copied, setCopied] = useState(false)
  if (!value) return <span className="text-muted-foreground">—</span>
  const copy = () => {
    navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
      <span className="truncate text-foreground/80">{value}</span>
      <button onClick={copy} className="text-muted-foreground transition-colors hover:text-primary">
        {copied ? <CheckCheck size={11} className="text-emerald-400" /> : <Copy size={11} />}
      </button>
    </span>
  )
}

type RecentSearch = { type: SearchType; query: string; label: string; at: number }
const RECENT_KEY = "hell:osint:recent"

function loadRecent(): RecentSearch[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.slice(0, 8) : []
  } catch {
    return []
  }
}

function saveRecent(list: RecentSearch[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)))
  } catch {}
}

function normalizeQuery(tipo: SearchType, raw: string) {
  const value = raw.trim()
  if (tipo === "invite") {
    const invite = value.match(/discord(?:\.gg|(?:app)?\.com\/invite)\/([\w-]+)/i)
    return invite?.[1] || value.replace(/^https?:\/\/\S+/i, "")
  }
  const user = value.match(/users\/(\d{15,21})/i)
  return user?.[1] || value
}

function timeAgoShort(ts: number) {
  const diff = Math.max(0, Date.now() - ts)
  const min = Math.floor(diff / 60000)
  if (min < 1) return "agora"
  if (min < 60) return `${min}min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

export default function PaginaOSINT() {
  const { activeToken } = useTokens()
  const [searchType, setSearchType] = useState<SearchType>("deep")
  const [searchParams] = useSearchParams()
  const initialUserId = searchParams.get("userId") || ""
  const [query, setQuery] = useState(initialUserId)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<any>(null)
  const [avatarResult, setAvatarResult] = useState<any>(null)
  const [messageResult, setMessageResult] = useState<any>(null)
  const [tracking, setTracking] = useState(false)
  const [msgGuild, setMsgGuild] = useState("")
  const [msgHas, setMsgHas] = useState("any")
  const [msgContent, setMsgContent] = useState("")
  const [msgLimit, setMsgLimit] = useState(120)
  const requestIdRef = useRef(0)
  const autoRanRef = useRef(false)
  const skipNextResetRef = useRef(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [recent, setRecent] = useState<RecentSearch[]>(() => loadRecent())
  const [copiedSummary, setCopiedSummary] = useState(false)

  const [historyResult, setHistoryResult] = useState<any[] | null>(null)
  const [assetsResult, setAssetsResult] = useState<any[] | null>(null)
  const [watchlist, setWatchlist] = useState<string[]>([])
  const [watchProfiles, setWatchProfiles] = useState<Record<string, any>>({})
  const [watchlistLoaded, setWatchlistLoaded] = useState(false)
  const [watchLoading, setWatchLoading] = useState(false)
  const [batchInput, setBatchInput] = useState("")
  const [batchResult, setBatchResult] = useState<Array<{ id: string; data?: any; error?: string }>>([])
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0 })
  const [selfIpLoading, setSelfIpLoading] = useState(false)

  const [scraperGuild, setScraperGuild] = useState("")
  const [scraperExts, setScraperExts] = useState(".txt, .env, .json, .pdf")
  const [scanning, setScanning] = useState(false)
  const [scanResult, setScanResult] = useState<any>(null)
  const [scanError, setScanError] = useState("")

  useEffect(() => {
    if (skipNextResetRef.current) {
      skipNextResetRef.current = false
      setError("")
      return
    }
    setResult(null)
    setAvatarResult(null)
    setMessageResult(null)
    setHistoryResult(null)
    setAssetsResult(null)
    setBatchResult([])
    setBatchProgress({ done: 0, total: 0 })
    setError("")
  }, [searchType])

  const handleScan = async () => {
    if (!activeToken) {
      setScanError("Conecte uma conta para usar o auto-scraper")
      return
    }
    if (!isSnowflake(scraperGuild)) {
      setScanError("Informe um ID de servidor válido")
      return
    }
    setScanning(true)
    setScanError("")
    setScanResult(null)
    try {
      const res = await api.osintScraperScan({
        guildId: scraperGuild.trim(),
        extensions: scraperExts.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean),
        limit: 100,
        maxChannels: 5,
      })
      setScanResult((res as any).data || res)
    } catch (err: any) {
      setScanError(err?.message || "Falha no scanner")
    } finally {
      setScanning(false)
    }
  }

  const pushRecent = (tipo: SearchType, value: string, data: any) => {
    const label =
      data?.user?.globalName ||
      data?.user?.username ||
      data?.globalName ||
      data?.username ||
      data?.guild?.name ||
      (tipo === "ip" ? value : value)
    setRecent((prev) => {
      const next = [
        { type: tipo, query: value, label: String(label || value), at: Date.now() },
        ...prev.filter((r) => !(r.type === tipo && r.query === value)),
      ].slice(0, 8)
      saveRecent(next)
      return next
    })
  }

  const runSearch = async (tipo: SearchType, rawQuery: string) => {
    const normalizedQuery = normalizeQuery(tipo, rawQuery)
    if (loading || !normalizedQuery) return
    if (tipo !== "ip" && !activeToken) {
      setError("Adicione/conecte uma conta para realizar consultas no Discord")
      return
    }
    if (["deep", "avatars", "messages", "user", "social", "history", "assets"].includes(tipo) && !isSnowflake(normalizedQuery)) {
      setError("ID inválido. Use o ID numérico do usuário (15 a 21 dígitos) ou cole o link do perfil.")
      return
    }

    const requestId = ++requestIdRef.current
    setLoading(true)
    setError("")
    setResult(null)
    setAvatarResult(null)
    setMessageResult(null)

    try {
      let res: any
      if (tipo === "deep") {
        res = await api.osintDeepLookup(normalizedQuery, activeToken?.id)
      } else if (tipo === "avatars") {
        res = await api.osintAvatars(normalizedQuery, activeToken?.id)
      } else if (tipo === "messages") {
        res = await api.osintMessages(normalizedQuery, {
          guildId: msgGuild.trim() || undefined,
          has: msgHas,
          content: msgContent.trim() || undefined,
          limit: msgLimit,
          tokenId: activeToken?.id,
        })
      } else if (tipo === "user") {
        res = await api.lookupUser(activeToken!.id, normalizedQuery)
      } else if (tipo === "invite") {
        res = await api.lookupInvite(activeToken!.id, normalizedQuery)
      } else if (tipo === "ip") {
        res = await api.lookupIP(normalizedQuery)
      } else if (tipo === "social") {
        res = await api.getSocialOsint(activeToken!.id, normalizedQuery)
      } else if (tipo === "history") {
        res = await api.osintHistory(normalizedQuery)
      } else if (tipo === "assets") {
        res = await api.osintAssets(normalizedQuery)
      }
      if (requestId !== requestIdRef.current) return
      const data = (res as any)?.data ?? res
      if (tipo === "history") {
        setHistoryResult(Array.isArray(data) ? data : [])
        setTracking(false)
      } else if (tipo === "assets") {
        setAssetsResult(Array.isArray(data) ? data : [])
        setTracking(false)
      } else if (tipo === "avatars") {
        setAvatarResult(data)
        setTracking(!!data?.tracking)
      } else if (tipo === "messages") {
        setMessageResult(data)
        setTracking(!!data?.tracking)
      } else {
        setResult(data)
        setTracking(!!data?.tracking)
      }
      pushRecent(tipo, normalizedQuery, data)
    } catch (err: any) {
      if (requestId !== requestIdRef.current) return
      setError(err?.message || "Erro na busca")
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }

  const handleSearch = () => runSearch(searchType, query)

  const openDossier = (id: string) => {
    if (!id) return
    setSearchType("deep")
    setQuery(id)
    void runSearch("deep", id)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const runBatch = async () => {
    if (!activeToken) {
      setError("Conecte uma conta para consultar em lote")
      return
    }
    const ids = Array.from(
      new Set(
        batchInput
          .split(/[\s,;]+/)
          .map((v) => normalizeQuery("deep", v))
          .filter((v) => isSnowflake(v)),
      ),
    ).slice(0, 15)
    if (ids.length === 0) {
      setError("Cole pelo menos um ID válido (15 a 21 dígitos) ou link de perfil.")
      return
    }
    setError("")
    setBatchResult([])
    setBatchProgress({ done: 0, total: ids.length })
    const out: Array<{ id: string; data?: any; error?: string }> = []
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      try {
        const res = await api.osintDeepLookup(id, activeToken.id)
        out.push({ id, data: (res as any)?.data ?? res })
      } catch (err: any) {
        out.push({ id, error: err?.message || "Falha na consulta" })
      }
      setBatchProgress({ done: i + 1, total: ids.length })
      setBatchResult([...out])
    }
  }

  const loadWatchlist = async () => {
    setWatchLoading(true)
    setError("")
    try {
      const res = await api.osintWatchlist()
      const data = (res as any)?.data ?? res
      const ids = Array.isArray(data) ? data.filter((id: any) => typeof id === "string") : []
      setWatchlist(ids)
      setWatchlistLoaded(true)

      if (activeToken && ids.length > 0) {
        const entries = await Promise.all(
          ids.slice(0, 20).map(async (id: string) => {
            try {
              const profile = await api.lookupUser(activeToken.id, id)
              return [id, (profile as any)?.data ?? profile] as const
            } catch {
              return [id, null] as const
            }
          }),
        )
        setWatchProfiles(Object.fromEntries(entries))
      }
    } catch (err: any) {
      setError(err?.message || "Falha ao carregar alvos rastreados")
    } finally {
      setWatchLoading(false)
    }
  }

  const removeWatchTarget = async (id: string) => {
    try {
      await api.osintUntrack(id)
      setWatchlist((prev) => prev.filter((item) => item !== id))
    } catch {}
  }

  const runSelfIP = async () => {
    setSelfIpLoading(true)
    setError("")
    try {
      const res = await api.osintLookupSelfIP()
      const data = (res as any)?.data ?? res
      skipNextResetRef.current = true
      setSearchType("ip")
      setQuery(data?.ip || "")
      setResult(data)
      setTracking(false)
      pushRecent("ip", data?.ip || "meu-ip", { ...data, user: { username: "Meu IP" } })
    } catch (err: any) {
      setError(err?.message || "Falha ao consultar meu IP")
    } finally {
      setSelfIpLoading(false)
    }
  }

  const runRecent = (item: RecentSearch) => {
    setSearchType(item.type)
    setQuery(item.query)
    void runSearch(item.type, item.query)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null
      const digitando =
        alvo?.tagName === "INPUT" || alvo?.tagName === "TEXTAREA" || alvo?.tagName === "SELECT" || !!alvo?.isContentEditable
      if (e.key === "/" && !digitando) {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  useEffect(() => {
    if (autoRanRef.current) return
    if (!initialUserId || !isSnowflake(initialUserId)) return
    const timer = setTimeout(() => {
      autoRanRef.current = true
      void runSearch("deep", initialUserId)
    }, 350)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUserId])

  const toggleTracking = async () => {
    const id = result?.user?.userId || avatarResult?.user?.userId
    if (!id) return
    try {
      if (tracking) await api.osintUntrack(id)
      else await api.osintTrack(id)
      setTracking(!tracking)
    } catch {}
  }

  const exportDossier = () => {
    const payload =
      result || avatarResult || messageResult ||
      (searchType === "history" ? historyResult :
       searchType === "assets" ? assetsResult :
       searchType === "batch" ? batchResult :
       searchType === "watchlist" ? watchlist : null)
    if (!payload) return
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const id = payload?.user?.userId || payload?.user?.id || payload?.id || (isSnowflake(query) ? query : 'user')
    a.href = url
    a.download = `dossie-${searchType}-${id}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const copySummary = async () => {
    const payload =
      result || avatarResult || messageResult ||
      (searchType === "history" ? historyResult :
       searchType === "assets" ? assetsResult :
       searchType === "batch" ? batchResult :
       searchType === "watchlist" ? watchlist : null)
    if (!payload) return
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      setCopiedSummary(true)
      setTimeout(() => setCopiedSummary(false), 1600)
    } catch {}
  }

  const clearRecent = () => {
    setRecent([])
    saveRecent([])
  }

  const TABS: Array<{ id: SearchType; label: string; icon: React.ReactNode; description: string }> = [
    { id: 'deep', label: 'Deep OSINT', icon: <Network size={13} />, description: 'Dossiê completo, servidores, mensagens e histórico' },
    { id: 'avatars', label: 'Avatares', icon: <Image size={13} />, description: 'Timeline de avatares e nomes' },
    { id: 'messages', label: 'Mensagens', icon: <MessageSquare size={13} />, description: 'Puxa mensagens do alvo em servidores em comum' },
    { id: 'user', label: 'Usuário', icon: <UserSearch size={13} />, description: 'Dados públicos do usuário' },
    { id: 'social', label: 'Social', icon: <Globe size={13} />, description: 'Contas vinculadas' },
    { id: 'invite', label: 'Convite', icon: <Server size={13} />, description: 'Informações de convite' },
    { id: 'ip', label: 'IP / Domínio', icon: <MapPin size={13} />, description: 'Geolocalização, ASN e DNS de IP ou domínio' },
    { id: 'batch', label: 'Lote', icon: <Layers size={13} />, description: 'Consulte vários usuários de uma vez' },
    { id: 'history', label: 'Histórico', icon: <History size={13} />, description: 'Alterações de nome e avatar salvas' },
    { id: 'assets', label: 'Arquivos', icon: <Archive size={13} />, description: 'Avatares e banners salvos em disco' },
    { id: 'watchlist', label: 'Alvos', icon: <BellRing size={13} />, description: 'Usuários rastreados pelo app' },
  ]

  const placeholder =
    searchType === "user" ? "ID do usuário (ex: 123456789012345678)" :
    searchType === "invite" ? "Código do convite (ex: abc123)" :
    searchType === "ip" ? "IP ou domínio (ex: 8.8.8.8 ou discord.com)" :
    searchType === "social" ? "ID do usuário para buscar contas vinculadas" :
    searchType === "avatars" ? "ID do usuário para ver todos os avatares" :
    searchType === "messages" ? "ID do usuário para buscar mensagens" :
    searchType === "history" ? "ID do usuário para ver o histórico salvo" :
    searchType === "assets" ? "ID do usuário para ver os arquivos em disco" :
    "ID do usuário para o dossiê profundo"

  const myId = (activeToken as any)?.user?.id as string | undefined
  const hasResult = !!(
    result || avatarResult || messageResult ||
    historyResult !== null || assetsResult !== null ||
    batchResult.length > 0 ||
    (searchType === "watchlist" && watchlistLoaded)
  )
  const resultUserId =
    result?.user?.userId || result?.user?.id || result?.id ||
    avatarResult?.user?.userId || messageResult?.user?.userId ||
    (isSnowflake(query) ? query : "")

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-1">
      <PageHero
        icon={<Shield size={22} />}
        eyebrow="Reconhecimento profundo"
        title={
          <span className="flex items-center gap-2">
            Deep OSINT
            <span className="rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-primary">
              live
            </span>
          </span>
        }
        badge={
          activeToken?.user ? (
            <span className="flex items-center gap-1.5 rounded-md border border-border/40 bg-background/40 px-2 py-0.5 text-[9px] font-bold text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              @{(activeToken.user as any).username}
            </span>
          ) : (
            <span className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold text-amber-300">
              sem conta conectada
            </span>
          )
        }
        description="Dossiê de identidade, timeline de avatares, mensagens indexadas e histórico persistente — tudo em um só lugar."
        actions={
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            <span className="flex items-center gap-1.5 rounded-lg border border-border/30 bg-background/40 px-2.5 py-1.5">
              <Activity size={12} className="text-emerald-400" /> REST direto
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-border/30 bg-background/40 px-2.5 py-1.5">
              <Fingerprint size={12} className="text-primary" /> histórico local
            </span>
            <span className="flex items-center gap-1.5 rounded-lg border border-border/30 bg-background/40 px-2.5 py-1.5">
              <Sparkles size={12} className="text-fuchsia-400" /> cache de avatares
            </span>
          </div>
        }
      />

      {/* Busca */}
      <div className="premium-card p-5">
        <div className="mb-4 flex flex-wrap gap-1.5 rounded-xl border border-border/25 bg-background/40 p-1.5">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setSearchType(tab.id)
                if (tab.id === "watchlist") void loadWatchlist()
              }}
              title={tab.description}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-bold transition-all duration-200",
                searchType === tab.id
                  ? "bg-primary/15 text-primary shadow-[0_0_18px_-6px_var(--primary)] ring-1 ring-primary/30"
                  : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
              )}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {searchType === "batch" ? (
          <div className="space-y-3">
            <textarea
              value={batchInput}
              onChange={(e) => setBatchInput(e.target.value)}
              rows={4}
              placeholder={"Cole até 15 IDs ou links de perfil, um por linha:\n123456789012345678\nhttps://discord.com/users/987654321098765432"}
              className="w-full resize-y rounded-xl border border-border/40 bg-background/60 p-3 font-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/50"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[10px] text-muted-foreground">
                {batchProgress.total > 0
                  ? `${batchProgress.done}/${batchProgress.total} consultados`
                  : "Consultas sequenciais com o mesmo token ativo"}
              </span>
              <Button
                onClick={() => void runBatch()}
                disabled={batchProgress.total > 0 && batchProgress.done < batchProgress.total}
                className="h-10 rounded-xl px-6 font-bold"
              >
                {batchProgress.total > 0 && batchProgress.done < batchProgress.total
                  ? <><Loader2 size={15} className="mr-2 animate-spin" /> Consultando...</>
                  : <><Layers size={15} className="mr-2" /> Consultar lote</>}
              </Button>
            </div>
          </div>
        ) : searchType === "watchlist" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/30 bg-background/30 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <BellRing size={14} className="text-primary" />
              Usuários rastreados recebem snapshots automáticos de nome, avatar e banner.
            </div>
            <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => void loadWatchlist()} disabled={watchLoading}>
              {watchLoading ? <Loader2 size={13} className="mr-1.5 animate-spin" /> : <RefreshCw size={13} className="mr-1.5" />} Atualizar
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground/60" size={15} />
                <Input
                  ref={searchInputRef}
                  placeholder={placeholder}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                  disabled={loading}
                  className="h-12 rounded-xl border-border/40 bg-background/60 pl-10 pr-12 font-mono text-sm"
                />
                <span className="kbd absolute right-3 top-1/2 -translate-y-1/2">/</span>
              </div>
              <Button
                onClick={handleSearch}
                disabled={loading || !query.trim()}
                className="h-12 rounded-xl px-8 font-bold shadow-lg shadow-primary/20 transition-all active:scale-95"
              >
                {loading ? <Loader2 size={17} className="animate-spin" /> : <><Search size={16} className="mr-2" /> Consultar</>}
              </Button>
            </div>

            {searchType === "ip" && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg"
                  onClick={() => void runSelfIP()}
                  disabled={selfIpLoading}
                >
                  {selfIpLoading ? <Loader2 size={12} className="mr-1.5 animate-spin" /> : <Radar size={12} className="mr-1.5" />} Meu IP
                </Button>
                {["8.8.8.8", "1.1.1.1", "discord.com", "google.com"].map((sample) => (
                  <button
                    key={sample}
                    onClick={() => { setQuery(sample); void runSearch("ip", sample) }}
                    className="rounded-lg border border-border/25 bg-background/30 px-2 py-1 font-mono text-[10px] text-muted-foreground transition-colors hover:border-primary/30 hover:text-primary"
                  >
                    {sample}
                  </button>
                ))}
                <span className="ml-auto text-[10px] text-muted-foreground">Aceita IPv4, IPv6 e domínio</span>
              </div>
            )}
          </>
        )}

        {recent.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground">
                <History size={11} /> Consultas recentes
              </span>
              <button
                onClick={clearRecent}
                className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground transition-colors hover:text-red-400"
              >
                <Trash2 size={10} /> limpar
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {recent.map((item) => {
                const meta = TABS.find((t) => t.id === item.type)
                return (
                  <button
                    key={`${item.type}-${item.query}`}
                    onClick={() => runRecent(item)}
                    title={`${meta?.label || item.type}: ${item.query}`}
                    className="group flex max-w-[240px] items-center gap-1.5 rounded-lg border border-border/30 bg-background/35 py-1 pl-2 pr-1.5 text-[10px] transition-colors hover:border-primary/30 hover:bg-primary/10"
                  >
                    <span className="text-primary/80">{meta?.icon}</span>
                    <span className="truncate font-semibold text-foreground/85">{item.label}</span>
                    <span className="shrink-0 font-mono text-[9px] text-muted-foreground/60">{timeAgoShort(item.at)}</span>
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground/50 group-hover:text-primary">
                      <ArrowRight size={10} />
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {searchType === "messages" && (
          <div className="mt-4 grid gap-3 rounded-xl border border-border/25 bg-background/25 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="premium-label">Servidor</label>
              <Input
                value={msgGuild}
                onChange={(e) => setMsgGuild(e.target.value)}
                placeholder="ID do servidor (vazio = todos)"
                className="mt-1.5 h-10 rounded-lg bg-background/50 font-mono text-xs"
              />
            </div>
            <div>
              <label className="premium-label">Tipo de conteúdo</label>
              <select
                value={msgHas}
                onChange={(e) => setMsgHas(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-border/40 bg-background/50 px-2 text-xs font-semibold"
              >
                <option value="any">Qualquer</option>
                <option value="image">Imagem</option>
                <option value="video">Vídeo</option>
                <option value="link">Link</option>
                <option value="file">Arquivo</option>
                <option value="embed">Embed</option>
                <option value="sound">Áudio</option>
                <option value="sticker">Sticker</option>
              </select>
            </div>
            <div>
              <label className="premium-label">Palavra-chave</label>
              <Input
                value={msgContent}
                onChange={(e) => setMsgContent(e.target.value)}
                placeholder="filtrar por texto"
                className="mt-1.5 h-10 rounded-lg bg-background/50 text-xs"
              />
            </div>
            <div>
              <label className="premium-label">Limite ({msgLimit})</label>
              <input
                type="range"
                min={25}
                max={500}
                step={25}
                value={msgLimit}
                onChange={(e) => setMsgLimit(Number(e.target.value))}
                className="mt-3 w-full accent-[var(--primary)]"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Falha na consulta</p>
              <p className="mt-0.5 text-xs opacity-90">{error}</p>
            </div>
          </div>
        )}
      </div>

      {loading && (
        <div className="premium-card flex items-center gap-3 p-6 text-sm text-muted-foreground">
          <Loader2 size={16} className="animate-spin text-primary" />
          <span className="flex items-center gap-2">
            <Radar size={14} className="text-primary/60" />
            Coletando dados, servidores em comum e histórico...
          </span>
        </div>
      )}

      {hasResult && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/40 bg-background/35 px-4 py-2.5 backdrop-blur">
          <span className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
            Resultado carregado
          </span>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-8 rounded-lg" onClick={copySummary}>
              {copiedSummary ? <><CheckCheck size={12} className="mr-1.5 text-emerald-400" /> Copiado</> : <><Copy size={12} className="mr-1.5" /> Copiar JSON</>}
            </Button>
            <Button variant="outline" size="sm" className="h-8 rounded-lg" onClick={exportDossier}>
              <Download size={12} className="mr-1.5" /> Exportar
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-lg"
              onClick={() => {
                if (resultUserId) window.open(`https://discord.com/users/${resultUserId}`, "_blank")
              }}
              disabled={!resultUserId}
            >
              <ExternalLink size={12} className="mr-1.5" /> Abrir perfil
            </Button>
          </div>
        </div>
      )}

      {!loading && !error && !hasResult && (
        <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
          <SectionCard title="Comece por aqui" icon={<Wand2 size={13} />} hint="atalhos de 1 clique">
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                disabled={!myId}
                onClick={() => {
                  if (!myId) return
                  setSearchType("deep")
                  setQuery(myId)
                  void runSearch("deep", myId)
                }}
                className="group flex items-center gap-3 rounded-xl border border-border/30 bg-background/30 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5 disabled:opacity-40"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Fingerprint size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground/90">Dossiê da minha conta</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Teste o fluxo completo no seu próprio perfil</span>
                </span>
                <ArrowRight size={13} className="ml-auto shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                disabled={!myId}
                onClick={() => {
                  if (!myId) return
                  setSearchType("avatars")
                  setQuery(myId)
                  void runSearch("avatars", myId)
                }}
                className="group flex items-center gap-3 rounded-xl border border-border/30 bg-background/30 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5 disabled:opacity-40"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-fuchsia-500/10 text-fuchsia-400"><Image size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground/90">Minha timeline de avatares</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Comece o arquivo de avatares e nomes</span>
                </span>
                <ArrowRight size={13} className="ml-auto shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                onClick={() => void runSelfIP()}
                disabled={selfIpLoading}
                className="group flex items-center gap-3 rounded-xl border border-border/30 bg-background/30 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5 disabled:opacity-40"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-400"><MapPin size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground/90">Descobrir meu IP</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Geolocalização e rede, sem gastar conta</span>
                </span>
                <ArrowRight size={13} className="ml-auto shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                onClick={() => setSearchType("batch")}
                className="group flex items-center gap-3 rounded-xl border border-border/30 bg-background/30 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400"><Layers size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground/90">Consultar em lote</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Até 15 perfis de uma vez</span>
                </span>
                <ArrowRight size={13} className="ml-auto shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                onClick={() => { setSearchType("watchlist"); void loadWatchlist() }}
                className="group flex items-center gap-3 rounded-xl border border-border/30 bg-background/30 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/5"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400"><BellRing size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground/90">Alvos rastreados</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Quem você já está monitorando</span>
                </span>
                <ArrowRight size={13} className="ml-auto shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
              </button>
              <div className="flex items-center gap-3 rounded-xl border border-dashed border-border/30 bg-background/20 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary/40 text-muted-foreground"><Search size={16} /></span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground/80">Cole um link do Discord</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Perfis e convites são reconhecidos automaticamente</span>
                </span>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="O que o dossiê reúne" icon={<Radar size={13} />}>
            <div className="space-y-2">
              {[
                { icon: <User size={13} />, titulo: "Identidade", desc: "Nome, ID, bio, badges, Nitro e contas vinculadas" },
                { icon: <Image size={13} />, titulo: "Timeline visual", desc: "Avatares e nomes salvos a cada alteração" },
                { icon: <Server size={13} />, titulo: "Servidores em comum", desc: "Cargos, apelidos, entrada e contagem de membros" },
                { icon: <MessageSquare size={13} />, titulo: "Mensagens indexadas", desc: "Amostra recente com links diretos para o Discord" },
                { icon: <Link2 size={13} />, titulo: "Rede de contato", desc: "Interações, amigos mútuos e canais frequentes" },
              ].map((item) => (
                <div key={item.titulo} className="flex items-start gap-3 rounded-lg border border-border/20 bg-background/25 p-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">{item.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-foreground/90">{item.titulo}</span>
                    <span className="block text-[10px] leading-relaxed text-muted-foreground">{item.desc}</span>
                  </span>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================= LOTE ================= */}
      {searchType === "batch" && batchResult.length > 0 && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile icon={<Layers size={11} />} label="Consultados" value={`${batchProgress.done}/${batchProgress.total}`} sub="IDs processados" />
            <StatTile icon={<CheckCheck size={11} />} label="Sucesso" value={batchResult.filter((b) => b.data).length} sub="dossiês carregados" />
            <StatTile icon={<AlertCircle size={11} />} label="Falhas" value={batchResult.filter((b) => b.error).length} sub="IDs inválidos ou privados" />
          </div>

          <SectionCard title="Resultados do lote" icon={<Layers size={13} />} hint="clique para abrir o dossiê completo">
            <div className="space-y-2">
              {batchResult.map((item) => {
                const u = item.data?.user
                const name = u?.globalName || u?.username || item.id
                return (
                  <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/25 bg-background/25 p-3">
                    <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-secondary/40">
                      {u?.avatarUrl
                        ? <img src={u.avatarUrl} alt={name} className="h-full w-full object-cover" />
                        : <div className="flex h-full w-full items-center justify-center"><User size={16} className="text-primary/50" /></div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-foreground/90">{name}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">{u?.username ? `@${u.username} · ` : ""}{item.id}</p>
                    </div>
                    {item.error ? (
                      <span className="rounded-md border border-red-500/25 bg-red-500/10 px-2 py-1 text-[10px] text-red-300" title={item.error}>
                        falhou
                      </span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                          {item.data?.commonGuilds?.length ?? 0} servidores
                        </span>
                        <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {item.data?.messageStats?.total ?? 0} mensagens
                        </span>
                        <button
                          onClick={() => void api.osintTrack(item.id).catch(() => {})}
                          title="Rastrear este usuário"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                        >
                          <BellPlus size={13} />
                        </button>
                        <button
                          onClick={() => openDossier(item.id)}
                          title="Abrir dossiê"
                          className="flex h-7 items-center gap-1 rounded-md bg-primary/10 px-2 text-[10px] font-bold text-primary transition-colors hover:bg-primary/20"
                        >
                          <ArrowRight size={12} /> dossiê
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================= HISTÓRICO ================= */}
      {searchType === "history" && historyResult !== null && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatTile icon={<History size={11} />} label="Snapshots salvos" value={historyResult.length} sub="alterações detectadas" />
            <StatTile
              icon={<Clock size={11} />}
              label="Última alteração"
              value={historyResult.length > 0 ? new Date(historyResult[historyResult.length - 1].capturedAt).toLocaleString("pt-BR") : "—"}
              sub={historyResult.length > 0 ? historyResult[historyResult.length - 1].username : "sem registros"}
            />
          </div>

          <SectionCard title="Linha do tempo de alterações" icon={<History size={13} />} hint="mais recente primeiro">
            {historyResult.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/30 bg-background/20 p-8 text-center">
                <History size={22} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">
                  Nenhum snapshot salvo para este usuário ainda. Consulte o Deep OSINT ou ative o rastreio para começar a registrar.
                </p>
              </div>
            ) : (
              <div className="relative space-y-3 pl-4 before:absolute before:bottom-2 before:left-1 before:top-2 before:w-px before:bg-border/40">
                {historyResult.slice().reverse().map((snap: any, i: number) => (
                  <div key={`${snap.capturedAt}-${i}`} className="relative flex items-center gap-3 rounded-xl border border-border/25 bg-background/25 p-3">
                    <span className="absolute -left-[13px] h-2 w-2 rounded-full bg-primary shadow-[0_0_8px_var(--primary)]" />
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-border/30 bg-secondary/40">
                      {snap.avatarUrl
                        ? <img src={snap.avatarUrl} alt={snap.username} className="h-full w-full object-cover" />
                        : <div className="flex h-full w-full items-center justify-center"><User size={16} className="text-primary/50" /></div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-foreground/90">{snap.globalName || snap.username}</p>
                      <p className="truncate font-mono text-[10px] text-muted-foreground">@{snap.username}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {snap.bannerUrl && <img src={snap.bannerUrl} alt="banner" className="hidden h-8 w-16 rounded object-cover sm:block" />}
                      <span className="text-[10px] text-muted-foreground">{new Date(snap.capturedAt).toLocaleString("pt-BR")}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* ================= ARQUIVOS ================= */}
      {searchType === "assets" && assetsResult !== null && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile icon={<Archive size={11} />} label="Arquivos salvos" value={assetsResult.length} sub="no disco local" />
            <StatTile icon={<Image size={11} />} label="Avatares" value={assetsResult.filter((a: any) => a.kind === "avatar").length} sub="histórico visual" />
            <StatTile icon={<Fingerprint size={11} />} label="Usuário" value={<span className="font-mono text-xs">{query ? `${query.slice(0, 6)}...${query.slice(-4)}` : "—"}</span>} sub="pasta de assets" />
          </div>

          <SectionCard title="Arquivos em disco" icon={<Archive size={13} />} hint="avatares e banners baixados">
            {assetsResult.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/30 bg-background/20 p-8 text-center">
                <Archive size={22} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">Nenhum arquivo salvo para este usuário. Rode o Deep OSINT para baixar avatar e banner.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {assetsResult.map((asset: any) => {
                  const url = assetUrl(query, asset.file)
                  return (
                    <a key={asset.file} href={url} target="_blank" rel="noreferrer"
                      className="group overflow-hidden rounded-xl border border-border/25 bg-background/30">
                      <div className="relative aspect-square bg-secondary/30">
                        <img src={url} alt={asset.file} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                        <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-widest text-white/90">
                          {asset.kind}
                        </span>
                      </div>
                      <div className="p-2">
                        <p className="truncate font-mono text-[9px] text-muted-foreground">{asset.file}</p>
                        <p className="text-[9px] text-muted-foreground/70">{(asset.size / 1024).toFixed(1)} KB · {new Date(asset.savedAt).toLocaleDateString("pt-BR")}</p>
                      </div>
                    </a>
                  )
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* ================= ALVOS ================= */}
      {searchType === "watchlist" && watchlistLoaded && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="grid gap-3 sm:grid-cols-2">
            <StatTile icon={<BellRing size={11} />} label="Alvos rastreados" value={watchlist.length} sub="snapshots automáticos" />
            <StatTile icon={<Activity size={11} />} label="Monitoramento" value={watchlist.length > 0 ? "Ativo" : "Vazio"} sub="atualiza nome, avatar e banner" />
          </div>

          <SectionCard title="Usuários rastreados" icon={<BellRing size={13} />} hint="clique para abrir o dossiê">
            {watchlist.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/30 bg-background/20 p-8 text-center">
                <BellRing size={22} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">Nenhum alvo rastreado. Abra um dossiê e clique em Rastrear para adicionar.</p>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {watchlist.map((id) => {
                  const p = watchProfiles[id]
                  const name = p?.globalName || p?.username || "Usuário"
                  return (
                    <div key={id} className="flex items-center gap-3 rounded-xl border border-border/25 bg-background/25 p-3">
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-secondary/40">
                        {p?.avatar
                          ? <img src={p.avatar} alt={name} className="h-full w-full object-cover" />
                          : <div className="flex h-full w-full items-center justify-center"><User size={16} className="text-primary/50" /></div>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-foreground/90">{name}</p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">{p?.username ? `@${p.username} · ` : ""}{id}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={() => openDossier(id)}
                          title="Abrir dossiê"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                        >
                          <ArrowRight size={13} />
                        </button>
                        <button
                          onClick={() => void removeWatchTarget(id)}
                          title="Parar rastreio"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-400"
                        >
                          <BellOff size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* ================= AVATARES ================= */}
      {avatarResult && searchType === "avatars" && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="premium-card flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 overflow-hidden rounded-xl border border-border/40 bg-background/60">
                {avatarResult.user?.avatarUrl
                  ? <img src={avatarResult.user.avatarUrl} alt="avatar" className="h-full w-full object-cover" />
                  : <div className="flex h-full w-full items-center justify-center"><User size={20} className="text-primary/50" /></div>}
              </div>
              <div>
                <p className="text-sm font-bold">{avatarResult.user?.globalName || avatarResult.user?.username || 'Usuário'}</p>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="font-mono text-[10px] text-muted-foreground">{avatarResult.user?.userId || query}</span>
                  <IdText value={avatarResult.user?.userId || query} />
                </div>
              </div>
            </div>
            <Button onClick={toggleTracking} variant="outline" size="sm" className={cn("h-9 rounded-lg", tracking && "border-primary/40 bg-primary/10 text-primary")}>
              {tracking ? <><BellOff size={13} className="mr-1.5" /> Parar rastreio</> : <><BellPlus size={13} className="mr-1.5" /> Rastrear</>}
            </Button>
          </div>

          <SectionCard
            title={`Timeline de avatares (${avatarResult.avatarHistory?.length ?? 0})`}
            icon={<Image size={13} />}
            hint="cada avatar fica salvo no disco"
          >
            {(avatarResult.avatarHistory?.length ?? 0) > 0 ? (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                {avatarResult.avatarHistory.slice().reverse().map((a: any) => {
                  const url = a.localFile ? assetUrl(avatarResult.user?.userId || query, a.localFile) : a.url
                  return (
                    <a key={a.hash} href={url} target="_blank" rel="noreferrer"
                      className="group relative overflow-hidden rounded-xl border border-border/25 bg-background/30">
                      <div className="relative aspect-square">
                        <img src={url} alt={a.hash} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent p-1.5">
                          <p className="text-[9px] font-semibold text-white/85">{new Date(a.firstSeen).toLocaleDateString('pt-BR')}</p>
                        </div>
                      </div>
                    </a>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border/30 bg-background/20 p-8 text-center">
                <EyeOff size={22} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">
                  Nenhum avatar arquivado ainda. Ative o rastreio ou consulte o Deep OSINT: cada troca de avatar passa a ser salva automaticamente.
                </p>
              </div>
            )}
          </SectionCard>

          <SectionCard title={`Histórico de nomes (${avatarResult.usernameTimeline?.length ?? 0})`} icon={<Clock size={13} />}>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(avatarResult.usernameTimeline || []).slice().reverse().map((h: any, i: number) => (
                <div key={`${h.username}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-border/20 bg-background/25 px-3 py-2">
                  <span className="truncate font-mono text-xs text-foreground/85">@{h.username}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{new Date(h.firstSeen).toLocaleDateString('pt-BR')}</span>
                </div>
              ))}
              {(avatarResult.usernameTimeline || []).length === 0 && (
                <p className="col-span-full py-5 text-center text-xs text-muted-foreground">Sem histórico de nomes ainda.</p>
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================= MENSAGENS ================= */}
      {messageResult && searchType === "messages" && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile icon={<MessageSquare size={11} />} label="Mensagens encontradas" value={messageResult.total ?? 0} sub="busca nativa do Discord" />
            <StatTile icon={<Users size={11} />} label="Servidores varridos" value={messageResult.guilds?.length ?? 0} sub={`amostra ${messageResult.fetched ?? 0}`} />
            <StatTile icon={<Filter size={11} />} label="Filtro" value={messageResult.filters?.has || 'qualquer'} sub={messageResult.filters?.content ? `"${messageResult.filters.content}"` : 'sem palavra-chave'} />
          </div>

          <SectionCard title={`Resultados (${messageResult.fetched ?? 0})`} icon={<MessageSquare size={13} />} hint="clique para abrir no Discord">
            {(messageResult.messages || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-border/30 bg-background/20 p-8 text-center">
                <MessageSquare size={22} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">
                  Nenhuma mensagem encontrada com esses filtros. O Discord só indexa mensagens de servidores em comum.
                </p>
              </div>
            ) : (
              <div className="max-h-[620px] space-y-2 overflow-auto pr-1">
                {(messageResult.messages || []).map((m: any) => (
                  <a
                    key={`${m.guildId}-${m.id}`}
                    href={m.jumpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-xl border border-border/25 bg-background/25 p-3 transition-colors hover:border-primary/30 hover:bg-background/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="h-6 w-6 shrink-0 overflow-hidden rounded-full bg-secondary/40">
                          {m.author?.avatar && <img src={m.author.avatar} alt="" className="h-full w-full object-cover" />}
                        </div>
                        <span className="truncate text-xs font-bold">{m.author?.globalName || m.author?.username}</span>
                        <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-muted-foreground">{m.guildName}</span>
                        {m.channelName && <span className="shrink-0 font-mono text-[9px] text-primary/80">#{m.channelName}</span>}
                      </div>
                      <span className="shrink-0 text-[10px] text-muted-foreground">{new Date(m.timestamp).toLocaleString('pt-BR')}</span>
                    </div>
                    {m.content && <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap break-words text-xs text-foreground/85">{m.content}</p>}
                    {m.attachments?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.attachments.map((a: any) => (
                          <span key={a.id} className="inline-flex items-center gap-1 rounded-md border border-border/30 bg-background/40 px-1.5 py-0.5 text-[9px] text-muted-foreground">
                            <Paperclip size={9} /> {a.name}
                          </span>
                        ))}
                      </div>
                    )}
                    {(m.embeds > 0 || m.mentions?.length > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.embeds > 0 && <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">{m.embeds} embed(s)</span>}
                        {m.mentions?.map((u: any) => (
                          <span key={u.id} className="rounded-md bg-white/5 px-1.5 py-0.5 text-[9px] text-muted-foreground">@{u.username}</span>
                        ))}
                      </div>
                    )}
                  </a>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Distribuição por servidor" icon={<Server size={13} />}>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(messageResult.guilds || []).filter((g: any) => g.total > 0).map((g: any) => (
                <div key={g.guildId} className="flex items-center justify-between gap-2 rounded-lg border border-border/20 bg-background/25 px-3 py-2">
                  <span className="truncate text-xs font-semibold">{g.guildName}</span>
                  <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">{g.total}</span>
                </div>
              ))}
              {(messageResult.guilds || []).every((g: any) => !g.total) && (
                <p className="col-span-full py-4 text-center text-xs text-muted-foreground">Nenhum servidor em comum retornou resultados.</p>
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ================= DEEP OSINT ================= */}
      {result && searchType === "deep" && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="premium-card overflow-hidden">
            <div className="relative h-40 w-full overflow-hidden bg-[linear-gradient(120deg,rgba(255,47,85,0.35),rgba(0,0,0,0.2))]">
              {result.user?.bannerUrl && <img src={result.user.bannerUrl} alt="banner" className="h-full w-full object-cover opacity-85" />}
              <div className="absolute inset-0 bg-gradient-to-t from-card/95 via-transparent to-transparent" />
            </div>
            <div className="relative px-6 pb-6">
              <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
                <div className="flex items-end gap-4">
                  <div className="relative h-24 w-24 overflow-hidden rounded-2xl border-4 border-card bg-background/80 shadow-2xl">
                    {result.user?.avatarUrl
                      ? <img src={result.user.avatarUrl} alt={result.user.username} className="h-full w-full object-cover" />
                      : <div className="flex h-full w-full items-center justify-center"><User size={30} className="text-primary/50" /></div>}
                    {result.profile?.avatarDecoration && (
                      <img src={result.profile.avatarDecoration} alt="decoração" className="pointer-events-none absolute -inset-3 h-[calc(100%+24px)] w-[calc(100%+24px)] object-contain" />
                    )}
                  </div>
                  <div className="pb-1">
                    <h3 className="text-2xl font-black tracking-tight text-foreground">{result.user?.globalName || result.user?.username}</h3>
                    <p className="font-mono text-xs text-muted-foreground">@{result.user?.username}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <IdText value={result.user?.userId} />
                      {result.profile?.pronouns && <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-muted-foreground">{result.profile.pronouns}</span>}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pb-1">
                  <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={toggleTracking}>
                    {tracking ? <><BellOff size={13} className="mr-1.5" /> Rastreando</> : <><BellPlus size={13} className="mr-1.5" /> Rastrear</>}
                  </Button>
                  <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={exportDossier}>
                    <Download size={13} className="mr-1.5" /> Dossiê
                  </Button>
                  {result.user?.avatarUrl && (
                    <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => window.open(result.user.avatarUrl, '_blank')}>
                      <Download size={13} className="mr-1.5" /> Avatar
                    </Button>
                  )}
                  {result.user?.bannerUrl && (
                    <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => window.open(result.user.bannerUrl, '_blank')}>
                      <Download size={13} className="mr-1.5" /> Banner
                    </Button>
                  )}
                </div>
              </div>

              {result.profile?.bio && <p className="mt-4 max-w-3xl text-sm leading-relaxed text-muted-foreground">{result.profile.bio}</p>}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {(result.profile?.badges || []).map((b: any, i: number) => (
                  b.url ? <img key={`${b.name}-${i}`} src={b.url} alt={b.tooltip || 'badge'} title={b.tooltip || 'badge'} className="h-6 w-6" /> : null
                ))}
                {(result.profile?.connectedAccounts || []).map((a: any, i: number) => (
                  <span key={`${a.type}-${i}`} className="rounded-md border border-border/30 bg-background/40 px-2 py-1 text-[10px] text-muted-foreground">
                    {a.type}: <span className="text-foreground">{a.name}</span>
                  </span>
                ))}
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <StatTile label="Conta criada" icon={<Calendar size={11} />} value={new Date(result.account?.createdAt).toLocaleDateString('pt-BR')} sub={`${result.account?.ageYears} anos`} />
                <StatTile label="Avatares" icon={<Image size={11} />} value={result.avatarHistory?.length ?? 0} sub="timeline local" />
                <StatTile label="Servidores" icon={<Server size={11} />} value={result.commonGuilds?.length ?? 0} sub="em comum" />
                <StatTile label="Mensagens" icon={<MessageSquare size={11} />} value={result.messageStats?.total ?? 0} sub="indexadas nos servidores" />
                <StatTile label="Nitro" icon={<Sparkles size={11} />} value={result.profile?.premiumType > 0 ? 'Ativo' : 'Nenhum'} sub={result.profile?.premiumSince ? `desde ${new Date(result.profile.premiumSince).toLocaleDateString('pt-BR')}` : 'sem data'} />
              </div>
            </div>
          </div>

          <SectionCard
            title={`Timeline de avatares (${result.avatarHistory?.length ?? 0})`}
            icon={<Image size={13} />}
            hint="salvos automaticamente a cada troca"
          >
            {(result.avatarHistory?.length ?? 0) > 0 ? (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                {result.avatarHistory.slice().reverse().map((a: any) => {
                  const url = a.localFile ? assetUrl(result.user?.userId, a.localFile) : a.url
                  return (
                    <a key={a.hash} href={url} target="_blank" rel="noreferrer"
                      className="group relative overflow-hidden rounded-xl border border-border/25 bg-background/30">
                      <div className="relative aspect-square">
                        <img src={url} alt={a.hash} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent p-1.5">
                          <p className="text-[9px] font-semibold text-white/85">{new Date(a.firstSeen).toLocaleDateString('pt-BR')}</p>
                        </div>
                      </div>
                    </a>
                  )
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border/30 bg-background/20 p-8 text-center">
                <EyeOff size={22} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">Nenhum avatar histórico ainda. Ative o rastreio para começar a montar a timeline.</p>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={`Mensagens recentes (${result.recentMessages?.length ?? 0})`}
            icon={<MessageSquare size={13} />}
            hint="amostra dos servidores em comum"
          >
            {(result.recentMessages || []).length > 0 ? (
              <div className="grid gap-2 md:grid-cols-2">
                {(result.recentMessages || []).map((m: any) => (
                  <a
                    key={`${m.guildId}-${m.id}`}
                    href={m.jumpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl border border-border/25 bg-background/25 p-3 transition-colors hover:border-primary/30 hover:bg-background/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-muted-foreground">{m.guildName}</span>
                      {m.channelName && <span className="shrink-0 font-mono text-[9px] text-primary/80">#{m.channelName}</span>}
                      <span className="ml-auto shrink-0 text-[9px] text-muted-foreground">{new Date(m.timestamp).toLocaleDateString('pt-BR')}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 break-words text-xs text-foreground/85">{m.content || <span className="text-muted-foreground">(sem texto)</span>}</p>
                    {m.attachments?.length > 0 && <p className="mt-1 text-[9px] text-muted-foreground">{m.attachments.length} anexo(s)</p>}
                  </a>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-muted-foreground">Nenhuma mensagem indexada nos servidores em comum.</p>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <SectionCard title={`Histórico de nomes (${result.usernameTimeline?.length ?? 0})`} icon={<Clock size={13} />}>
              <div className="max-h-64 space-y-1.5 overflow-auto pr-1">
                {(result.usernameTimeline || []).slice().reverse().map((h: any, i: number) => (
                  <div key={`${h.username}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-border/20 bg-background/25 px-3 py-2">
                    <span className="truncate font-mono text-xs text-foreground/85">@{h.username}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{new Date(h.firstSeen).toLocaleDateString('pt-BR')}</span>
                  </div>
                ))}
                {(result.usernameTimeline || []).length === 0 && <p className="py-5 text-center text-xs text-muted-foreground">Sem histórico ainda.</p>}
              </div>
            </SectionCard>

            <SectionCard title={`Servidores em comum (${result.commonGuilds?.length ?? 0})`} icon={<Server size={13} />}>
              <div className="max-h-64 space-y-1.5 overflow-auto pr-1">
                {(result.commonGuilds || []).map((g: any) => (
                  <div key={g.id} className="flex items-center gap-3 rounded-lg border border-border/20 bg-background/25 p-2">
                    <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-secondary/40">
                      {g.icon ? <img src={g.icon} alt={g.name} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-[10px] font-bold">{g.name?.slice(0, 2)}</div>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{g.name}{g.nick ? <span className="ml-1 text-[10px] text-muted-foreground">({g.nick})</span> : null}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {g.id} · {g.rolesCount ?? 0} cargos{g.joinedAt ? ` · entrou ${new Date(g.joinedAt).toLocaleDateString('pt-BR')}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{g.memberCount ?? ''}</span>
                  </div>
                ))}
                {(result.commonGuilds || []).length === 0 && <p className="py-5 text-center text-xs text-muted-foreground">Nenhum servidor em comum encontrado.</p>}
              </div>
            </SectionCard>

            <SectionCard title={`Interações detectadas (${result.interactions?.length ?? 0})`} icon={<Link2 size={13} />} hint="menções e respostas">
              <div className="max-h-64 space-y-1.5 overflow-auto pr-1">
                {(result.interactions || []).map((r: any) => (
                  <div key={r.id} className="flex items-center gap-3 rounded-lg border border-border/20 bg-background/25 p-2">
                    <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-secondary/40">
                      {r.avatar && <img src={r.avatar} alt={r.username} className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{r.username}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">{r.id}</p>
                    </div>
                    <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">{r.count}x</span>
                  </div>
                ))}
                {(result.interactions || []).length === 0 && <p className="py-5 text-center text-xs text-muted-foreground">Sem interações mapeadas.</p>}
              </div>
            </SectionCard>

            <SectionCard title={`Amigos mútuos (${result.mutualFriends?.length ?? 0})`} icon={<Users size={13} />}>
              <div className="max-h-64 space-y-1.5 overflow-auto pr-1">
                {(result.mutualFriends || []).map((m: any) => (
                  <div key={`${m.id}-${m.guildId}`} className="flex items-center gap-3 rounded-lg border border-border/20 bg-background/25 p-2">
                    <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-secondary/40">
                      {m.avatar && <img src={m.avatar} alt={m.username} className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{m.username}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{m.guildName}</p>
                    </div>
                  </div>
                ))}
                {(result.mutualFriends || []).length === 0 && <p className="py-5 text-center text-xs text-muted-foreground">Nenhum amigo mútuo detectado.</p>}
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ================= USER ================= */}
      {result && searchType === "user" && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3 animate-in fade-in slide-in-from-bottom-3 duration-400">
          <div className="premium-card overflow-hidden">
            <div className="relative h-32 w-full overflow-hidden bg-[linear-gradient(120deg,rgba(255,47,85,0.35),transparent)]">
              {result.banner && <img src={result.banner} alt="banner" className="h-full w-full object-cover opacity-75" />}
              <div className="absolute inset-0 bg-gradient-to-t from-card/90 to-transparent" />
            </div>
            <div className="relative px-5 pb-5">
              <div className="relative -mt-14 mb-3 h-24 w-24 overflow-hidden rounded-2xl border-4 border-card bg-background/80 shadow-xl">
                {result.avatar ? <img src={result.avatar} alt="avatar" className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center"><User size={34} className="text-primary/50" /></div>}
                {result.avatarDecoration && <img src={result.avatarDecoration} alt="decoração" className="pointer-events-none absolute -inset-3 h-[calc(100%+24px)] w-[calc(100%+24px)] object-contain" />}
              </div>
              <h3 className="text-xl font-black tracking-tight">{result.globalName || result.username}</h3>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">@{result.username}</p>
              <div className="mt-2"><IdText value={result.id} /></div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {result.bot && <span className="rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 text-[9px] font-black uppercase text-blue-300">bot</span>}
                {result.system && <span className="rounded-md border border-yellow-500/25 bg-yellow-500/10 px-2 py-0.5 text-[9px] font-black uppercase text-yellow-300">system</span>}
                {(result.badges || []).map((b: any, i: number) => b.url ? <img key={`${b.name}-${i}`} src={b.url} alt={b.tooltip} title={b.tooltip} className="h-5 w-5" /> : null)}
              </div>
              {result.bio && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{result.bio}</p>}
            </div>
          </div>

          <div className="space-y-5 md:col-span-2">
            <SectionCard title="Informações de reconhecimento" icon={<Fingerprint size={13} />}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <StatTile label="Data de criação" icon={<Calendar size={11} />} value={new Date(result.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })} sub={`${result.ageDays} dias`} />
                <StatTile label="Identificador" icon={<Shield size={11} />} value={<IdText value={result.id} />} />
                <StatTile label="Tipo de conta" icon={<User size={11} />} value={result.bot ? 'Bot' : result.system ? 'Sistema' : 'Usuário'} />
                <StatTile label="Cor de destaque" icon={<Sparkles size={11} />} value={result.accentColorHex || 'Padrão'} />
                <StatTile label="Nitro" icon={<Sparkles size={11} />} value={result.premiumType > 0 ? 'Ativo' : 'Nenhum'} />
                <StatTile label="Contas vinculadas" icon={<Link2 size={11} />} value={result.connectedAccounts?.length ?? 0} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {(result.connectedAccounts || []).map((a: any, i: number) => (
                  <span key={`${a.type}-${i}`} className="rounded-md border border-border/30 bg-background/40 px-2 py-1 text-[10px] text-muted-foreground">
                    {a.type}: <span className="text-foreground">{a.name}</span>
                  </span>
                ))}
              </div>
            </SectionCard>

            <div className="flex gap-3">
              {result.avatar && (
                <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => window.open(result.avatar, '_blank')}>
                  <Download size={15} className="mr-2" /> Avatar HD
                </Button>
              )}
              {result.banner && (
                <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => window.open(result.banner, '_blank')}>
                  <Download size={15} className="mr-2" /> Banner HD
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Social */}
      {result && searchType === "social" && (
        <SectionCard title="Redes sociais vinculadas" icon={<Globe size={13} />}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(result.connections || []).length > 0 ? (
              (result.connections || []).map((c: any, i: number) => (
                <div key={`${c.type}-${i}`} className="flex items-center gap-3 rounded-xl border border-border/25 bg-background/25 p-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><Globe size={16} /></div>
                  <div className="min-w-0">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">{c.type}</p>
                    <p className="truncate text-sm font-bold">{c.name}</p>
                  </div>
                </div>
              ))
            ) : (
              <p className="col-span-full py-8 text-center text-xs text-muted-foreground">Nenhuma conta pública vinculada.</p>
            )}
            {result.roblox && (
              <div className="rounded-xl border border-border/25 bg-background/25 p-3 sm:col-span-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Roblox</p>
                <p className="text-sm font-bold">{result.roblox.displayName} (@{result.roblox.name})</p>
                <p className="mt-1 text-[10px] text-muted-foreground">criado em {new Date(result.roblox.created).toLocaleDateString('pt-BR')}</p>
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* Invite */}
      {result && searchType === "invite" && (
        <SectionCard title="Informações do convite" icon={<Server size={13} />}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Servidor" icon={<Server size={11} />} value={result.guild?.name || 'Desconhecido'} />
            <StatTile label="Membros" icon={<Users size={11} />} value={result.guild?.memberCount ?? result.guild?.approximateMemberCount ?? 0} />
            <StatTile label="Online agora" icon={<Activity size={11} />} value={result.guild?.presenceCount ?? result.guild?.approximatePresenceCount ?? 0} />
            <StatTile label="ID do servidor" icon={<Hash size={11} />} value={<IdText value={result.guild?.id} />} />
          </div>
        </SectionCard>
      )}

      {/* IP */}
      {result && searchType === "ip" && (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-3 duration-400">
          {(() => {
            const f = result.flags || {}
            const flagList = [
              { key: "proxy", label: "Proxy", active: !!f.proxy },
              { key: "vpn", label: "VPN", active: !!f.vpn },
              { key: "tor", label: "Tor", active: !!f.tor },
              { key: "datacenter", label: "Datacenter", active: !!f.datacenter },
              { key: "mobile", label: "Móvel", active: !!f.mobile },
              { key: "crawler", label: "Crawler", active: !!f.crawler },
              { key: "abuser", label: "Abuso", active: !!f.abuser },
              { key: "bogon", label: "Bogon", active: !!f.bogon },
            ]
            const coords = result.lat != null && result.lon != null ? `${result.lat}, ${result.lon}` : null
            return (
              <>
                <div className="premium-card grid gap-5 p-5 lg:grid-cols-[1.35fr_1fr]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400">
                        <MapPin size={18} />
                      </span>
                      <div className="min-w-0">
                        <p className="font-mono text-2xl font-black tracking-tight text-foreground">{result.ip}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-sky-300">
                            {result.ipVersion || (String(result.ip).includes(":") ? "IPv6" : "IPv4")}
                          </span>
                          {result.hostname && (
                            <span className="rounded-md border border-border/30 bg-background/40 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                              domínio: {result.hostname}
                            </span>
                          )}
                          {result.source && (
                            <span className="rounded-md border border-border/30 bg-background/40 px-1.5 py-0.5 text-[9px] text-muted-foreground">
                              via {result.source}
                            </span>
                          )}
                          <IdText value={result.ip} />
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {flagList.filter((item) => item.active).length > 0 ? (
                        flagList.filter((item) => item.active).map((item) => (
                          <span key={item.key} className="rounded-md border border-red-500/25 bg-red-500/10 px-2 py-1 text-[10px] font-bold text-red-300">
                            {item.label}
                          </span>
                        ))
                      ) : (
                        <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-300">
                          Nenhuma flag de risco detectada
                        </span>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => void runSelfIP()} disabled={selfIpLoading}>
                        {selfIpLoading ? <Loader2 size={13} className="mr-1.5 animate-spin" /> : <Radar size={13} className="mr-1.5" />} Meu IP
                      </Button>
                      {result.mapUrl && (
                        <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => window.open(result.mapUrl, "_blank")}>
                          <Globe size={13} className="mr-1.5" /> Google Maps
                        </Button>
                      )}
                      {result.osmUrl && (
                        <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => window.open(result.osmUrl, "_blank")}>
                          <MapPin size={13} className="mr-1.5" /> OpenStreetMap
                        </Button>
                      )}
                      {coords && (
                        <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => navigator.clipboard.writeText(coords)}>
                          <Copy size={13} className="mr-1.5" /> Coordenadas
                        </Button>
                      )}
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded-lg border border-border/25 bg-background/25 px-3 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Localização</p>
                        <p className="mt-0.5 truncate text-xs font-semibold text-foreground/90">
                          {[result.city, result.regionName, result.country].filter(Boolean).join(", ") || "Não informado"}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border/25 bg-background/25 px-3 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Provedor</p>
                        <p className="mt-0.5 truncate text-xs font-semibold text-foreground/90">{result.isp || result.org || "Não informado"}</p>
                      </div>
                      <div className="rounded-lg border border-border/25 bg-background/25 px-3 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">DNS reverso</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-foreground/85">{result.reverseDns || "—"}</p>
                      </div>
                      <div className="rounded-lg border border-border/25 bg-background/25 px-3 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">Coordenadas</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-foreground/85">{coords || "—"}</p>
                      </div>
                    </div>
                  </div>

                  <div className="min-w-0 overflow-hidden rounded-xl border border-border/30 bg-background/40">
                    {result.osmEmbed ? (
                      <iframe
                        title="Mapa do IP"
                        src={result.osmEmbed}
                        className="h-64 w-full lg:h-full lg:min-h-[260px]"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center lg:h-full">
                        <MapPin size={26} className="text-muted-foreground/50" />
                        <p className="max-w-[220px] text-[11px] text-muted-foreground">
                          Este provedor não retornou coordenadas para desenhar o mapa.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <SectionCard title="Rede, ASN e segurança" icon={<Network size={13} />} hint={result.queriedAt ? `consultado ${new Date(result.queriedAt).toLocaleString("pt-BR")}` : undefined}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <StatTile label="ISP" icon={<Network size={11} />} value={result.isp || "N/A"} sub={result.org || undefined} />
                    <StatTile label="ASN" icon={<Hash size={11} />} value={result.asn ? `AS${result.asn}` : "—"} sub={result.as || undefined} />
                    <StatTile label="Domínio / AS" icon={<Globe size={11} />} value={result.domain || "—"} />
                    <StatTile label="Fuso horário" icon={<Clock size={11} />} value={result.timezone || "N/A"} />
                    <StatTile label="CEP / postal" icon={<MapPin size={11} />} value={result.zip || "—"} sub={result.regionName || undefined} />
                    <StatTile label="País" icon={<Shield size={11} />} value={result.countryCode || result.country || "—"} sub={result.country || undefined} />
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {flagList.map((item) => (
                      <div
                        key={item.key}
                        className={cn(
                          "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[10px]",
                          item.active
                            ? "border-red-500/25 bg-red-500/10 text-red-300"
                            : "border-border/25 bg-background/25 text-muted-foreground",
                        )}
                      >
                        <span className="font-semibold">{item.label}</span>
                        <span className={cn("font-black uppercase tracking-widest", item.active ? "text-red-300" : "text-emerald-400/70")}>
                          {item.active ? "sim" : "não"}
                        </span>
                      </div>
                    ))}
                  </div>
                </SectionCard>
              </>
            )
          })()}
        </div>
      )}

      {/* Scraper */}
      <SectionCard
        title="Auto-Scraper de arquivos"
        icon={<FolderDown size={13} />}
        hint="download local seguro"
      >
        <p className="-mt-2 mb-4 text-xs text-muted-foreground">
          Varre os canais em busca de extensões específicas e baixa os anexos para a pasta local do app.
        </p>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <Input value={scraperGuild} onChange={(e) => setScraperGuild(e.target.value)} placeholder="ID do servidor" className="h-10 rounded-lg bg-background/50 font-mono text-sm" />
          <Input value={scraperExts} onChange={(e) => setScraperExts(e.target.value)} placeholder=".txt, .env, .json, .pdf" className="h-10 rounded-lg bg-background/50 font-mono text-sm" />
          <Button onClick={handleScan} disabled={scanning} className="h-10 rounded-lg px-6">
            {scanning ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Search size={15} className="mr-2" />} Escanear
          </Button>
        </div>
        {scanError && <p className="mt-3 text-xs text-red-400">{scanError}</p>}
        {scanResult && (
          <div className="mt-4 space-y-2">
            <p className="text-xs text-muted-foreground">{scanResult.total} arquivo(s) coletado(s).</p>
            <div className="max-h-56 space-y-1 overflow-auto">
              {(scanResult.files || []).map((f: any, i: number) => (
                <div key={`${f.url}-${i}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/20 bg-background/25 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">{f.name}</p>
                    <p className="text-[10px] text-muted-foreground">#{f.channelName} · {(f.size / 1024).toFixed(1)} KB</p>
                  </div>
                  <a href={f.url} target="_blank" rel="noreferrer" className="text-primary hover:underline"><ExternalLink size={14} /></a>
                </div>
              ))}
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
