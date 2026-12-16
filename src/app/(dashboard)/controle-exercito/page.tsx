'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Users, Zap, Loader2, MessageSquare, PhoneCall, Settings, Plus, Shield,
  CheckCheck, Copy, LogIn, LogOut, AlertTriangle, CheckCircle2, AlertCircle, X,
  RefreshCw, Power, Activity, Radio, Crown, Trash2, ArrowRightLeft, Sparkles,
  ShieldCheck, ShieldAlert, Gauge, PauseCircle, Snowflake,
  Mic, Square, Volume2, Music, FileAudio, Play, CheckSquare, ListChecks,
  Headphones, Signal, Eye, EyeOff, KeyRound,
} from 'lucide-react'
import { api } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { useTokens } from '@/hooks/use-tokens'
import { TempMailPanel } from '@/components/temp-mail-panel'

interface AccountStatus {
  tokenId: string
  username: string
  connected: boolean
  status: string
  activity: any
  guilds: number
  ping: number
  valid?: boolean
  risk?: number
  actionsLastHour?: number
  cooldownMs?: number
  rateLimits?: number
  voiceChannelId?: string | null
  playing?: boolean
}

interface PoolEntryStatus {
  tokenId: string
  username: string | null
  id: string | null
  ready: boolean
  ping: number
  guilds: number
  voiceChannelId: string | null
  voiceStatus?: number | null
  playing: boolean
  lastError: string | null
}

interface RecordingItem {
  name: string
  path: string
  size: number
  createdAt: string
}

interface ScopedAccount {
  id: string
  scope: string
  label: string
  username: string | null
  globalName: string | null
  userId: string | null
  avatarUrl: string | null
  tokenMask: string
  addedAt: string
}

interface ActionResult {
  type: 'success' | 'error' | 'info'
  message: string
  timestamp: number
}

const STATUS_COLORS: Record<string, string> = {
  online: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
  idle: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
  dnd: 'text-red-300 bg-red-500/10 border-red-500/25',
  offline: 'text-zinc-300 bg-zinc-500/10 border-zinc-500/25',
  invisible: 'text-zinc-300 bg-zinc-500/10 border-zinc-500/25',
}

const VOICE_STATUS_LABEL: Record<number, string> = {
  0: 'conectado',
  1: 'conectando',
  2: 'autenticando',
  3: 'reconectando',
  4: 'desconectado',
}

type Tab = 'accounts' | 'sync' | 'mass' | 'voice' | 'pool'
type AudioKind = 'noise' | 'recording' | 'url' | 'file'

