"use client"

import { useEffect, useMemo, useState } from "react"
import {
  AlertTriangle, Ban, Flame, Hash, Loader2, Lock, Skull, Webhook,
  UserMinus, ShieldOff, SmilePlus, ServerCrash, CheckCircle2, ListChecks,
  Bot, Rocket, ExternalLink, AtSign, Gauge,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useTokens } from "@/hooks/use-tokens"
import { useWSEvent } from "@/hooks/use-websocket"
import { api } from "@/lib/api-client"
import { cn } from "@/lib/utils"

type NukeAction =
  | "channel-nuke"
  | "channel-flood-lock"
  | "webhook-army"
  | "mass-ban"
  | "mass-kick"
  | "role-nuke"
  | "emoji-nuke"
  | "guild-nuke"
  | "guild-raid"

const ACTIONS: { id: NukeAction; label: string; description: string; icon: React.ReactNode; danger: string; group: string }[] = [
  {
    id: "channel-nuke",
    label: "Channel Nuke",
    description: "Deleta todos os canais e recria em massa com webhooks de spam.",
    icon: <Flame size={18} />,
    danger: "Isso apaga permanentemente todos os canais do servidor e recria novos.",
    group: "Canais",
  },
  {
    id: "channel-flood-lock",
    label: "Flood & Lock",
    description: "Cria até 500 canais trancados, negando ver/escrever para @everyone.",
    icon: <Lock size={18} />,
    danger: "Isso cria canais em massa e trava a staff fora deles.",
    group: "Canais",
  },
  {
    id: "webhook-army",
    label: "Webhook Army",
    description: "Exército de webhooks com spam contínuo e recriação automática.",
    icon: <Webhook size={18} />,
    danger: "Isso gera spam massivo via webhooks por todo o servidor.",
    group: "Canais",
  },
  {
    id: "mass-ban",
    label: "Mass Ban",
    description: "Banimento em massa com whitelist e motivo personalizado.",
    icon: <Ban size={18} />,
    danger: "Isso bane todos os membros fora da whitelist.",
    group: "Membros",
  },
  {
    id: "mass-kick",
    label: "Mass Kick",
    description: "Expulsa todos os membros fora da whitelist, sem banir.",
    icon: <UserMinus size={18} />,
    danger: "Isso expulsa todos os membros fora da whitelist.",
    group: "Membros",
  },
  {
    id: "role-nuke",
    label: "Apagar Cargos",
    description: "Remove todos os cargos criados, preservando @everyone e integrações.",
    icon: <ShieldOff size={18} />,
    danger: "Isso remove todos os cargos do servidor.",
    group: "Estrutura",
  },
  {
    id: "emoji-nuke",
    label: "Apagar Emojis",
    description: "Remove todos os emojis e stickers do servidor.",
    icon: <SmilePlus size={18} />,
    danger: "Isso remove todos os emojis do servidor.",
    group: "Estrutura",
  },
  {
    id: "guild-nuke",
    label: "Nuke Completo",
    description: "Sequência total: renomeia, apaga canais, cargos, emojis, membros e recria.",
    icon: <ServerCrash size={18} />,
    danger: "Isso executa TODAS as ações destrutivas em sequência no servidor.",
    group: "Estrutura",
  },
  {
    id: "guild-raid",
    label: "Raid Total (Bot)",
    description: "Destrói, recria, marca @everyone e spamma em paralelo usando o bot. O mais rápido.",
    icon: <Rocket size={18} />,
    danger: "Raid total: apaga a estrutura, recria canais, marca todos e inunda com mensagens.",
    group: "Estrutura",
  },
]

const GROUPS = ["Canais", "Membros", "Estrutura"]

