import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import { useNavigate } from "react-router-dom"
import {
  Eye,
  Radio,
  Phone,
  PhoneOff,
  Camera,
  CameraOff,
  Monitor,
  MonitorOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ArrowRight,
  Clock,
  Users,
  Activity,
  Settings,
  Loader2,
  ChevronRight,
  History,
  Signal,
  Search,
  RefreshCw,
  Pause,
  Play,
  Trash2,
  Download,
  Wifi,
  ShieldCheck,
  ExternalLink,
  UserSearch,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useWSEvent } from "@/hooks/use-websocket"
import { api } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import {
  EmptyState,
  LiveDot,
  PageHero,
  SectionCard,
  Sparkline,
  StatTile,
} from "@/components/ui/premium"
import type { MonitoredUser, VoiceEvent, CallSession } from "@/types/monitoring"

const EVENT_META: Record<string, { label: string; short: string; icon: React.ReactNode; color: string; bg: string }> = {
  join: { label: "Entrou na call", short: "entrou", icon: <Phone size={13} />, color: "text-emerald-400", bg: "bg-emerald-500/10" },
  leave: { label: "Saiu da call", short: "saiu", icon: <PhoneOff size={13} />, color: "text-red-400", bg: "bg-red-500/10" },
  move: { label: "Mudou de canal", short: "mudou", icon: <ArrowRight size={13} />, color: "text-blue-400", bg: "bg-blue-500/10" },
  camera_on: { label: "Ligou a câmera", short: "câmera on", icon: <Camera size={13} />, color: "text-violet-400", bg: "bg-violet-500/10" },
  camera_off: { label: "Desligou a câmera", short: "câmera off", icon: <CameraOff size={13} />, color: "text-zinc-400", bg: "bg-zinc-500/10" },
  screen_on: { label: "Compartilhou tela", short: "tela on", icon: <Monitor size={13} />, color: "text-cyan-400", bg: "bg-cyan-500/10" },
  screen_off: { label: "Parou de compartilhar", short: "tela off", icon: <MonitorOff size={13} />, color: "text-zinc-400", bg: "bg-zinc-500/10" },
  mute: { label: "Mutou", short: "mutou", icon: <MicOff size={13} />, color: "text-yellow-400", bg: "bg-yellow-500/10" },
  unmute: { label: "Desmutou", short: "desmutou", icon: <Mic size={13} />, color: "text-emerald-400", bg: "bg-emerald-500/10" },
  deaf: { label: "Ensurdeceu", short: "ensurdeceu", icon: <VolumeX size={13} />, color: "text-orange-400", bg: "bg-orange-500/10" },
  undeaf: { label: "Desensurdeceu", short: "desensurdeceu", icon: <Volume2 size={13} />, color: "text-emerald-400", bg: "bg-emerald-500/10" },
  server_mute: { label: "Mutado pelo server", short: "server mute", icon: <ShieldCheck size={13} />, color: "text-red-400", bg: "bg-red-500/10" },
  server_unmute: { label: "Desmutado pelo server", short: "server unmute", icon: <ShieldCheck size={13} />, color: "text-green-400", bg: "bg-green-500/10" },
  server_deaf: { label: "Ensurdecido pelo server", short: "server deaf", icon: <ShieldCheck size={13} />, color: "text-red-400", bg: "bg-red-500/10" },
  server_undeaf: { label: "Desensurdecido pelo server", short: "server undeaf", icon: <ShieldCheck size={13} />, color: "text-green-400", bg: "bg-green-500/10" },
}

const FILTROS = [
  { id: "all", label: "Tudo" },
  { id: "voice", label: "Voz" },
  { id: "camera", label: "Câmera" },
  { id: "screen", label: "Tela" },
  { id: "mute", label: "Áudio" },
  { id: "server", label: "Server" },
]