export default function ControleExercitoPage() {
  const { tokens, activeTokenId, checkToken, refetch } = useTokens()
  const [accounts, setAccounts] = useState<AccountStatus[]>([])
  const [pool, setPool] = useState<PoolEntryStatus[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [executing, setExecuting] = useState(false)
  const [activeTab, setActiveTab] = useState<Tab>('accounts')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [actionResult, setActionResult] = useState<ActionResult | null>(null)
  const [safety, setSafety] = useState<any>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const [inviteCode, setInviteCode] = useState('')
  const [textChannelId, setTextChannelId] = useState('')
  const [voiceChannelId, setVoiceChannelId] = useState('')
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState<string>('online')
  const [activityName, setActivityName] = useState('')
  const [activityType, setActivityType] = useState('PLAYING')

  const [audioKind, setAudioKind] = useState<AudioKind>('noise')
  const [audioVolume, setAudioVolume] = useState(1.5)
  const [audioUrl, setAudioUrl] = useState('')
  const [audioPath, setAudioPath] = useState('')
  const [recordings, setRecordings] = useState<RecordingItem[]>([])
  const [selectedRecording, setSelectedRecording] = useState('')
  const [recording, setRecording] = useState(false)
  const [recordSeconds, setRecordSeconds] = useState(0)

  const [scopedAccounts, setScopedAccounts] = useState<ScopedAccount[]>([])
  const [scopedToken, setScopedToken] = useState('')
  const [scopedLabel, setScopedLabel] = useState('')
  const [addingScoped, setAddingScoped] = useState(false)
  const [showScopedToken, setShowScopedToken] = useState(false)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const showResult = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setActionResult({ type, message, timestamp: Date.now() })
    setTimeout(() => setActionResult(null), 4500)
  }, [])

  const loadPool = useCallback(async () => {
    try {
      const res: any = await api.voiceStatus()
      setPool((res?.data?.pool || []) as PoolEntryStatus[])
    } catch {
      // silencioso
    }
  }, [])

  const loadRecordings = useCallback(async () => {
    try {
      const res: any = await api.voiceRecordings()
      const list = (res?.data || []) as RecordingItem[]
      setRecordings(list)
      setSelectedRecording((prev) => prev || list[0]?.path || '')
    } catch {
      // silencioso
    }
  }, [])

  const loadScopedAccounts = useCallback(async () => {
    try {
      const res: any = await api.voiceScopedAccounts()
      setScopedAccounts((res?.data || []) as ScopedAccount[])
    } catch {
      // silencioso
    }
  }, [])

  const fetchAccounts = useCallback(async () => {
    try {
      const [res, safetyRes] = await Promise.all([
        api.massControlGetStatus(),
        api.safetyStatus().catch(() => null),
      ])
      setAccounts((res.data || []) as AccountStatus[])
      if (safetyRes?.data) setSafety(safetyRes.data)
    } catch {
      // silencioso: o polling não deve inundar a tela de erros
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAccounts()
    loadPool()
    loadRecordings()
    loadScopedAccounts()
    const interval = setInterval(() => {
      fetchAccounts()
      loadPool()
    }, 15000)
    return () => clearInterval(interval)
  }, [fetchAccounts, loadPool, loadRecordings, loadScopedAccounts])

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) =>
      tokens.some((token) => token.id === id) || scopedAccounts.some((account) => account.id === id),
    ))
  }, [tokens, scopedAccounts])

  const run = async (key: string, action: () => Promise<any>, successMessage: string) => {
    setBusy(key)
    try {
      await action()
      showResult('success', successMessage)
      await fetchAccounts()
      await refetch()
    } catch (error: any) {
      showResult('error', error?.message || 'Erro na operação')
    } finally {
      setBusy(null)
    }
  }

  const handleAction = async (action: () => Promise<any>, successMessage: string) => {
    setExecuting(true)
    try {
      await action()
      showResult('success', successMessage)
      await fetchAccounts()
      await loadPool()
    } catch (error: any) {
      showResult('error', error?.message || 'Erro na operação')
    } finally {
      setExecuting(false)
    }
  }

  const runVoice = async (key: string, action: () => Promise<any>, successMessage: string) => {
    setBusy(key)
    try {
      const res: any = await action()
      const results = res?.data?.results as Array<{ success: boolean; error?: string }> | undefined
      if (results?.length) {
        const failed = results.filter((item) => !item.success)
        if (failed.length === results.length) {
          showResult('error', failed[0]?.error ? `Falhou: ${failed[0].error}` : 'Nenhuma conta concluiu a ação')
        } else if (failed.length) {
          showResult('info', `${results.length - failed.length} conta(s) ok, ${failed.length} falharam. ${failed[0]?.error || ''}`)
        } else {
          showResult('success', successMessage)
        }
      } else {
        showResult('success', successMessage)
      }
      await fetchAccounts()
      await loadPool()
    } catch (error: any) {
      showResult('error', error?.message || 'Erro na operação')
    } finally {
      setBusy(null)
    }
  }

  const addScopedAccount = async () => {
    const token = scopedToken.trim()
    if (!token) {
      showResult('error', 'Cole o token da conta que deseja usar só na voz')
      return
    }
    setAddingScoped(true)
    try {
      const res: any = await api.voiceAddScopedAccount(token, scopedLabel.trim() || undefined)
      setScopedAccounts((res?.data || []) as ScopedAccount[])
      setScopedToken('')
      setScopedLabel('')
      showResult('success', 'Conta adicionada apenas para a função de voz')
    } catch (error: any) {
      showResult('error', error?.message || 'Token inválido ou expirado')
    } finally {
      setAddingScoped(false)
    }
  }

  const removeScopedAccount = async (id: string) => {
    try {
      const res: any = await api.voiceRemoveScopedAccount(id)
      setScopedAccounts((res?.data || []) as ScopedAccount[])
      setSelectedIds((prev) => prev.filter((item) => item !== id))
      await loadPool()
      showResult('success', 'Conta removida da função de voz')
    } catch (error: any) {
      showResult('error', error?.message || 'Falha ao remover a conta')
    }
  }

  const toggleAllVoiceTargets = () => {
    setSelectedIds([...tokens.map((token) => token.id), ...scopedAccounts.map((account) => account.id)])
  }

  const copyId = (id: string) => {
    navigator.clipboard.writeText(id)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 1500)
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const selectedTargets = () =>
    selectedIds.length
      ? selectedIds
      : [...tokens.map((token) => token.id), ...scopedAccounts.map((account) => account.id)]

  /** Apenas as contas adicionadas por token (função de voz). */
  const scopedTargets = () => {
    const selectedScoped = selectedIds.filter((id) => scopedAccounts.some((account) => account.id === id))
    return selectedScoped.length ? selectedScoped : scopedAccounts.map((account) => account.id)
  }

  const connectedCount = accounts.filter(a => a.connected).length
  const totalGuilds = accounts.reduce((sum, a) => sum + (a.guilds || 0), 0)

  const rows = tokens.map((token) => {
    const live = accounts.find(a => a.tokenId === token.id)
    const pooled = pool.find(p => p.tokenId === token.id)
    const safetyAccount = (safety?.accounts || []).find((a: any) => a.tokenId === token.id)
    return {
      tokenId: token.id,
      label: token.label,
      username: live?.username || pooled?.username || token.user?.global_name || token.user?.username || token.label,
      avatarUrl: token.avatarUrl,
      status: live?.status || (pooled?.ready ? 'online' : 'offline'),
      connected: !!(live?.connected || pooled?.ready),
      guilds: live?.guilds ?? pooled?.guilds ?? 0,
      ping: live?.ping ?? pooled?.ping ?? 0,
      active: token.id === activeTokenId,
      badges: token.badges || [],
      risk: live?.risk ?? safetyAccount?.risk ?? 0,
      actionsLastHour: live?.actionsLastHour ?? safetyAccount?.actionsLastHour ?? 0,
      cooldownMs: live?.cooldownMs ?? safetyAccount?.cooldownMs ?? 0,
      rateLimits: live?.rateLimits ?? safetyAccount?.rateLimits ?? 0,
      voiceChannelId: pooled?.voiceChannelId || live?.voiceChannelId || null,
      playing: !!pooled?.playing || !!live?.playing,
      lastError: pooled?.lastError || null,
      scoped: false,
    }
  })

  const scopedRows = scopedAccounts.map((account) => {
    const pooled = pool.find((entry) => entry.tokenId === account.id)
    return {
      tokenId: account.id,
      userId: account.userId,
      label: account.label,
      username: account.globalName || account.username || account.label,
      avatarUrl: account.avatarUrl,
      status: pooled?.ready ? 'online' : 'offline',
      connected: !!pooled?.ready,
      guilds: pooled?.guilds ?? 0,
      ping: pooled?.ping ?? 0,
      voiceChannelId: pooled?.voiceChannelId || null,
      playing: !!pooled?.playing,
      lastError: pooled?.lastError || null,
      scoped: true,
    }
  })

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []
      const recorder = new MediaRecorder(stream)
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        if (!blob.size) {
          showResult('error', 'Gravação vazia')
          return
        }
        const reader = new FileReader()
        reader.onloadend = async () => {
          try {
            const res: any = await api.voiceSaveRecording(`voz-${Date.now()}`, String(reader.result))
            const saved = res?.data as RecordingItem | undefined
            if (saved?.path) {
              setSelectedRecording(saved.path)
              setAudioKind('recording')
            }
            showResult('success', 'Gravação salva e pronta para tocar')
            await loadRecordings()
          } catch (error: any) {
            showResult('error', error?.message || 'Falha ao salvar gravação')
          }
        }
        reader.readAsDataURL(blob)
      }
      recorder.start()
      recorderRef.current = recorder
      setRecording(true)
      setRecordSeconds(0)
      timerRef.current = setInterval(() => setRecordSeconds((value) => value + 1), 1000)
    } catch (error: any) {
      showResult('error', error?.message || 'Não foi possível acessar o microfone')
    }
  }

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    recorderRef.current = null
    setRecording(false)
  }

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
  }, [])

  const buildAudioSource = () => {
    const volume = Math.max(0.1, Math.min(3, audioVolume))
    if (audioKind === 'noise') return { kind: 'noise' as const, volume, loop: true }
    if (audioKind === 'recording') {
      if (!selectedRecording) throw new Error('Selecione ou grave um áudio primeiro')
      return { kind: 'recording' as const, path: selectedRecording, volume, loop: true }
    }
    if (audioKind === 'url') {
      if (!audioUrl.trim()) throw new Error('Informe a URL do áudio')
      return { kind: 'url' as const, url: audioUrl.trim(), volume, loop: true }
    }
    if (!audioPath.trim()) throw new Error('Informe o caminho do arquivo de áudio')
    return { kind: 'file' as const, path: audioPath.trim(), volume, loop: true }
  }

  const playAudio = () => {
    let source: any
    try {
      source = buildAudioSource()
    } catch (error: any) {
      showResult('error', error?.message || 'Áudio inválido')
      return
    }
    return runVoice('voice-play', () => api.voicePlay(source, selectedTargets()), 'Áudio tocando nas contas selecionadas')
  }

  const fmtSeconds = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`

  const voiceTargetCount = rows.length + scopedRows.length
  const voiceReadyCount = pool.filter((entry) => entry.voiceChannelId).length

  if (loading && tokens.length === 0) {
    return (
      <div className="flex h-[80vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Carregando contas...</p>
        </div>
      </div>
    )
  }

  const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'accounts', label: 'Contas', icon: <Users size={13} /> },
    { id: 'sync', label: 'Sincronizar', icon: <Settings size={13} /> },
    { id: 'mass', label: 'Ações em Massa', icon: <Zap size={13} /> },
    { id: 'voice', label: 'Voz em Massa', icon: <Mic size={13} /> },
    { id: 'pool', label: 'Contas por Token', icon: <KeyRound size={13} /> },
  ]

  const accountSelector = (
    <div className="premium-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListChecks size={15} className="text-primary" />
          <p className="text-xs font-bold">Contas alvo</p>
          <span className="rounded-md border border-border/40 bg-background/40 px-1.5 py-0.5 text-[9px] font-black text-muted-foreground">
            {selectedIds.length ? `${selectedIds.length} selecionada(s)` : 'todas'}
          </span>
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => toggleAllVoiceTargets()}
            className="rounded-md border border-border/40 bg-background/40 px-2 py-1 text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
          >
            Todas
          </button>
          <button
            onClick={() => setSelectedIds([])}
            className="rounded-md border border-border/40 bg-background/40 px-2 py-1 text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
          >
            Limpar
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[...rows, ...scopedRows].map((row) => {
          const checked = selectedIds.includes(row.tokenId)
          return (
            <button
              key={row.tokenId}
              onClick={() => toggleSelect(row.tokenId)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] font-bold transition-colors',
                checked
                  ? 'border-primary/40 bg-primary/15 text-primary'
                  : 'border-border/40 bg-background/40 text-muted-foreground hover:bg-white/5',
              )}
            >
              <span className={cn('flex h-3.5 w-3.5 items-center justify-center rounded border', checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                {checked && <CheckCheck size={10} />}
              </span>
              <span className="max-w-[140px] truncate">{row.username}</span>
              {row.scoped && (
                <span className="flex items-center gap-0.5 rounded bg-fuchsia-500/15 px-1 py-0.5 text-[8px] font-black uppercase tracking-wider text-fuchsia-300">
                  <Mic size={7} /> voz
                </span>
              )}
              <span className={cn('h-1.5 w-1.5 rounded-full', row.connected ? 'bg-emerald-400' : 'bg-zinc-500')} />
            </button>
          )
        })}
        {rows.length + scopedRows.length === 0 && <p className="text-[11px] text-muted-foreground">Nenhuma conta adicionada.</p>}
      </div>
    </div>
  )

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-1">
      {actionResult && (
        <div className={cn(
          "fixed right-6 top-20 z-50 flex items-center gap-3 rounded-xl border px-5 py-3.5 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-4 duration-300",
          actionResult.type === 'success' ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" :
          actionResult.type === 'error' ? "border-red-500/25 bg-red-500/10 text-red-300" :
          "border-blue-500/25 bg-blue-500/10 text-blue-300"
        )}>
          {actionResult.type === 'success' && <CheckCircle2 size={17} className="shrink-0" />}
          {actionResult.type === 'error' && <AlertTriangle size={17} className="shrink-0" />}
          {actionResult.type === 'info' && <AlertCircle size={17} className="shrink-0" />}
          <span className="text-sm font-semibold">{actionResult.message}</span>
          <button onClick={() => setActionResult(null)} className="ml-1 opacity-70 transition-opacity hover:opacity-100">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Hero + métricas */}
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div className="premium-card relative overflow-hidden p-6">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/15 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
                <Users size={24} />
              </div>
              <div>
                <h2 className="text-xl font-black tracking-tight">Controle de Contas</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Conexão, presença, segurança e operações em massa.</p>
              </div>
            </div>
          </div>
          <div className="relative mt-4 flex flex-wrap items-center gap-2">
            <button
              onClick={() => run('safety-toggle', () => api.updateSettings({ safety: { ...(safety?.settings || {}), enabled: !(safety?.settings?.enabled ?? true) } }), `Modo seguro ${safety?.settings?.enabled ? 'desativado' : 'ativado'}`)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest transition-colors',
                safety?.settings?.enabled !== false
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-border bg-background/40 text-muted-foreground',
              )}
            >
              <ShieldCheck size={12} /> {safety?.settings?.enabled !== false ? 'Modo seguro ON' : 'Modo seguro OFF'}
            </button>
            <button
              onClick={() => run('panic', () => api.safetyPanic(), 'Todas as tarefas foram pausadas')}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300 transition-colors hover:bg-amber-500/20"
            >
              <PauseCircle size={12} /> Pausar tudo
            </button>
            <button
              onClick={() => run('presence', () => api.updateSettings({ safety: { ...(safety?.settings || {}), presenceRotation: !(safety?.settings?.presenceRotation ?? true) } }), 'Rotação de presença atualizada')}
              className={cn(
                'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10px] font-black uppercase tracking-widest transition-colors',
                safety?.settings?.presenceRotation
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'border-border bg-background/40 text-muted-foreground',
              )}
            >
              <Snowflake size={12} /> Presença
            </button>
          </div>
        </div>
        <div className="premium-card flex items-center gap-3 p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400"><Zap size={19} /></div>
          <div>
            <p className="text-xl font-black tabular-nums">{connectedCount}/{rows.length}</p>
            <p className="premium-label">Ativas</p>
          </div>
        </div>
        <div className="premium-card flex items-center gap-3 p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10 text-sky-400"><LogIn size={19} /></div>
          <div>
            <p className="text-xl font-black tabular-nums">{totalGuilds}</p>
            <p className="premium-label">Servidores</p>
          </div>
        </div>
        <div className="premium-card flex items-center gap-3 p-5">
          <div className={cn(
            "flex h-10 w-10 items-center justify-center rounded-xl border",
            (rows.reduce((max, r) => Math.max(max, r.risk), 0) >= 60)
              ? "border-red-500/25 bg-red-500/10 text-red-400"
              : "border-amber-500/25 bg-amber-500/10 text-amber-400",
          )}><Gauge size={19} /></div>
          <div>
            <p className="text-xl font-black tabular-nums">{rows.reduce((max, r) => Math.max(max, r.risk), 0)}%</p>
            <p className="premium-label">Risco máx.</p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex w-fit flex-wrap gap-1.5 rounded-xl border border-border/40 bg-background/40 p-1.5">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[11px] font-bold transition-all",
              activeTab === tab.id
                ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
            )}
          >
            {tab.icon} {tab.label}
          </button>
        ))}
      </div>

      {/* CONTAS */}
      {activeTab === 'accounts' && (
        <div className="space-y-4 animate-in fade-in duration-300">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.length === 0 && (
            <div className="premium-card col-span-full flex flex-col items-center justify-center gap-2 p-12 text-center">
              <AlertCircle size={30} className="text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">Nenhuma conta adicionada</p>
            </div>
          )}
          {rows.map((row) => (
            <div key={row.tokenId} className={cn("premium-card overflow-hidden p-5", row.active && "ring-1 ring-primary/25")}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="relative">
                    <Avatar className="h-11 w-11 border border-border/50">
                      <AvatarImage src={row.avatarUrl} alt={row.username} />
                      <AvatarFallback className="bg-primary/10 text-sm text-primary">{row.username.charAt(0).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <span className={cn(
                      "absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card",
                      row.connected ? "bg-emerald-400" : "bg-zinc-500"
                    )} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-bold text-foreground/95">{row.username}</p>
                      {row.active && <Crown size={12} className="shrink-0 text-amber-300" />}
                    </div>
                    <button onClick={() => copyId(row.tokenId)} className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-primary">
                      {row.tokenId.slice(0, 12)}...{copiedId === row.tokenId ? <CheckCheck size={10} className="text-emerald-400" /> : <Copy size={10} />}
                    </button>
                  </div>
                </div>
                <span className={cn("shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-black uppercase", STATUS_COLORS[row.status] || STATUS_COLORS.offline)}>
                  {row.status}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-border/40 bg-background/30 py-1.5">
                  <p className="text-xs font-black tabular-nums">{row.guilds}</p>
                  <p className="text-[8px] font-bold uppercase tracking-widest text-muted-foreground">servers</p>
                </div>
                <div className="rounded-lg border border-border/40 bg-background/30 py-1.5">
                  <p className="text-xs font-black tabular-nums">{row.ping > 0 ? `${row.ping}ms` : '—'}</p>
                  <p className="text-[8px] font-bold uppercase tracking-widest text-muted-foreground">ping</p>
                </div>
                <div className="rounded-lg border border-border/40 bg-background/30 py-1.5">
                  <p className="text-xs font-black tabular-nums">{row.badges.length}</p>
                  <p className="text-[8px] font-bold uppercase tracking-widest text-muted-foreground">badges</p>
                </div>
              </div>

              {(row.voiceChannelId || row.playing) && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1.5 text-[10px] font-bold text-sky-300">
                  <Headphones size={11} />
                  {row.voiceChannelId ? `na call ${row.voiceChannelId.slice(0, 8)}...` : 'em call'}
                  {row.playing && <><Signal size={11} className="ml-auto animate-pulse" /> tocando</>}
                </div>
              )}

              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span className="flex items-center gap-1">
                    {row.risk >= 60 ? <ShieldAlert size={10} className="text-red-400" /> : <ShieldCheck size={10} className="text-emerald-400" />}
                    risco {row.risk}%
                  </span>
                  <span>{row.actionsLastHour} ações/h</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      row.risk >= 60 ? "bg-red-500" : row.risk >= 30 ? "bg-amber-400" : "bg-emerald-400",
                    )}
                    style={{ width: `${Math.max(4, row.risk)}%` }}
                  />
                </div>
                {(row.cooldownMs > 0 || row.rateLimits > 0) && (
                  <p className="text-[9px] text-muted-foreground">
                    {row.cooldownMs > 0 ? `resfriando ${Math.ceil(row.cooldownMs / 1000)}s` : `${row.rateLimits} rate limit(s)`}
                  </p>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                {!row.active && (
                  <Button
                    size="sm"
                    className="h-8 rounded-lg text-[11px]"
                    disabled={busy === `switch-${row.tokenId}`}
                    onClick={() => run(`switch-${row.tokenId}`, () => api.switchToken(row.tokenId), 'Conta ativa alterada')}
                  >
                    {busy === `switch-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <ArrowRightLeft size={13} className="mr-1" />} Ativar
                  </Button>
                )}
                {row.active && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-[11px]"
                    disabled={busy === `refresh-${row.tokenId}`}
                    onClick={() => run(`refresh-${row.tokenId}`, () => api.refreshProfile(row.tokenId), 'Perfil atualizado')}
                  >
                    {busy === `refresh-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <RefreshCw size={13} className="mr-1" />} Atualizar
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg text-[11px]"
                  disabled={busy === `check-${row.tokenId}`}
                  onClick={() => run(`check-${row.tokenId}`, () => checkToken(row.tokenId), 'Token verificado')}
                >
                  {busy === `check-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <Shield size={13} className="mr-1" />} Verificar
                </Button>
                {row.voiceChannelId ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-[11px] text-sky-300 hover:bg-sky-500/10"
                    disabled={busy === `leave-${row.tokenId}`}
                    onClick={() => runVoice(`leave-${row.tokenId}`, () => api.voiceLeave([row.tokenId]), 'Conta saiu da call')}
                  >
                    {busy === `leave-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <LogOut size={13} className="mr-1" />} Sair da call
                  </Button>
                ) : row.connected ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-[11px] text-red-300 hover:bg-red-500/10"
                    disabled={busy === `disconnect-${row.tokenId}`}
                    onClick={() => run(`disconnect-${row.tokenId}`, () => api.disconnectToken(row.tokenId), 'Conta desconectada')}
                  >
                    {busy === `disconnect-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <LogOut size={13} className="mr-1" />} Sair
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-[11px] text-emerald-300 hover:bg-emerald-500/10"
                    disabled={busy === `connect-${row.tokenId}`}
                    onClick={() => run(`connect-${row.tokenId}`, () => api.connectToken(row.tokenId), 'Conta conectada')}
                  >
                    {busy === `connect-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <Power size={13} className="mr-1" />} Conectar
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="col-span-2 h-8 rounded-lg text-[11px] text-red-300 hover:bg-red-500/10"
                  disabled={busy === `remove-${row.tokenId}`}
                  onClick={() => run(`remove-${row.tokenId}`, () => api.removeToken(row.tokenId), 'Conta removida')}
                >
                  {busy === `remove-${row.tokenId}` ? <Loader2 size={13} className="mr-1 animate-spin" /> : <Trash2 size={13} className="mr-1" />} Remover conta
                </Button>
              </div>
            </div>
          ))}
        </div>
        <TempMailPanel />
        </div>
      )}

      {/* SINCRONIZAR */}
      {activeTab === 'sync' && (
        <div className="grid gap-4 lg:grid-cols-2 animate-in fade-in duration-300">
          <div className="premium-card p-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400"><Radio size={17} /></div>
              <div>
                <h3 className="text-sm font-bold">Status global</h3>
                <p className="text-[11px] text-muted-foreground">Aplica o mesmo status em todas as contas</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {['online', 'idle', 'dnd', 'invisible'].map(s => (
                <button
                  key={s}
                  onClick={() => setStatus(s)}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-[10px] font-black uppercase tracking-widest transition-all",
                    status === s ? "border-primary/40 bg-primary/15 text-primary" : "border-border/40 bg-background/40 text-muted-foreground hover:bg-white/5"
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            <Button
              onClick={() => handleAction(() => api.syncAllAccounts('status', { status }, selectedTargets()), 'Status sincronizado nas contas alvo')}
              disabled={executing}
              className="mt-4 h-11 w-full rounded-xl font-bold"
            >
              {executing ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Zap size={16} className="mr-2" />}
              Sincronizar status
            </Button>
          </div>

          <div className="premium-card p-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-fuchsia-500/10 text-fuchsia-400"><Sparkles size={17} /></div>
              <div>
                <h3 className="text-sm font-bold">Atividade personalizada</h3>
                <p className="text-[11px] text-muted-foreground">Define o mesmo rich presence em todas as contas</p>
              </div>
            </div>
            <Input
              placeholder="Ex: How is Hell em operação"
              value={activityName}
              onChange={(e) => setActivityName(e.target.value)}
              maxLength={128}
              className="h-11 rounded-xl bg-background/50 text-sm"
            />
            <select
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
              className="mt-2 h-11 w-full rounded-xl border border-border/40 bg-background/50 px-3 text-xs font-bold"
            >
              <option value="PLAYING">Jogando</option>
              <option value="STREAMING">Transmitindo</option>
              <option value="LISTENING">Ouvindo</option>
              <option value="WATCHING">Assistindo</option>
            </select>
            <Button
              onClick={() => handleAction(() => api.syncAllAccounts('activity', { name: activityName, type: activityType }, selectedTargets()), 'Atividade sincronizada nas contas alvo')}
              disabled={executing || !activityName.trim()}
              className="mt-4 h-11 w-full rounded-xl font-bold"
            >
              {executing ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Activity size={16} className="mr-2" />}
              Aplicar atividade
            </Button>
          </div>
        </div>
      )}

      {/* AÇÕES EM MASSA */}
      {activeTab === 'mass' && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {accountSelector}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="premium-card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400"><Plus size={17} /></div>
                <div>
                  <h3 className="text-sm font-bold">Entrar em servidor</h3>
                  <p className="text-[11px] text-muted-foreground">Usa convite discord.gg/CODIGO</p>
                </div>
              </div>
              <Input
                placeholder="discord.gg/CODIGO"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                disabled={executing}
                className="h-11 rounded-xl bg-background/50 font-mono text-sm"
              />
              <Button
                onClick={() => handleAction(() => api.massJoinServer(inviteCode, selectedTargets()), 'Contas adicionadas ao servidor')}
                disabled={executing || !inviteCode.trim()}
                className="mt-3 h-10 w-full rounded-xl font-bold"
              >
                {executing ? <Loader2 size={15} className="mr-2 animate-spin" /> : <LogIn size={15} className="mr-2" />}
                Entrar
              </Button>
            </div>

            <div className="premium-card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-400"><MessageSquare size={17} /></div>
                <div>
                  <h3 className="text-sm font-bold">Mensagem em massa</h3>
                  <p className="text-[11px] text-muted-foreground">Envia a mesma mensagem com todas as contas</p>
                </div>
              </div>
              <Input
                placeholder="ID do canal de texto"
                value={textChannelId}
                onChange={(e) => setTextChannelId(e.target.value)}
                disabled={executing}
                className="h-11 rounded-xl bg-background/50 font-mono text-sm"
              />
              <Input
                placeholder="Mensagem"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={executing}
                maxLength={2000}
                className="mt-2 h-11 rounded-xl bg-background/50 text-sm"
              />
              <Button
                onClick={() => handleAction(() => api.massSendMessage(textChannelId, message, selectedTargets()), 'Mensagens enviadas')}
                disabled={executing || !textChannelId.trim() || !message.trim()}
                className="mt-3 h-10 w-full rounded-xl font-bold"
              >
                {executing ? <Loader2 size={15} className="mr-2 animate-spin" /> : <MessageSquare size={15} className="mr-2" />}
                Enviar
              </Button>
            </div>

            <div className="premium-card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/10 text-purple-400"><PhoneCall size={17} /></div>
                <div>
                  <h3 className="text-sm font-bold">Entrar em call</h3>
                  <p className="text-[11px] text-muted-foreground">Coloca as contas alvo no canal de voz</p>
                </div>
              </div>
              <Input
                placeholder="ID do canal de voz"
                value={voiceChannelId}
                onChange={(e) => setVoiceChannelId(e.target.value)}
                disabled={executing}
                className="h-11 rounded-xl bg-background/50 font-mono text-sm"
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  onClick={() => handleAction(() => api.massJoinCall(voiceChannelId, selectedTargets(), { selfMute: false, selfDeaf: false }), 'Contas conectadas na call')}
                  disabled={executing || !voiceChannelId.trim()}
                  className="h-10 rounded-xl font-bold"
                >
                  {executing ? <Loader2 size={15} className="mr-2 animate-spin" /> : <PhoneCall size={15} className="mr-2" />}
                  Entrar
                </Button>
                <Button
                  onClick={() => handleAction(() => api.voiceLeave(selectedTargets()), 'Contas removidas da call')}
                  disabled={executing}
                  variant="outline"
                  className="h-10 rounded-xl font-bold text-red-300 hover:bg-red-500/10"
                >
                  <LogOut size={15} className="mr-2" />
                  Sair
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONTAS POR TOKEN */}
      {activeTab === 'pool' && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {accountSelector}

          <div className="premium-card p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-fuchsia-500/10 text-fuchsia-400"><KeyRound size={19} /></div>
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold">
                    Contas por Token
                    <span className="rounded-md border border-fuchsia-500/25 bg-fuchsia-500/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-fuchsia-300">
                      {scopedAccounts.length}
                    </span>
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Adicione contas que ficam disponíveis apenas nas funções do Gerenciar Contas. Elas não entram no painel geral.
                  </p>
                </div>
              </div>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" className="h-8 rounded-lg" onClick={toggleAllVoiceTargets} disabled={voiceTargetCount === 0}>
                  <ListChecks size={12} className="mr-1.5" /> Selecionar todas
                </Button>
                <Button variant="outline" size="sm" className="h-8 rounded-lg" onClick={() => setSelectedIds([])}>
                  Limpar
                </Button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
              <Input
                value={scopedLabel}
                onChange={(e) => setScopedLabel(e.target.value)}
                placeholder="Apelido (opcional)"
                className="h-10 rounded-lg bg-background/50 text-xs"
                maxLength={60}
              />
              <div className="flex gap-2">
                <Input
                  value={scopedToken}
                  onChange={(e) => setScopedToken(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void addScopedAccount()}
                  placeholder="Cole o token da conta"
                  type={showScopedToken ? 'text' : 'password'}
                  className="h-10 rounded-lg bg-background/50 font-mono text-xs"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  type="button"
                  onClick={() => setShowScopedToken((value) => !value)}
                  title={showScopedToken ? 'Ocultar token' : 'Mostrar token'}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-background/40 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showScopedToken ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <Button
                onClick={() => void addScopedAccount()}
                disabled={addingScoped || !scopedToken.trim()}
                className="h-10 rounded-lg px-5 font-bold"
              >
                {addingScoped ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Plus size={14} className="mr-1.5" />}
                Adicionar
              </Button>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
            <div className="premium-card p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <Users size={15} className="text-fuchsia-400" /> Contas disponíveis
                  <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] font-black text-muted-foreground">{scopedAccounts.length}</span>
                </h3>
                <span className="text-[10px] text-muted-foreground">{selectedIds.length ? `${selectedIds.length} selecionada(s)` : 'todas selecionadas'}</span>
              </div>

              <div className="space-y-1.5">
                {scopedRows.length === 0 && (
                  <div className="rounded-lg border border-dashed border-border/30 bg-background/20 px-3 py-6 text-center">
                    <KeyRound size={20} className="mx-auto mb-2 text-muted-foreground/50" />
                    <p className="text-[11px] text-muted-foreground">
                      Nenhuma conta adicionada. Cole um token acima para começar.
                    </p>
                  </div>
                )}
                {scopedRows.map((row) => {
                  const checked = selectedIds.includes(row.tokenId)
                  const mask = scopedAccounts.find((account) => account.id === row.tokenId)?.tokenMask
                  return (
                    <div
                      key={row.tokenId}
                      className={cn(
                        'flex flex-wrap items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors',
                        checked ? 'border-fuchsia-500/35 bg-fuchsia-500/10' : 'border-border/40 bg-background/30',
                      )}
                    >
                      <button
                        onClick={() => toggleSelect(row.tokenId)}
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                          checked ? 'border-fuchsia-400 bg-fuchsia-500 text-white' : 'border-border',
                        )}
                        title="Selecionar"
                      >
                        {checked && <CheckCheck size={11} />}
                      </button>
                      <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-secondary/40">
                        {row.avatarUrl
                          ? <img src={row.avatarUrl} alt={row.username} className="h-full w-full object-cover" />
                          : <div className="flex h-full w-full items-center justify-center"><Users size={14} className="text-fuchsia-400/70" /></div>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-bold text-foreground/90">{row.username}</p>
                        <p className="truncate font-mono text-[9px] text-muted-foreground">
                          {mask}{row.userId ? ` · ${row.userId}` : ''}
                        </p>
                        {row.lastError && <p className="truncate text-[9px] text-red-300/90" title={row.lastError}>{row.lastError}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className={cn('h-1.5 w-1.5 rounded-full', row.connected ? 'bg-emerald-400' : 'bg-zinc-500')} title={row.connected ? 'conectada' : 'desconectada'} />
                        {row.voiceChannelId && <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">na call</span>}
                        {row.playing && <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">tocando</span>}
                        <button
                          onClick={() => runVoice(`scoped-toggle-${row.tokenId}`, () => row.connected ? api.voiceDisconnect([row.tokenId]) : api.voiceConnect([row.tokenId], 1), row.connected ? 'Conta desconectada' : 'Conta conectada')}
                          title={row.connected ? 'Desconectar do gateway' : 'Conectar ao gateway'}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                        >
                          {busy === `scoped-toggle-${row.tokenId}` ? <Loader2 size={12} className="animate-spin" /> : <Power size={12} />}
                        </button>
                        <button
                          onClick={() => row.voiceChannelId
                            ? runVoice(`scoped-leave-${row.tokenId}`, () => api.voiceLeave([row.tokenId]), 'Conta saiu da call')
                            : runVoice(`scoped-join-${row.tokenId}`, () => api.voiceJoin(voiceChannelId, [row.tokenId], { selfMute: false, selfDeaf: false }), 'Conta entrou na call')}
                          disabled={!!busy || (!row.voiceChannelId && !voiceChannelId.trim())}
                          title={row.voiceChannelId ? 'Sair da call' : voiceChannelId.trim() ? 'Entrar na call' : 'Informe o canal de voz ao lado'}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sky-500/10 hover:text-sky-300 disabled:opacity-40"
                        >
                          {busy === `scoped-leave-${row.tokenId}` || busy === `scoped-join-${row.tokenId}` ? <Loader2 size={12} className="animate-spin" /> : row.voiceChannelId ? <LogOut size={12} /> : <PhoneCall size={12} />}
                        </button>
                        <button
                          onClick={() => void removeScopedAccount(row.tokenId)}
                          title="Remover conta"
                          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-400"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="premium-card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/10 text-purple-400"><PhoneCall size={17} /></div>
                <div>
                  <h3 className="text-sm font-bold">Operar as contas</h3>
                  <p className="text-[11px] text-muted-foreground">Ações aplicadas às contas selecionadas</p>
                </div>
              </div>
              <Input
                placeholder="ID do canal de voz"
                value={voiceChannelId}
                onChange={(e) => setVoiceChannelId(e.target.value)}
                className="h-11 rounded-xl bg-background/50 font-mono text-sm"
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  onClick={() => runVoice('scoped-connect-all', () => api.voiceConnect(scopedTargets(), 3), 'Contas conectadas ao gateway')}
                  disabled={!!busy || scopedAccounts.length === 0}
                  className="h-10 rounded-xl font-bold"
                >
                  {busy === 'scoped-connect-all' ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Power size={14} className="mr-2" />}
                  Conectar
                </Button>
                <Button
                  onClick={() => runVoice('scoped-join-all', () => api.voiceJoin(voiceChannelId, scopedTargets(), { selfMute: false, selfDeaf: false }), 'Contas entraram na call')}
                  disabled={!!busy || !voiceChannelId.trim() || scopedAccounts.length === 0}
                  className="h-10 rounded-xl font-bold"
                >
                  {busy === 'scoped-join-all' ? <Loader2 size={14} className="mr-2 animate-spin" /> : <PhoneCall size={14} className="mr-2" />}
                  Entrar na call
                </Button>
                <Button
                  onClick={() => runVoice('scoped-leave-all', () => api.voiceLeave(scopedTargets()), 'Contas saíram da call')}
                  disabled={!!busy || scopedAccounts.length === 0}
                  variant="outline"
                  className="h-10 rounded-xl font-bold text-red-300 hover:bg-red-500/10"
                >
                  {busy === 'scoped-leave-all' ? <Loader2 size={14} className="mr-2 animate-spin" /> : <LogOut size={14} className="mr-2" />}
                  Sair da call
                </Button>
                <Button
                  onClick={() => runVoice('scoped-disconnect-all', () => api.voiceDisconnect(scopedTargets()), 'Contas desconectadas')}
                  disabled={!!busy || scopedAccounts.length === 0}
                  variant="outline"
                  className="h-10 rounded-xl font-bold text-red-300 hover:bg-red-500/10"
                >
                  {busy === 'scoped-disconnect-all' ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Power size={14} className="mr-2" />}
                  Desconectar
                </Button>
              </div>
              <p className="mt-4 rounded-lg border border-border/40 bg-background/30 px-3 py-2 text-[10px] leading-relaxed text-muted-foreground">
                Sem seleção, as ações usam todas as contas adicionadas aqui. A seleção também vale para as abas Voz em Massa, Ações em Massa e Sincronizar.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* VOZ EM MASSA */}
      {activeTab === 'voice' && (
        <div className="space-y-4 animate-in fade-in duration-300">
          {accountSelector}

          <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
            <div className="premium-card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/10 text-purple-400"><PhoneCall size={17} /></div>
                <div>
                  <h3 className="text-sm font-bold">Call multi-conta</h3>
                  <p className="text-[11px] text-muted-foreground">{voiceReadyCount} conta(s) em call agora</p>
                </div>
              </div>
              <Input
                placeholder="ID do canal de voz"
                value={voiceChannelId}
                onChange={(e) => setVoiceChannelId(e.target.value)}
                disabled={!!busy}
                className="h-11 rounded-xl bg-background/50 font-mono text-sm"
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  onClick={() => runVoice('voice-connect', () => api.voiceConnect(selectedTargets(), 3), 'Contas conectadas ao gateway')}
                  disabled={!!busy || !voiceTargetCount}
                  variant="outline"
                  className="h-10 rounded-xl font-bold"
                >
                  {busy === 'voice-connect' ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Power size={15} className="mr-2" />}
                  Conectar contas
                </Button>
                <Button
                  onClick={() => runVoice('voice-join', () => api.voiceJoin(voiceChannelId, selectedTargets(), { selfMute: false, selfDeaf: false }), 'Contas entraram na call')}
                  disabled={!!busy || !voiceChannelId.trim()}
                  className="h-10 rounded-xl font-bold"
                >
                  {busy === 'voice-join' ? <Loader2 size={15} className="mr-2 animate-spin" /> : <PhoneCall size={15} className="mr-2" />}
                  Entrar na call
                </Button>
                <Button
                  onClick={() => runVoice('voice-leave', () => api.voiceLeave(selectedTargets()), 'Contas saíram da call')}
                  disabled={!!busy}
                  variant="outline"
                  className="h-10 rounded-xl font-bold text-red-300 hover:bg-red-500/10"
                >
                  {busy === 'voice-leave' ? <Loader2 size={15} className="mr-2 animate-spin" /> : <LogOut size={15} className="mr-2" />}
                  Sair da call
                </Button>
                <Button
                  onClick={() => runVoice('voice-disconnect', () => api.voiceDisconnect(selectedTargets()), 'Contas desconectadas da pool')}
                  disabled={!!busy}
                  variant="outline"
                  className="h-10 rounded-xl font-bold text-red-300 hover:bg-red-500/10"
                >
                  {busy === 'voice-disconnect' ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Power size={15} className="mr-2" />}
                  Desconectar
                </Button>
              </div>
              <div className="mt-4 space-y-1.5">
                {pool.length === 0 && <p className="text-[11px] text-muted-foreground">Nenhuma conta conectada na pool de voz.</p>}
                {pool.map((entry) => (
                  <div key={entry.tokenId} className="space-y-1 rounded-lg border border-border/40 bg-background/30 px-2.5 py-1.5 text-[10px]">
                    <div className="flex items-center gap-2">
                      <span className={cn('h-1.5 w-1.5 rounded-full', entry.ready ? 'bg-emerald-400' : 'bg-zinc-500')} />
                      <span className="truncate font-bold">{entry.username || entry.tokenId.slice(0, 10)}</span>
                      <span className="ml-auto flex items-center gap-2 text-muted-foreground">
                        {entry.voiceChannelId && <span className="text-sky-300">call {entry.voiceChannelId.slice(0, 6)}</span>}
                        {typeof entry.voiceStatus === 'number' && (
                          <span className={cn(
                            entry.voiceStatus === 0 ? 'text-emerald-300' : entry.voiceStatus === 3 ? 'text-amber-300' : 'text-muted-foreground',
                          )}>
                            {VOICE_STATUS_LABEL[entry.voiceStatus] || `voz ${entry.voiceStatus}`}
                          </span>
                        )}
                        {entry.playing && <span className="flex items-center gap-1 text-emerald-300"><Volume2 size={10} /> tocando</span>}
                        {entry.ping > 0 && <span>{entry.ping}ms</span>}
                      </span>
                    </div>
                    {entry.lastError && (
                      <p className="truncate text-[9px] text-red-300/90" title={entry.lastError}>{entry.lastError}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="premium-card p-6">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400"><Volume2 size={17} /></div>
                <div>
                  <h3 className="text-sm font-bold">Áudio nas contas</h3>
                  <p className="text-[11px] text-muted-foreground">Som alto, arquivo ou sua própria voz</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'noise', label: 'Som alto', icon: <Volume2 size={13} /> },
                  { id: 'recording', label: 'Minha voz', icon: <Mic size={13} /> },
                  { id: 'url', label: 'URL', icon: <Music size={13} /> },
                  { id: 'file', label: 'Arquivo', icon: <FileAudio size={13} /> },
                ] as Array<{ id: AudioKind; label: string; icon: React.ReactNode }>).map((option) => (
                  <button
                    key={option.id}
                    onClick={() => setAudioKind(option.id)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[10px] font-black uppercase tracking-widest transition-all",
                      audioKind === option.id ? "border-primary/40 bg-primary/15 text-primary" : "border-border/40 bg-background/40 text-muted-foreground hover:bg-white/5"
                    )}
                  >
                    {option.icon} {option.label}
                  </button>
                ))}
              </div>

              {audioKind === 'url' && (
                <Input
                  placeholder="https://exemplo.com/audio.mp3"
                  value={audioUrl}
                  onChange={(e) => setAudioUrl(e.target.value)}
                  className="mt-3 h-10 rounded-xl bg-background/50 text-xs"
                />
              )}

              {audioKind === 'file' && (
                <Input
                  placeholder="C:\caminho\audio.mp3"
                  value={audioPath}
                  onChange={(e) => setAudioPath(e.target.value)}
                  className="mt-3 h-10 rounded-xl bg-background/50 font-mono text-xs"
                />
              )}

              {audioKind === 'recording' && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center gap-2">
                    {!recording ? (
                      <Button size="sm" onClick={startRecording} className="h-9 flex-1 rounded-lg text-[11px] font-bold">
                        <Mic size={13} className="mr-1.5" /> Gravar minha voz
                      </Button>
                    ) : (
                      <Button size="sm" onClick={stopRecording} variant="outline" className="h-9 flex-1 rounded-lg text-[11px] font-bold text-red-300 hover:bg-red-500/10">
                        <Square size={13} className="mr-1.5" /> Parar ({fmtSeconds(recordSeconds)})
                      </Button>
                    )}
                  </div>
                  <select
                    value={selectedRecording}
                    onChange={(e) => setSelectedRecording(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border/40 bg-background/50 px-2 text-[11px]"
                  >
                    <option value="">Selecione uma gravação</option>
                    {recordings.map((item) => (
                      <option key={item.path} value={item.path}>{item.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-muted-foreground">
                  <span>Volume</span>
                  <span>{audioVolume.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.1}
                  value={audioVolume}
                  onChange={(e) => setAudioVolume(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button
                  onClick={playAudio}
                  disabled={!!busy}
                  className="h-10 rounded-xl font-bold"
                >
                  {busy === 'voice-play' ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Play size={15} className="mr-2" />}
                  Tocar
                </Button>
                <Button
                  onClick={() => runVoice('voice-stop', () => api.voiceStop(selectedTargets()), 'Áudio parado')}
                  disabled={!!busy}
                  variant="outline"
                  className="h-10 rounded-xl font-bold text-red-300 hover:bg-red-500/10"
                >
                  {busy === 'voice-stop' ? <Loader2 size={15} className="mr-2 animate-spin" /> : <Square size={15} className="mr-2" />}
                  Parar
                </Button>
              </div>

              <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
                As contas precisam estar na call para tocar áudio. Se nenhuma conta estiver marcada, a ação usa todas as contas cadastradas.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