export default function ServerNukePage() {
  const { activeToken } = useTokens()
  const [action, setAction] = useState<NukeAction>("channel-nuke")
  const [guildId, setGuildId] = useState("")
  const [botToken, setBotToken] = useState("")
  const [useBot, setUseBot] = useState(true)
  const [mentionEveryone, setMentionEveryone] = useState(true)
  const [parallelism, setParallelism] = useState(10)
  const [raidSpeed, setRaidSpeed] = useState<"safe" | "fast" | "insane">("insane")
  const [botInfo, setBotInfo] = useState<any>(null)
  const [loadingBot, setLoadingBot] = useState(false)
  const [invitingBot, setInvitingBot] = useState(false)
  const [count, setCount] = useState(50)
  const [spamCount, setSpamCount] = useState(5)
  const [duration, setDuration] = useState(60)
  const [names, setNames] = useState("how\nis\nhell")
  const [message, setMessage] = useState("How is Hell")
  const [webhookName, setWebhookName] = useState("How is Hell")
  const [reason, setReason] = useState("How is Hell")
  const [whitelist, setWhitelist] = useState("")
  const [newName, setNewName] = useState("How is Hell")
  const [deleteChannels, setDeleteChannels] = useState(true)
  const [deleteRoles, setDeleteRoles] = useState(true)
  const [deleteEmojis, setDeleteEmojis] = useState(true)
  const [banMembers, setBanMembers] = useState(false)
  const [kickMembers, setKickMembers] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState("")
  const [result, setResult] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState("")
  const [confirmed, setConfirmed] = useState(false)

  useWSEvent<{ taskId: string; message?: string }>("tool:progress", (data) => {
    if (data?.message) setProgress(data.message)
  })

  useWSEvent<{ taskId: string }>("tool:completed", () => {
    setRunning(false)
    setProgress("Operação concluída.")
  })

  useWSEvent<{ taskId: string; error?: string }>("tool:error", (data) => {
    setRunning(false)
    setError(data?.error || "A operação falhou no servidor.")
  })

  const active = useMemo(() => ACTIONS.find((a) => a.id === action)!, [action])

  useEffect(() => {
    if (!useBot) return
    let cancelled = false
    setLoadingBot(true)
    const timer = setTimeout(async () => {
      try {
        const res: any = await api.getNukeBot(guildId.trim() || undefined)
        if (!cancelled) setBotInfo(res?.data || null)
      } catch {
        if (!cancelled) setBotInfo(null)
      } finally {
        if (!cancelled) setLoadingBot(false)
      }
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [useBot, guildId])

  const inviteBot = async () => {
    setInvitingBot(true)
    try {
      const res: any = await api.inviteNukeBot(guildId.trim() || undefined)
      const url = res?.data?.inviteUrl || botInfo?.inviteUrl
      if (url) window.open(url, "_blank")
      setTimeout(async () => {
        try {
          const info: any = await api.getNukeBot(guildId.trim() || undefined)
          setBotInfo(info?.data || null)
        } catch {}
      }, 6000)
    } catch (e: any) {
      setError(e?.message || "Falha ao gerar convite do bot")
    } finally {
      setInvitingBot(false)
    }
  }

  const validate = () => {
    if (!/^\d{15,21}$/.test(guildId.trim())) return "Informe um ID de servidor válido."
    if (!useBot && !activeToken && !botToken.trim()) return "Conecte uma conta ou informe um token de bot."
    if (useBot && botInfo && botInfo.online === false) return "O bot configurado esta offline. Clique em Adicionar bot e verifique o token."
    if (useBot && botInfo && botInfo.inGuild === false) return "O bot nao esta nesse servidor. Clique em Adicionar bot ao servidor e conclua o convite."
    if (!confirmed) return "Confirme que entende a ação destrutiva."
    if ((action === "guild-nuke" || action === "guild-raid") && !deleteChannels && !deleteRoles && !deleteEmojis && !banMembers && !kickMembers && !newName) {
      return "Selecione ao menos uma etapa para o nuke completo."
    }
    return ""
  }

  const handleRun = async () => {
    const err = validate()
    if (err) {
      setError(err)
      return
    }

    setRunning(true)
    setError("")
    setResult(null)
    setProgress("Iniciando operação...")

    try {
      const payload: Record<string, unknown> = {
        action,
        tokenId: activeToken?.id,
        botToken: botToken.trim() || undefined,
        useBot,
        mentionEveryone,
        parallelism,
        raidSpeed,
        channelType: 0,
        guildId: guildId.trim(),
        count,
        spamCount,
        durationSeconds: duration,
        channelNames: names.split("\n").map((n) => n.trim()).filter(Boolean),
        message,
        webhookName,
        reason,
        whitelist: whitelist.split(/[\s,;]+/).map((n) => n.trim()).filter(Boolean),
        newName: newName.trim() || undefined,
        createChannels: count,
        deleteChannels,
        deleteRoles,
        deleteEmojis,
        banMembers,
        kickMembers,
      }
      const res = await api.post("/tools/nuke/run", payload)
      setResult((res as any).data || res)
      setProgress("Operação iniciada em segundo plano. Você pode trocar as opções enquanto ela roda.")
    } catch (e: any) {
      setError(e?.message || "Falha na operação")
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-1">
      {/* Hero */}
      <div className="premium-card relative overflow-hidden p-6">
        <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-red-500/15 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/25 bg-red-500/10 text-red-400">
              <Skull size={24} />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight">Server Nuke / Raid</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Operações destrutivas via API do Discord, com ritmo humanizado. Use apenas em servidores sob seu controle.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-border/30 bg-background/40 px-3 py-2">
            <ListChecks size={14} className="text-primary" />
            <span className="text-[11px] text-muted-foreground">
              {activeToken ? `Conta: ${activeToken.user?.global_name || activeToken.user?.username || activeToken.label}` : "Nenhuma conta conectada"}
            </span>
          </div>
        </div>
      </div>

      {/* Action groups */}
      <div className="space-y-3">
        {GROUPS.map((group) => (
          <div key={group}>
            <p className="premium-label mb-2">{group}</p>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
              {ACTIONS.filter((a) => a.group === group).map((a) => (
                <button
                  key={a.id}
                  onClick={() => { setAction(a.id); setResult(null); setError(""); setConfirmed(false) }}
                  className={cn(
                    "group rounded-xl border p-3.5 text-left transition-all",
                    action === a.id
                      ? "border-red-500/50 bg-red-500/10"
                      : "border-border/30 bg-card/40 hover:border-red-500/30 hover:bg-secondary/40",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className={cn("transition-colors", action === a.id ? "text-red-400" : "text-muted-foreground group-hover:text-red-300")}>{a.icon}</div>
                    {action === a.id && <span className="rounded-md bg-red-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-red-300">ativo</span>}
                  </div>
                  <div className="mt-2 text-sm font-bold text-foreground">{a.label}</div>
                  <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">{a.description}</p>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        {/* Config */}
        <div className="premium-card space-y-4 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Hash size={16} className="text-red-400" />
            Configurar {active.label}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="premium-label">ID do servidor</label>
              <Input value={guildId} onChange={(e) => setGuildId(e.target.value)} placeholder="123456789012345678" className="mt-1.5 h-10 rounded-lg bg-background/50 font-mono text-sm" />
            </div>
            <div>
              <label className="premium-label">Token de bot (opcional)</label>
              <Input value={botToken} onChange={(e) => setBotToken(e.target.value)} placeholder="Executa pelo bot" className="mt-1.5 h-10 rounded-lg bg-background/50 font-mono text-sm" type="password" />
            </div>
          </div>

          <div className="rounded-xl border border-primary/25 bg-primary/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <Bot size={17} />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">Bot de raid</p>
                  <p className="text-[10px] text-muted-foreground">
                    {loadingBot
                      ? "Verificando bot..."
                      : botInfo?.online
                        ? `@${botInfo.username || "bot"} ${botInfo.gateway === 'online' ? 'online' : 'token válido'}${botInfo.inGuild === true ? " · já está neste servidor" : botInfo.inGuild === false ? " · fora deste servidor" : ""}`
                        : "bot offline ou token inválido"}
                  </p>
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-primary/30 bg-background/40 px-3 py-2 text-[11px] font-bold text-primary">
                <input type="checkbox" checked={useBot} onChange={(e) => setUseBot(e.target.checked)} className="accent-[var(--primary)]" />
                Usar bot
              </label>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 justify-start border-primary/30 text-[11px]"
                onClick={inviteBot}
                disabled={invitingBot || !guildId.trim()}
              >
                {invitingBot ? <Loader2 size={13} className="mr-1.5 animate-spin" /> : <ExternalLink size={13} className="mr-1.5" />}
                Adicionar bot ao servidor
              </Button>
              <label className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[11px] font-bold transition-colors",
                mentionEveryone ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-border/30 bg-background/40 text-muted-foreground",
              )}>
                <input type="checkbox" checked={mentionEveryone} onChange={(e) => setMentionEveryone(e.target.checked)} className="accent-red-500" />
                <AtSign size={13} /> Marcar @everyone
              </label>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <div>
                <label className="premium-label">Velocidade do raid</label>
                <select
                  value={raidSpeed}
                  onChange={(e) => setRaidSpeed(e.target.value as any)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-border/40 bg-background/50 px-3 text-xs font-bold"
                >
                  <option value="safe">Segura (anti-ban)</option>
                  <option value="fast">Rápida</option>
                  <option value="insane">Insana (bot)</option>
                </select>
              </div>
              <div>
                <label className="premium-label">Paralelismo</label>
                <Input type="number" min={1} max={25} value={parallelism} onChange={(e) => setParallelism(Number(e.target.value))} className="mt-1.5 h-9 rounded-lg bg-background/50 text-xs" />
              </div>
            </div>
          </div>

          {(action === "channel-nuke" || action === "channel-flood-lock" || action === "guild-nuke" || action === "guild-raid") && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="premium-label">{(action === "guild-nuke" || action === "guild-raid") ? "Canais a recriar" : "Quantidade de canais"}</label>
                <Input type="number" value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
              </div>
              <div>
                <label className="premium-label">Envios por webhook</label>
                <Input type="number" value={spamCount} onChange={(e) => setSpamCount(Number(e.target.value))} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
              </div>
            </div>
          )}

          {action === "webhook-army" && (
            <div>
              <label className="premium-label">Duração (segundos)</label>
              <Input type="number" value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
            </div>
          )}

          {(action === "channel-nuke" || action === "channel-flood-lock" || action === "guild-nuke" || action === "guild-raid") && (
            <div>
              <label className="premium-label">Nomes dos canais (um por linha)</label>
              <textarea value={names} onChange={(e) => setNames(e.target.value)} rows={3} className="mt-1.5 w-full rounded-lg border border-border/40 bg-background/50 p-3 font-mono text-xs outline-none focus:border-red-500/50" />
            </div>
          )}

          {(action === "channel-nuke" || action === "webhook-army" || action === "guild-nuke" || action === "guild-raid") && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="premium-label">Mensagem do spam</label>
                <Input value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
              </div>
              <div>
                <label className="premium-label">Nome do webhook</label>
                <Input value={webhookName} onChange={(e) => setWebhookName(e.target.value)} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
              </div>
            </div>
          )}

          {(action === "mass-ban" || action === "mass-kick" || action === "guild-nuke" || action === "guild-raid") && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="premium-label">Motivo</label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
              </div>
              <div>
                <label className="premium-label">Whitelist (IDs)</label>
                <Input value={whitelist} onChange={(e) => setWhitelist(e.target.value)} placeholder="111111111111111111" className="mt-1.5 h-10 rounded-lg bg-background/50 font-mono text-sm" />
              </div>
            </div>
          )}

          {(action === "guild-nuke" || action === "guild-raid") && (
            <div className="space-y-3 rounded-xl border border-border/30 bg-background/25 p-3">
              <div>
                <label className="premium-label">Novo nome do servidor</label>
                <Input value={newName} onChange={(e) => setNewName(e.target.value)} className="mt-1.5 h-10 rounded-lg bg-background/50 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {([
                  ["deleteChannels", "Apagar canais", deleteChannels, setDeleteChannels],
                  ["deleteRoles", "Apagar cargos", deleteRoles, setDeleteRoles],
                  ["deleteEmojis", "Apagar emojis", deleteEmojis, setDeleteEmojis],
                  ["banMembers", "Banir membros", banMembers, setBanMembers],
                  ["kickMembers", "Expulsar membros", kickMembers, setKickMembers],
                ] as const).map(([id, label, value, setter]) => (
                  <label key={id} className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition-colors",
                    value ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-border/30 bg-background/40 text-muted-foreground",
                  )}>
                    <input type="checkbox" checked={value} onChange={(e) => setter(e.target.checked)} className="accent-red-500" />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-start gap-3 rounded-xl border border-red-500/25 bg-red-500/5 p-4">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-400" />
            <div className="flex-1">
              <p className="text-xs font-medium text-red-300">{active.danger}</p>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="accent-red-500" />
                Entendo e quero continuar
              </label>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
          )}

          <Button onClick={handleRun} disabled={running} className="h-11 w-full bg-red-600 text-white hover:bg-red-700">
            {running ? <Loader2 size={18} className="mr-2 animate-spin" /> : <Skull size={18} className="mr-2" />}
            {running ? "Executando..." : "Executar"}
          </Button>
        </div>

        {/* Status */}
        <div className="space-y-4">
          <div className="premium-card p-5">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
              <CheckCircle2 size={15} className="text-emerald-400" /> Status ao vivo
            </h3>
            <div className="rounded-xl border border-border/30 bg-background/40 p-4 text-xs leading-relaxed text-muted-foreground">
              {progress || "Aguardando execução."}
            </div>
            {result && (
              <pre className="mt-3 max-h-80 overflow-auto rounded-xl border border-border/30 bg-black/40 p-4 text-[11px] text-emerald-300">
                {JSON.stringify(result, null, 2)}
              </pre>
            )}
          </div>

          <div className="premium-card p-5">
            <h3 className="mb-2 text-sm font-semibold text-foreground">Como reduzir risco</h3>
            <ul className="space-y-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <li>• Use um token de bot com cargo acima dos alvos.</li>
              <li>• O modo seguro aplica jitter e pausas automáticas.</li>
              <li>• Contas de usuário não listam membros; o painel usa o cache do gateway.</li>
              <li>• Evite rodar lote em várias contas ao mesmo tempo.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
