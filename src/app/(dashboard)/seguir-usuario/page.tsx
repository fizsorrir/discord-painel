'use client'

import { useState, useEffect, useRef } from "react"
import { useSearchParams } from "react-router-dom"
import {
  UserSearch, Loader2, CheckCircle2, AlertTriangle, StopCircle, MicOff, VolumeX,
  Radio, Clock, Hash, Activity, Users, ArrowLeft, Zap,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { useTokens } from "@/hooks/use-tokens"
import { useWSEvent } from "@/hooks/use-websocket"
import { api } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import type { WSToolProgress, WSToolCompleted, WSToolError } from "@/types/websocket"

type Phase = "idle" | "running" | "completed" | "error"

function formatElapsed(ms: number) {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function Metric({ icon, label, value, accent }: { icon: React.ReactNode; label: string; value: React.ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border border-border/50 bg-background/30 p-3.5">
      <div className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.16em] text-muted-foreground">
        {icon}<span>{label}</span>
      </div>
      <p className={cn("mt-1.5 truncate text-lg font-black tabular-nums", accent || "text-foreground")}>{value}</p>
    </div>
  )
}

export default function PaginaSeguirUsuario() {
  const { activeToken } = useTokens()
  const [searchParams] = useSearchParams()
  const [userId, setUserId] = useState(searchParams.get("userId") || "")
  const [selfMute, setSelfMute] = useState(true)
  const [selfDeaf, setSelfDeaf] = useState(true)
  const [starting, setStarting] = useState(false)
  const [phase, setPhase] = useState<Phase>("idle")
  const [error, setError] = useState("")
  const [taskId, setTaskId] = useState<string | null>(null)
  const [status, setStatus] = useState("")
  const [targetUser, setTargetUser] = useState<{ username: string; avatarUrl: string | null } | null>(null)
  const [followCount, setFollowCount] = useState(0)
  const [channelName, setChannelName] = useState("")
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useWSEvent<WSToolProgress>("tool:progress", (data) => {
    if (data.taskId !== taskId) return
    setStatus(data.message)
    if (typeof data.progress === 'number' && data.progress >= 0) setFollowCount(data.progress)
    const match = data.message?.match(/#([^\s(]+)/)
    if (match?.[1]) setChannelName(match[1])
  })

  useWSEvent<WSToolCompleted>("tool:completed", (data) => {
    if (data.taskId !== taskId) return
    setPhase("completed")
  })

  useWSEvent<WSToolError>("tool:error", (data) => {
    if (data.taskId !== taskId) return
    setError((data as any).error || "Erro desconhecido")
    setPhase("error")
  })

  useEffect(() => {
    if (phase !== 'running' || !startedAt) {
      if (tickRef.current) clearInterval(tickRef.current)
      return
    }
    tickRef.current = setInterval(() => setElapsed(Date.now() - startedAt), 1000)
    return () => {
      if (tickRef.current) clearInterval(tickRef.current)
    }
  }, [phase, startedAt])

  useEffect(() => {
    api.getTasks().then(res => {
      const tasks = ((res as any).data || []) as any[]
      const running = tasks.find((t: any) =>
        (t.status === 'running' || t.status === 'paused') &&
        t.tool === 'call-utils' &&
        t.config?.subAction === 'follow-user'
      )
      if (running) {
        setTaskId(running.id)
        setTargetUser({
          username: running.config?.username || 'Usuário',
          avatarUrl: running.config?.avatarUrl || null
        })
        setSelfMute(!!running.config?.selfMute)
        setSelfDeaf(!!running.config?.selfDeaf)
        setFollowCount(Number(running.config?.followCount) || Number(running.progress) || 0)
        setChannelName(running.config?.channelName || '')
        const created = running.startedAt || running.createdAt
        setStartedAt(created ? new Date(created).getTime() : Date.now())
        if (running.results?.length > 0) {
          setStatus(running.results[running.results.length - 1].message)
        } else {
          setStatus(`Seguindo ${running.config?.username}`)
        }
        setPhase('running')
      }
    }).catch(() => {})
  }, [])

  const handleStart = async () => {
    const normalizedUserId = userId.trim()
    if (!activeToken || !/^\d{15,21}$/.test(normalizedUserId)) {
      setError('Informe um ID numérico válido de 15 a 21 dígitos.')
      setPhase('error')
      return
    }
    setStarting(true)
    setError("")
    try {
      const res = await api.runTool("call-utils", {
        tokenId: activeToken.id,
        action: "follow-user",
        userIds: [normalizedUserId],
        selfMute,
        selfDeaf,
      })
      const data = res.data as { taskId: string; username: string; avatarUrl: string | null; followCount?: number }
      setTaskId(data.taskId)
      setTargetUser({ username: data.username, avatarUrl: data.avatarUrl })
      setFollowCount(data.followCount ?? 0)
      setStartedAt(Date.now())
      setElapsed(0)
      setStatus(`Seguindo ${data.username}`)
      setPhase("running")
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro")
      setPhase("error")
    } finally {
      setStarting(false)
    }
  }

  const handleStop = async () => {
    if (!taskId) return
    try {
      await api.delete(`/tools/call-utils/${taskId}`)
      setPhase("completed")
    } catch {}
  }

  const toggleMute = async (val: boolean) => {
    if (!taskId) return
    setSelfMute(val)
    try {
      await api.patch(`/tools/call-utils/${taskId}/mute`, { mute: val })
    } catch {}
  }

  const toggleDeaf = async (val: boolean) => {
    if (!taskId) return
    setSelfDeaf(val)
    try {
      await api.patch(`/tools/call-utils/${taskId}/deaf`, { deaf: val })
    } catch {}
  }

  const handleReset = () => {
    setPhase("idle")
    setError("")
    setTaskId(null)
    setStatus("")
    setTargetUser(null)
    setFollowCount(0)
    setChannelName("")
    setStartedAt(null)
    setElapsed(0)
  }

  if (phase === "idle") {
    return (
      <div className="mx-auto max-w-5xl space-y-5 p-1">
        <div className="premium-card relative overflow-hidden p-6">
          <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-primary/15 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10">
                <UserSearch size={22} className="text-primary" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-black tracking-tight">Seguir Usuário</h2>
                  <span className="rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-primary">call</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Entra e permanece no mesmo canal de voz do alvo, com reconexão automática.</p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              <span className="flex items-center gap-1.5 rounded-lg border border-border/50 bg-background/40 px-2.5 py-1.5"><Activity size={12} className="text-emerald-400" /> tempo real</span>
              <span className="flex items-center gap-1.5 rounded-lg border border-border/50 bg-background/40 px-2.5 py-1.5"><Zap size={12} className="text-primary" /> auto-rejoin</span>
            </div>
          </div>
        </div>

        {!activeToken && (
          <div className="flex items-center gap-3 rounded-xl border border-yellow-500/25 bg-yellow-500/10 px-5 py-4">
            <AlertTriangle size={18} className="shrink-0 text-yellow-400" />
            <span className="text-sm text-yellow-300">Conecte uma conta primeiro</span>
          </div>
        )}

        <div className="premium-card p-6">
          <div className="space-y-5">
            <div className="space-y-2">
              <label className="premium-label">ID do usuário alvo</label>
              <Input
                placeholder="Cole o ID do usuário aqui"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleStart()}
                className="h-12 rounded-xl border-border/50 bg-background/50 font-mono text-sm"
                disabled={!activeToken}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-xl border border-border/50 bg-background/30 px-4 py-3">
                <div className="flex items-center gap-3">
                  <MicOff size={16} className="text-muted-foreground" />
                  <span className="text-sm font-medium">Mutar ao entrar</span>
                </div>
                <Switch checked={selfMute} onCheckedChange={setSelfMute} disabled={!activeToken} />
              </div>
              <div className="flex items-center justify-between rounded-xl border border-border/50 bg-background/30 px-4 py-3">
                <div className="flex items-center gap-3">
                  <VolumeX size={16} className="text-muted-foreground" />
                  <span className="text-sm font-medium">Surdo ao entrar</span>
                </div>
                <Switch checked={selfDeaf} onCheckedChange={setSelfDeaf} disabled={!activeToken} />
              </div>
            </div>

            <div className="rounded-xl border border-border/40 bg-background/25 px-4 py-3 text-xs text-muted-foreground">
              Use com autorização. O acompanhamento aparece em tempo real e pode ser encerrado a qualquer momento.
            </div>

            <Button
              onClick={handleStart}
              disabled={starting || !activeToken || !userId.trim()}
              className="h-12 w-full rounded-xl font-bold shadow-lg shadow-primary/20 transition-all active:scale-[0.99]"
            >
              {starting ? <Loader2 size={18} className="mr-2 animate-spin" /> : <UserSearch size={18} className="mr-2" />}
              Começar a seguir
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (phase === "running") {
    return (
      <div className="mx-auto max-w-5xl space-y-5 p-1">
        <div className="premium-card overflow-hidden">
          <div className="relative h-28 w-full bg-[linear-gradient(120deg,rgba(255,47,85,0.28),rgba(255,255,255,0.02)_60%,transparent)]">
            <div className="absolute -right-10 -top-16 h-48 w-48 rounded-full bg-primary/20 blur-3xl" />
          </div>
          <div className="relative px-6 pb-6">
            <div className="-mt-10 flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-end gap-4">
                <div className="relative h-20 w-20 overflow-hidden rounded-2xl border-4 border-card bg-background/80 shadow-2xl">
                  {targetUser?.avatarUrl ? (
                    <img src={targetUser.avatarUrl} alt={targetUser.username} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center"><UserSearch size={26} className="text-primary/60" /></div>
                  )}
                </div>
                <div className="pb-1">
                  <h3 className="text-xl font-black tracking-tight">{targetUser?.username || 'Usuário'}</h3>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/60" />
                      <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
                    </span>
                    acompanhando em tempo real
                  </p>
                </div>
              </div>
              <Button onClick={handleStop} variant="outline" size="sm" className="h-9 rounded-lg border-red-500/30 text-red-400 hover:bg-red-500/10 hover:text-red-300">
                <StopCircle size={15} className="mr-1.5" /> Parar
              </Button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric icon={<Users size={11} />} label="Vezes seguido" value={followCount} accent="text-primary" />
              <Metric icon={<Hash size={11} />} label="Canal atual" value={channelName ? `#${channelName}` : '—'} />
              <Metric icon={<Clock size={11} />} label="Tempo ativo" value={formatElapsed(elapsed)} />
              <Metric icon={<Radio size={11} />} label="Mute / Surdo" value={`${selfMute ? 'on' : 'off'} / ${selfDeaf ? 'on' : 'off'}`} />
            </div>

            <div className="mt-4 rounded-xl border border-border/50 bg-background/30 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-black uppercase tracking-[0.18em] text-primary">status</span>
                <span className="h-px flex-1 bg-border/50" />
              </div>
              <p className="mt-1.5 text-sm text-foreground/80">{status}</p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                onClick={() => toggleMute(!selfMute)}
                className={cn(
                  "flex items-center justify-center gap-2.5 rounded-xl border p-3.5 text-sm font-semibold transition-all",
                  selfMute
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border/50 bg-background/30 text-muted-foreground hover:bg-background/60"
                )}
              >
                <MicOff size={17} /> {selfMute ? 'Mutado' : 'Desmutado'}
              </button>
              <button
                onClick={() => toggleDeaf(!selfDeaf)}
                className={cn(
                  "flex items-center justify-center gap-2.5 rounded-xl border p-3.5 text-sm font-semibold transition-all",
                  selfDeaf
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border/50 bg-background/30 text-muted-foreground hover:bg-background/60"
                )}
              >
                <VolumeX size={17} /> {selfDeaf ? 'Surdo' : 'Ouvindo'}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (phase === "completed") {
    return (
      <div className="mx-auto max-w-3xl space-y-5 p-1">
        <div className="premium-card p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10">
            <CheckCircle2 size={26} className="text-emerald-400" />
          </div>
          <h3 className="text-lg font-bold text-foreground">Acompanhamento encerrado</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {followCount > 0 ? `O alvo foi seguido ${followCount} ${followCount === 1 ? 'vez' : 'vezes'} nesta sessão.` : 'O acompanhamento foi encerrado.'}
          </p>
          <Button onClick={handleReset} variant="outline" className="mt-6 h-10 rounded-xl">
            <ArrowLeft size={15} className="mr-2" /> Voltar
          </Button>
        </div>
      </div>
    )
  }

  if (phase === "error") {
    return (
      <div className="mx-auto max-w-3xl space-y-5 p-1">
        <div className="premium-card border-red-500/20 p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-500/15"><AlertTriangle size={22} className="text-red-400" /></div>
            <div className="flex-1">
              <h3 className="text-base font-bold text-red-300">Erro</h3>
              <p className="text-sm text-muted-foreground">{error}</p>
            </div>
            <Button onClick={handleReset} variant="outline" className="h-10 rounded-xl">Tentar novamente</Button>
          </div>
        </div>
      </div>
    )
  }

  return null
}