function categoria(type: string): string {
  if (["join", "leave", "move"].includes(type)) return "voice"
  if (["camera_on", "camera_off"].includes(type)) return "camera"
  if (["screen_on", "screen_off"].includes(type)) return "screen"
  if (["mute", "unmute", "deaf", "undeaf"].includes(type)) return "mute"
  if (type.startsWith("server_")) return "server"
  return "all"
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  if (h > 0) return `${h}h ${m % 60}m`
  if (m > 0) return `${m}m ${s % 60}s`
  return `${s}s`
}

export default function PaginaMonitoramento() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [users, setUsers] = useState<MonitoredUser[]>([])
  const [activeSessions, setActiveSessions] = useState<CallSession[]>([])
  const [liveEvents, setLiveEvents] = useState<VoiceEvent[]>([])
  const [selectedUser, setSelectedUser] = useState<string | null>(null)
  const [userSessions, setUserSessions] = useState<CallSession[]>([])
  const [loadingSessions, setLoadingSessions] = useState(false)
  const [connectedTokens, setConnectedTokens] = useState(0)
  const [totalTokens, setTotalTokens] = useState(0)
  const [busca, setBusca] = useState("")
  const [apenasOnline, setApenasOnline] = useState(false)
  const [filtroTipo, setFiltroTipo] = useState("all")
  const [buscaEvento, setBuscaEvento] = useState("")
  const [pausado, setPausado] = useState(false)
  const [pendencias, setPendencias] = useState(0)
  const feedRef = useRef<HTMLDivElement>(null)
  const pausadoRef = useRef(false)
  const bufferRef = useRef<VoiceEvent[]>([])

  const fetchData = useCallback(async (silencioso = false) => {
    if (silencioso) setRefreshing(true)
    try {
      const res = await api.getMonitoringStatus()
      const data = res.data as any
      setUsers(data.users || [])
      setActiveSessions(data.activeSessions || [])
      setConnectedTokens(data.connectedTokens || 0)
      setTotalTokens(data.totalTokens || 0)
    } catch {
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  useWSEvent<VoiceEvent>("monitoring:voice_event", (event) => {
    if (pausadoRef.current) {
      bufferRef.current = [event, ...bufferRef.current].slice(0, 500)
      setPendencias((v) => v + 1)
    } else {
      setLiveEvents(prev => [event, ...prev].slice(0, 500))
    }

    setUsers(prev => prev.map(u => {
      if (u.userId !== event.userId) return u
      if (event.type === "join" || event.type === "move") {
        return {
          ...u,
          isOnline: true,
          lastSeen: event.timestamp,
          currentVoiceChannel: {
            channelId: event.channelId,
            channelName: event.channelName,
            guildId: event.guildId,
            guildName: event.guildName,
            guildIcon: event.guildIcon,
          },
        }
      }
      if (event.type === "leave") {
        return { ...u, isOnline: false, lastSeen: event.timestamp, currentVoiceChannel: null }
      }
      return u
    }))
  })

  useWSEvent<CallSession>("monitoring:session_start", (session) => {
    setActiveSessions(prev => [...prev.filter(s => s.id !== session.id), session])
  })

  useWSEvent<CallSession>("monitoring:session_end", (session) => {
    setActiveSessions(prev => prev.filter(s => s.id !== session.id))
    if (selectedUser === session.userId) {
      loadUserSessions(session.userId)
    }
  })

  const loadUserSessions = async (userId: string) => {
    setLoadingSessions(true)
    try {
      const res = await api.getUserSessions(userId, 30)
      setUserSessions((res.data || []) as CallSession[])
    } catch {
      setUserSessions([])
    } finally {
      setLoadingSessions(false)
    }
  }

  const handleSelectUser = (userId: string) => {
    if (selectedUser === userId) {
      setSelectedUser(null)
      setUserSessions([])
    } else {
      setSelectedUser(userId)
      loadUserSessions(userId)
    }
  }

  const togglePausa = () => {
    if (pausadoRef.current) {
      pausadoRef.current = false
      setPausado(false)
      if (bufferRef.current.length > 0) {
        const lote = bufferRef.current
        bufferRef.current = []
        setLiveEvents(prev => [...lote, ...prev].slice(0, 500))
      }
      setPendencias(0)
    } else {
      pausadoRef.current = true
      setPausado(true)
    }
  }

  const limparFeed = () => {
    setLiveEvents([])
    bufferRef.current = []
    setPendencias(0)
  }

  const exportarEventos = () => {
    if (liveEvents.length === 0) return
    const blob = new Blob([JSON.stringify(liveEvents, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `monitoramento-eventos-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  // tick por segundo para os cronômetros de sessão e métricas
  const [tick, forceUpdate] = useState(0)
  useEffect(() => {
    const int = setInterval(() => forceUpdate(v => v + 1), 1000)
    return () => clearInterval(int)
  }, [])

  const onlineUsers = users.filter(u => u.isOnline)
  const eventosFiltrados = useMemo(() => {
    const q = buscaEvento.trim().toLowerCase()
    return liveEvents.filter((e) => {
      if (filtroTipo !== "all" && categoria(e.type) !== filtroTipo) return false
      if (!q) return true
      return `${e.username} ${e.globalName || ""} ${e.channelName} ${e.guildName}`.toLowerCase().includes(q)
    })
  }, [liveEvents, filtroTipo, buscaEvento])

  const eventosPorMinuto = liveEvents.filter(
    (e) => Date.now() - new Date(e.timestamp).getTime() < 60_000,
  ).length

  const sparkline = useMemo(() => {
    const agora = Date.now()
    const buckets = new Array(12).fill(0)
    for (const e of liveEvents) {
      const idade = agora - new Date(e.timestamp).getTime()
      if (idade < 0 || idade > 60_000) continue
      const idx = 11 - Math.floor(idade / 5_000)
      if (idx >= 0 && idx < 12) buckets[idx] += 1
    }
    return buckets
  }, [liveEvents, tick])

  const usuariosFiltrados = users.filter((u) => {
    if (apenasOnline && !u.isOnline) return false
    const q = busca.trim().toLowerCase()
    if (!q) return true
    return `${u.username} ${u.globalName || ""} ${u.userId}`.toLowerCase().includes(q)
  })

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-1">
      <PageHero
        icon={<Radio size={22} />}
        eyebrow="OSINT em tempo real"
        title="Monitoramento ao Vivo"
        description="Acompanhe presença, entradas e saídas de call, câmera, tela, mute e sessões dos perfis monitorados."
        badge={
          <span className="flex items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-emerald-300">
            <LiveDot /> online
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-lg border border-border/40 bg-background/40 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              <Users size={11} className="text-emerald-400" />
              {connectedTokens}/{totalTokens} contas
            </div>
            <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => fetchData(true)} disabled={refreshing}>
              <RefreshCw size={13} className={cn("mr-1.5", refreshing && "animate-spin")} /> Atualizar
            </Button>
            <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => navigate("/monitoramento/config")}>
              <Settings size={13} className="mr-1.5" /> Configurar
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <StatTile icon={<Users size={11} />} label="Perfis" value={users.length} sub={`${onlineUsers.length} online agora`} tone="sky" />
        <StatTile icon={<Phone size={11} />} label="Em call" value={activeSessions.length} sub="sessões ativas" tone={activeSessions.length ? "emerald" : "default"} />
        <StatTile icon={<Activity size={11} />} label="Eventos / min" value={eventosPorMinuto} sub={`${liveEvents.length} no feed`} tone="primary" />
        <StatTile icon={<Wifi size={11} />} label="Contas ligadas" value={`${connectedTokens}/${totalTokens}`} sub="monitorando" tone={connectedTokens > 0 ? "emerald" : "amber"} />
        <StatTile icon={<Signal size={11} />} label="Feed" value={pausado ? "Pausado" : "Ao vivo"} sub={pausado ? `${pendencias} na fila` : "tempo real"} tone={pausado ? "amber" : "emerald"} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
        <aside className="space-y-4">
          <SectionCard
            title={`Perfis (${usuariosFiltrados.length})`}
            icon={<Eye size={13} />}
            hint={`${onlineUsers.length}/${users.length} ativos`}
            action={
              <button
                onClick={() => setApenasOnline(v => !v)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider transition-colors",
                  apenasOnline
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-border/40 text-muted-foreground hover:text-foreground",
                )}
              >
                só online
              </button>
            }
          >
            <div className="relative mb-3">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar perfil, @ ou ID"
                className="h-9 rounded-lg bg-background/50 pl-8 text-xs"
              />
              {busca && (
                <button onClick={() => setBusca("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X size={12} />
                </button>
              )}
            </div>

            {users.length === 0 ? (
              <EmptyState
                icon={<Eye size={20} />}
                title="Nenhum perfil acompanhado"
                description="Adicione perfis na configuração do OSINT para começar a receber eventos."
                action={<Button variant="outline" size="sm" onClick={() => navigate("/monitoramento/config")}><Settings size={13} className="mr-1.5" /> Configurar OSINT</Button>}
              />
            ) : usuariosFiltrados.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Nenhum perfil corresponde à busca.</p>
            ) : (
              <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1 scroll-thin">
                {usuariosFiltrados.map((user) => {
                  const active = activeSessions.find(s => s.userId === user.userId && s.active)
                  const isSelected = selectedUser === user.userId
                  return (
                    <div key={user.id} className="flex items-center gap-1">
                      <button
                        onClick={() => handleSelectUser(user.userId)}
                        className={cn(
                          "flex flex-1 items-center gap-3 rounded-lg border px-2.5 py-2 text-left transition-colors",
                          isSelected
                            ? "border-primary/25 bg-primary/10"
                            : "border-transparent hover:border-border/30 hover:bg-secondary/40",
                        )}
                      >
                        <div className="relative shrink-0">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={user.avatarUrl} />
                            <AvatarFallback className="text-xs">{user.username?.[0]?.toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <span className={cn(
                            "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card",
                            user.isOnline ? "bg-emerald-500 shadow-[0_0_6px_rgba(52,211,153,0.8)]" : "bg-zinc-600",
                          )} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold">{user.globalName || user.username}</p>
                          {active ? (
                            <p className="flex items-center gap-1 truncate text-[10px] text-emerald-400">
                              <LiveDot className="h-1.5 w-1.5" /> #{active.channelName}
                            </p>
                          ) : user.lastSeen ? (
                            <p className="truncate text-[10px] text-muted-foreground">visto {formatTime(user.lastSeen)}</p>
                          ) : (
                            <p className="truncate text-[10px] text-muted-foreground">aguardando...</p>
                          )}
                        </div>
                        <ChevronRight size={13} className={cn("shrink-0 text-muted-foreground/50 transition-transform", isSelected && "rotate-90 text-primary")} />
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => navigate(`/monitoramento/u/${user.userId}`)}
                        title="Ver detalhes completos"
                      >
                        <Eye size={12} />
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard title={`Sessões ativas (${activeSessions.length})`} icon={<Radio size={13} />} hint="em call agora">
            {activeSessions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/30 bg-background/20 px-3 py-6 text-center">
                <PhoneOff size={18} className="mx-auto mb-1.5 text-muted-foreground/40" />
                <p className="text-[11px] text-muted-foreground">Nenhuma sessão de call ativa.</p>
              </div>
            ) : (
              <div className="max-h-[280px] space-y-1.5 overflow-y-auto pr-1 scroll-thin">
                {activeSessions.map((session) => (
                  <div key={session.id} className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
                    <div className="flex items-center gap-2">
                      {session.guildIcon ? (
                        <img src={session.guildIcon} alt="" className="h-4 w-4 rounded-full" />
                      ) : (
                        <div className="flex h-4 w-4 items-center justify-center rounded-full bg-zinc-700 text-[7px]">S</div>
                      )}
                      <span className="truncate text-[11px] font-semibold">{session.guildName}</span>
                      <span className="ml-auto shrink-0 font-mono text-[10px] text-emerald-400">
                        {formatDuration(Date.now() - new Date(session.startedAt).getTime())}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                      <span className="truncate">#{session.channelName} · {session.username}</span>
                      {session.participants.length > 0 && (
                        <span className="flex shrink-0 items-center gap-1"><Users size={9} /> {session.participants.filter(p => !p.leftAt).length}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </aside>

        <main className="min-w-0">
          {selectedUser ? (
            <SelectedUserView
              userId={selectedUser}
              users={users}
              activeSessions={activeSessions}
              userSessions={userSessions}
              loadingSessions={loadingSessions}
              liveEvents={liveEvents}
              onClose={() => { setSelectedUser(null); setUserSessions([]) }}
            />
          ) : (
            <SectionCard
              padded={false}
              className="overflow-hidden"
              title={`Telemetria em tempo real (${eventosFiltrados.length})`}
              icon={<Activity size={13} />}
              hint={pausado ? "feed pausado" : "ao vivo"}
              action={
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button variant="ghost" size="sm" className="h-7 rounded-md px-2 text-[10px]" onClick={togglePausa}>
                    {pausado ? <><Play size={11} className="mr-1" /> Retomar{pendencias > 0 ? ` (${pendencias})` : ""}</> : <><Pause size={11} className="mr-1" /> Pausar</>}
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 rounded-md px-2 text-[10px]" onClick={exportarEventos} disabled={liveEvents.length === 0}>
                    <Download size={11} className="mr-1" /> Exportar
                  </Button>
                  <Button variant="ghost" size="sm" className="h-7 rounded-md px-2 text-[10px] hover:text-red-400" onClick={limparFeed} disabled={liveEvents.length === 0}>
                    <Trash2 size={11} className="mr-1" /> Limpar
                  </Button>
                </div>
              }
              bodyClassName="border-t border-border/30"
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-border/30 bg-background/20 px-4 py-2.5">
                <div className="flex flex-wrap gap-1">
                  {FILTROS.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setFiltroTipo(f.id)}
                      className={cn(
                        "rounded-md px-2 py-1 text-[10px] font-bold transition-colors",
                        filtroTipo === f.id
                          ? "bg-primary/15 text-primary ring-1 ring-primary/25"
                          : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="relative ml-auto min-w-[150px] flex-1 sm:max-w-[220px]">
                  <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    value={buscaEvento}
                    onChange={(e) => setBuscaEvento(e.target.value)}
                    placeholder="filtrar por usuário ou servidor"
                    className="h-7 w-full rounded-md border border-border/30 bg-background/50 pl-7 pr-2 text-[10px] outline-none placeholder:text-muted-foreground/50 focus:border-primary/40"
                  />
                </div>
                <div className="hidden items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-muted-foreground/60 sm:flex">
                  <Sparkline values={sparkline} className="h-6 w-20" /> 60s
                </div>
              </div>

              <div ref={feedRef} className="h-[520px] overflow-y-auto p-2 scroll-thin">
                {eventosFiltrados.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <Signal size={44} className="mb-3 text-muted-foreground/15" />
                    <p className="text-sm font-semibold text-foreground/80">
                      {liveEvents.length === 0 ? "Aguardando eventos..." : "Nenhum evento com esse filtro"}
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                      {liveEvents.length === 0
                        ? "Eventos autorizados dos perfis acompanhados aparecem aqui em tempo real."
                        : "Troque o filtro de categoria ou limpe a busca."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {eventosFiltrados.map((event) => <EventRow key={event.id} event={event} />)}
                  </div>
                )}
              </div>

              {pausado && (
                <div className="flex items-center justify-between gap-2 border-t border-amber-500/20 bg-amber-500/10 px-4 py-2 text-[10px] text-amber-300">
                  <span className="flex items-center gap-2"><Pause size={11} /> Feed pausado — eventos continuam chegando na fila.</span>
                  <button onClick={togglePausa} className="font-bold underline underline-offset-2">retomar</button>
                </div>
              )}
            </SectionCard>
          )}
        </main>
      </div>
    </div>
  )
}

function EventRow({ event }: { event: VoiceEvent }) {
  const meta = EVENT_META[event.type] || {
    label: event.type,
    short: event.type,
    icon: <Activity size={13} />,
    color: "text-zinc-400",
    bg: "bg-zinc-500/10",
  }

  return (
    <div className="group flex items-start gap-3 rounded-xl border border-transparent px-3 py-2 transition-colors hover:border-border/30 hover:bg-secondary/30">
      <div className="relative shrink-0">
        <Avatar className="h-8 w-8">
          <AvatarImage src={event.avatarUrl || undefined} />
          <AvatarFallback className="text-[10px]">{(event.globalName || event.username || "?")[0]?.toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className={cn("absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-card", meta.bg, meta.color)}>
          {meta.icon}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs leading-snug">
          <span className="font-bold text-foreground/95">{event.globalName || event.username}</span>{" "}
          <span className={meta.color}>{meta.label.toLowerCase()}</span>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 truncate text-[10px] text-muted-foreground">
          {event.guildIcon && <img src={event.guildIcon} alt="" className="h-3 w-3 rounded-full" />}
          <span className="truncate">{event.guildName}</span>
          {event.channelName && <span className="font-mono text-primary/70">#{event.channelName}</span>}
        </p>
      </div>
      <span className="shrink-0 pt-0.5 font-mono text-[10px] text-muted-foreground/80">
        {formatTime(event.timestamp)}
      </span>
    </div>
  )
}

function SelectedUserView({
  userId,
  users,
  activeSessions,
  userSessions,
  loadingSessions,
  liveEvents,
  onClose,
}: {
  userId: string
  users: MonitoredUser[]
  activeSessions: CallSession[]
  userSessions: CallSession[]
  loadingSessions: boolean
  liveEvents: VoiceEvent[]
  onClose: () => void
}) {
  const navigate = useNavigate()
  const user = users.find(u => u.userId === userId)
  const activeSession = activeSessions.find(s => s.userId === userId && s.active)
  const userEvents = liveEvents.filter(e => e.userId === userId)
  const [busca, setBusca] = useState("")

  if (!user) return null

  const eventos = userEvents.filter((e) => {
    const q = busca.trim().toLowerCase()
    if (!q) return true
    return `${EVENT_META[e.type]?.label || e.type} ${e.guildName} ${e.channelName}`.toLowerCase().includes(q)
  })

  const totalCallTime = userSessions.reduce(
    (acc, s) => acc + (s.totalDuration || (s.active ? Date.now() - new Date(s.startedAt).getTime() : 0)),
    0,
  )

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <section className="relative overflow-hidden rounded-2xl border border-border/40 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--primary)_12%,transparent),transparent_60%)] p-5">
        <div className="pointer-events-none absolute -right-16 -top-20 h-44 w-44 rounded-full bg-primary/15 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-4">
          <div className="relative">
            <Avatar className="h-14 w-14 ring-2 ring-primary/20 ring-offset-2 ring-offset-card">
              <AvatarImage src={user.avatarUrl} />
              <AvatarFallback className="text-lg">{user.username?.[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className={cn(
              "absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full border-2 border-card",
              user.isOnline ? "bg-emerald-500 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-zinc-600",
            )} />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-black tracking-tight">{user.globalName || user.username}</h2>
            <p className="font-mono text-[10px] text-muted-foreground">{user.userId}</p>
            {activeSession ? (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-400">
                <LiveDot className="h-1.5 w-1.5" /> #{activeSession.channelName} · {activeSession.guildName}
                <span className="font-mono text-emerald-400/70">
                  {formatDuration(Date.now() - new Date(activeSession.startedAt).getTime())}
                </span>
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {user.lastSeen ? `Visto por último às ${formatTime(user.lastSeen)}` : "Sem atividade recente"}
              </p>
            )}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="h-8 rounded-lg" onClick={() => navigate(`/osint?userId=${user.userId}`)}>
              <UserSearch size={12} className="mr-1.5" /> Dossiê
            </Button>
            <Button variant="outline" size="sm" className="h-8 rounded-lg" onClick={() => navigate(`/monitoramento/u/${user.userId}`)}>
              <ExternalLink size={12} className="mr-1.5" /> Detalhes
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} title="Fechar painel">
              <X size={14} />
            </Button>
          </div>
        </div>

        <div className="relative mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <StatTile icon={<Activity size={11} />} label="Eventos" value={userEvents.length} sub="nesta sessão de app" tone="primary" />
          <StatTile icon={<History size={11} />} label="Sessões" value={userSessions.length} sub="calls registradas" tone="sky" />
          <StatTile icon={<Clock size={11} />} label="Tempo em call" value={formatDuration(totalCallTime)} sub="histórico carregado" tone="emerald" />
          <StatTile icon={<Radio size={11} />} label="Agora" value={activeSession ? "Em call" : user.isOnline ? "Online" : "Offline"} sub={activeSession ? `#${activeSession.channelName}` : "sem call"} tone={activeSession ? "emerald" : user.isOnline ? "sky" : "default"} />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <SectionCard
          title="Eventos recentes"
          icon={<Activity size={13} />}
          hint={`${eventos.length}`}
          action={
            <div className="relative w-40">
              <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="filtrar"
                className="h-7 w-full rounded-md border border-border/30 bg-background/50 pl-7 pr-2 text-[10px] outline-none placeholder:text-muted-foreground/50 focus:border-primary/40"
              />
            </div>
          }
          bodyClassName="border-t border-border/30 pt-2"
          padded={false}
        >
          <div className="max-h-[360px] overflow-y-auto p-2 scroll-thin">
            {eventos.length === 0 ? (
              <EmptyState icon={<Signal size={18} />} title="Nenhum evento" description="Os eventos deste perfil aparecem aqui em tempo real." className="border-0 bg-transparent py-8" />
            ) : (
              <div className="space-y-0.5">
                {eventos.map((event) => <EventRow key={event.id} event={event} />)}
              </div>
            )}
          </div>
        </SectionCard>

        <SectionCard
          title="Histórico de calls"
          icon={<History size={13} />}
          hint={`${userSessions.length}`}
          padded={false}
          bodyClassName="border-t border-border/30"
        >
          <div className="max-h-[360px] overflow-y-auto p-2 scroll-thin">
            {loadingSessions ? (
              <div className="flex h-24 items-center justify-center">
                <Loader2 size={18} className="animate-spin text-muted-foreground" />
              </div>
            ) : userSessions.length === 0 ? (
              <EmptyState icon={<History size={18} />} title="Nenhuma sessão" description="Ainda não há calls registradas para este perfil." className="border-0 bg-transparent py-8" />
            ) : (
              <div className="space-y-1.5">
                {userSessions.map((session) => (
                  <button
                    key={session.id}
                    onClick={() => navigate(`/monitoramento/sessao?userId=${session.userId}&sessionId=${session.id}`)}
                    className="w-full rounded-lg border border-border/40 bg-card/50 px-3 py-2.5 text-left transition-colors hover:border-primary/25 hover:bg-secondary/40"
                  >
                    <div className="mb-1 flex items-center gap-2">
                      {session.guildIcon ? (
                        <img src={session.guildIcon} alt="" className="h-4 w-4 rounded-full" />
                      ) : (
                        <div className="flex h-4 w-4 items-center justify-center rounded-full bg-zinc-700 text-[7px]">S</div>
                      )}
                      <span className="truncate text-[11px] font-semibold">{session.guildName}</span>
                      {session.active && <LiveDot className="ml-auto h-1.5 w-1.5 text-emerald-400" />}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span className="truncate">#{session.channelName}</span>
                      <span className="shrink-0 font-mono">
                        {formatDuration(session.totalDuration || (session.active ? Date.now() - new Date(session.startedAt).getTime() : 0))}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>{formatTime(session.startedAt)}{session.endedAt ? ` → ${formatTime(session.endedAt)}` : ""}</span>
                      <span className="flex items-center gap-1">
                        <Users size={8} /> {session.participants.length}
                        <span className="mx-0.5">•</span>
                        <Activity size={8} /> {session.events.length}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  )
}
