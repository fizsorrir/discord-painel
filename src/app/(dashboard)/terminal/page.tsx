'use client'

import { useState, useEffect, useRef } from "react"
import { Terminal as TerminalIcon, Zap, Shield, Skull, Loader2, Search, Crosshair, Command, Info, Power, PowerOff, AlertTriangle, Settings } from "lucide-react"
import { useTokens } from "@/hooks/use-tokens"
import { api } from "@/lib/api-client"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface LogEntry {
  type: 'info' | 'success' | 'error' | 'warning' | 'cmd'
  message: string
  timestamp: string
}

interface PrefixStatus {
  enabled: boolean
  prefix: string
  activeTasks: string[]
}

export default function PaginaTerminal() {
  const { activeToken } = useTokens()
  const [logs, setLogs] = useState<LogEntry[]>([
    { type: 'info', message: 'Terminal inicializado', timestamp: new Date().toLocaleTimeString() },
  ])
  const [input, setInput] = useState("")
  const [scrollRef, setScrollRef] = useState<HTMLDivElement | null>(null)
  
  // Prefix Commands State
  const [status, setStatus] = useState<PrefixStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [savingPrefix, setSavingPrefix] = useState(false)
  const [newPrefix, setNewPrefix] = useState("")
  const [error, setError] = useState("")
  const [activeTab, setActiveTab] = useState<'terminal' | 'prefix'>('terminal')

  useEffect(() => {
    if (scrollRef) {
      scrollRef.scrollTop = scrollRef.scrollHeight
    }
  }, [logs, scrollRef])

  const fetchStatus = async () => {
    setLoading(true)
    try {
      const res = await api.runTool("prefix-commands", {
        tokenId: activeToken?.id ?? "",
        action: "status",
      })
      const data = res.data as PrefixStatus
      setStatus(data)
      setNewPrefix(data.prefix)
    } catch {
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchStatus()
  }, [activeToken?.id])

  const addLog = (type: LogEntry['type'], message: string) => {
    setLogs(prev => [...prev, { type, message, timestamp: new Date().toLocaleTimeString() }])
  }

  const executeCommand = async (cmd: string) => {
    const args = cmd.split(" ")
    const baseCmd = args[0].toLowerCase()

    addLog('cmd', `> ${cmd}`)

    switch (baseCmd) {
      case 'help':
        addLog('info', 'Comandos disponíveis:')
        addLog('info', '  lookup <id> - Busca profunda de usuário')
        addLog('info', '  clear - Limpa o terminal')
        break
      case 'clear':
        setLogs([])
        break
      case 'lookup':
        if (!args[1]) return addLog('error', 'Uso: lookup <id>')
        addLog('info', `Rastreando: ${args[1]}...`)
        try {
          const res = await api.lookupUser(activeToken!.id, args[1])
          const user = res.data as { username?: string }
          addLog('success', `Alvo localizado: ${user.username || args[1]}`)
        } catch (e) {
          addLog('error', 'Falha ao localizar alvo.')
        }
        break
      default:
        addLog('error', `Comando não reconhecido: ${baseCmd}`)
    }
  }

  const handleToggle = async () => {
    if (!activeToken) return
    setToggling(true)
    setError("")
    try {
      const action = status?.enabled ? "disable" : "enable"
      const res = await api.runTool("prefix-commands", {
        tokenId: activeToken.id,
        action,
        ...(action === "enable" && newPrefix ? { prefix: newPrefix } : {}),
      })
      const data = res.data as PrefixStatus
      setStatus((prev) => ({ ...prev!, enabled: data.enabled, prefix: data.prefix ?? prev?.prefix ?? ";" }))
      await fetchStatus()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro")
    } finally {
      setToggling(false)
    }
  }

  const handleSavePrefix = async () => {
    if (!activeToken || !newPrefix.trim()) return
    setSavingPrefix(true)
    setError("")
    try {
      const res = await api.runTool("prefix-commands", {
        tokenId: activeToken.id,
        action: "set-prefix",
        prefix: newPrefix.trim(),
      })
      const data = res.data as { prefix: string }
      setStatus((prev) => prev ? { ...prev, prefix: data.prefix } : null)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro")
    } finally {
      setSavingPrefix(false)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!input.trim()) return
    executeCommand(input.trim())
    setInput("")
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <TerminalIcon size={24} className="text-primary" />
        <div>
          <h1 className="text-2xl font-black uppercase tracking-widest">Terminal</h1>
          <p className="text-xs text-muted-foreground font-medium mt-1">Controle avançado e automação</p>
        </div>
      </div>

      <div className="flex gap-2 border-b border-border/40">
        <button
          onClick={() => setActiveTab('terminal')}
          className={cn(
            "px-4 py-2 text-sm font-bold uppercase tracking-widest transition-colors",
            activeTab === 'terminal'
              ? "text-primary border-b-2 border-primary"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Terminal
        </button>
        <button
          onClick={() => setActiveTab('prefix')}
          className={cn(
            "px-4 py-2 text-sm font-bold uppercase tracking-widest transition-colors",
            activeTab === 'prefix'
              ? "text-primary border-b-2 border-primary"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Prefix Commands
        </button>
      </div>

      {activeTab === 'terminal' && (
        <div className="space-y-4">
          <div
            ref={setScrollRef}
            className="h-[400px] bg-black/50 border border-border/40 rounded-2xl p-4 overflow-y-auto font-mono text-sm space-y-1 custom-scrollbar"
          >
            {logs.map((log, i) => (
              <div key={i} className={cn(
                "flex gap-2",
                log.type === 'cmd' && "text-cyan-400",
                log.type === 'success' && "text-emerald-400",
                log.type === 'error' && "text-red-400",
                log.type === 'warning' && "text-yellow-400",
                log.type === 'info' && "text-muted-foreground"
              )}>
                <span className="text-muted-foreground/50">[{log.timestamp}]</span>
                <span>{log.message}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Digite um comando... (help para ajuda)"
              className="h-12 bg-background/40 border-border/40 font-mono text-xs rounded-xl"
            />
            <Button className="h-12 bg-primary hover:bg-primary/90 text-white px-6 rounded-xl font-bold">
              Executar
            </Button>
          </form>
        </div>
      )}

      {activeTab === 'prefix' && (
        <div className="space-y-4">
          {error && (
            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 className="animate-spin text-primary" size={24} />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 bg-card/40 border border-border/40 rounded-2xl">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-bold uppercase tracking-widest">Status</h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      {status?.enabled ? "Ativo" : "Inativo"}
                    </p>
                  </div>
                  <Button
                    onClick={handleToggle}
                    disabled={toggling}
                    className={cn(
                      "h-10 px-4 rounded-xl font-bold",
                      status?.enabled
                        ? "bg-red-500 hover:bg-red-600 text-white"
                        : "bg-emerald-500 hover:bg-emerald-600 text-white"
                    )}
                  >
                    {toggling ? <Loader2 className="animate-spin" size={16} /> : (
                      status?.enabled ? <PowerOff size={16} /> : <Power size={16} />
                    )}
                  </Button>
                </div>
              </div>

              <div className="p-4 bg-card/40 border border-border/40 rounded-2xl">
                <label className="block text-sm font-bold uppercase tracking-widest mb-3">
                  Prefixo
                </label>
                <div className="flex gap-2">
                  <Input
                    value={newPrefix}
                    onChange={(e) => setNewPrefix(e.target.value)}
                    maxLength={1}
                    className="h-12 bg-background/40 border-border/40 font-mono text-center text-lg rounded-xl w-16"
                  />
                  <Button
                    onClick={handleSavePrefix}
                    disabled={savingPrefix}
                    className="h-12 bg-primary hover:bg-primary/90 text-white px-6 rounded-xl font-bold flex-1"
                  >
                    {savingPrefix ? <Loader2 className="animate-spin" size={16} /> : "Salvar"}
                  </Button>
                </div>
              </div>

              {status?.activeTasks && status.activeTasks.length > 0 && (
                <div className="p-4 bg-card/40 border border-border/40 rounded-2xl">
                  <h4 className="font-bold uppercase tracking-widest mb-3 text-sm">Tarefas Ativas</h4>
                  <div className="space-y-2">
                    {status.activeTasks.map((task, i) => (
                      <div key={i} className="text-xs text-muted-foreground bg-black/20 p-2 rounded">
                        {task}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
