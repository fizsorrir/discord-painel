import { useEffect, useState } from "react"
import { Activity, Download, Globe, Loader2, Plus, Trash2, Zap, ShieldCheck, ShieldOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api-client"

interface ProxyEntry {
  url: string
  ok: boolean | null
  latency: number | null
  fails: number
  lastChecked: string | null
  provider: string
}

interface ProxyStatus {
  enabled: boolean
  autoLoad: boolean
  autoTest: boolean
  total: number
  healthy: number
}

export function ProxyManager() {
  const [entries, setEntries] = useState<ProxyEntry[]>([])
  const [status, setStatus] = useState<ProxyStatus | null>(null)
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [testing, setTesting] = useState(false)
  const [message, setMessage] = useState("")

  const refresh = async () => {
    try {
      const res: any = await api.getProxies()
      const list = (res as any)?.entries || []
      setEntries(list)
      if ((res as any)?.status) setStatus((res as any).status)
    } catch {}
  }

  useEffect(() => {
    refresh().then(async () => {
      try {
        const res: any = await api.getProxies()
        if (((res as any)?.entries || []).length === 0) {
          const boot: any = await api.bootstrapProxies()
          if (boot?.status) setStatus(boot.status)
          await refresh()
        }
      } catch {}
    })
  }, [])

  const toggleProxy = async () => {
    setLoading(true)
    try {
      const next = !(status?.enabled ?? true)
      const res: any = await api.updateProxyConfig({ enabled: next })
      if (res?.status) setStatus(res.status)
      setMessage(next ? 'Rotação de proxies ativada.' : 'Rotação de proxies desativada.')
      if (next) {
        const boot: any = await api.bootstrapProxies()
        if (boot?.status) setStatus(boot.status)
        await refresh()
      }
    } catch (e: any) {
      setMessage(e?.message || 'Falha ao alterar proxies.')
    } finally {
      setLoading(false)
    }
  }

  const handleAdd = async () => {
    const list = input.split(/\r?\n|,|;/).map((p) => p.trim()).filter(Boolean)
    if (list.length === 0) return
    setLoading(true)
    setMessage("")
    try {
      await api.addProxies(list)
      setInput("")
      await refresh()
      setMessage(`${list.length} proxy(s) adicionados.`)
    } catch (e: any) {
      setMessage(e?.message || "Falha ao adicionar proxies.")
    } finally {
      setLoading(false)
    }
  }

  const handleFetchFree = async () => {
    setLoading(true)
    setMessage("")
    try {
      const res: any = await api.fetchProxies()
      const data = (res as any)?.data || []
      await refresh()
      setMessage(`${data.length} proxies gratuitos importados. Teste antes de usar.`)
    } catch (e: any) {
      setMessage(e?.message || "Falha ao buscar proxies.")
    } finally {
      setLoading(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setMessage("")
    try {
      const res: any = await api.testProxies(80)
      const results = (res as any)?.data || []
      const alive = results.filter((r: any) => r.ok).length
      await refresh()
      setMessage(`${alive}/${results.length} proxies ativos.`)
    } catch (e: any) {
      setMessage(e?.message || "Falha ao testar proxies.")
    } finally {
      setTesting(false)
    }
  }

  const handleRemove = async (url: string) => {
    try {
      await api.removeProxy(url)
      await refresh()
    } catch {}
  }

  const healthy = entries.filter((e) => e.ok !== false && e.fails < 3).length

  return (
    <div className="rounded-2xl border border-border/40 bg-card/40 p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10">
            <Globe size={18} className="text-emerald-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Proxies</h3>
            <p className="text-[11px] text-muted-foreground">
              {healthy} saudáveis de {entries.length} · {status?.enabled === false ? 'rotação desativada' : 'rotação automática ativa no boot'}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className={status?.enabled === false ? "h-8 text-muted-foreground" : "h-8 border-emerald-500/30 text-emerald-300"}
            onClick={toggleProxy}
            disabled={loading}
          >
            {status?.enabled === false ? <ShieldOff size={14} className="mr-1.5" /> : <ShieldCheck size={14} className="mr-1.5" />}
            {status?.enabled === false ? 'Ativar' : 'Ativo'}
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={handleFetchFree} disabled={loading}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} className="mr-1.5" />}
            Buscar grátis
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={handleTest} disabled={testing || entries.length === 0}>
            {testing ? <Loader2 size={14} className="animate-spin" /> : <Activity size={14} className="mr-1.5" />}
            Testar
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="http://user:pass@host:port (um por linha)"
          className="h-10 bg-background/50 font-mono text-xs"
        />
        <Button size="sm" className="h-10 px-4" onClick={handleAdd} disabled={loading || !input.trim()}>
          <Plus size={14} className="mr-1.5" /> Adicionar
        </Button>
      </div>

      {message && <p className="mt-2 text-xs text-muted-foreground">{message}</p>}

      {entries.length > 0 && (
        <div className="mt-4 max-h-56 space-y-1.5 overflow-auto pr-1">
          {entries.slice(0, 200).map((entry) => (
            <div key={entry.url} className="flex items-center gap-3 rounded-lg border border-border/20 bg-background/30 px-3 py-2">
              <span
                className={
                  entry.ok === true
                    ? "h-2 w-2 rounded-full bg-emerald-500"
                    : entry.ok === false
                      ? "h-2 w-2 rounded-full bg-red-500"
                      : "h-2 w-2 rounded-full bg-yellow-500"
                }
              />
              <span className="flex-1 truncate font-mono text-[11px]">{entry.url}</span>
              {entry.latency != null && (
                <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Zap size={10} /> {entry.latency}ms
                </span>
              )}
              <button onClick={() => handleRemove(entry.url)} className="text-muted-foreground transition-colors hover:text-red-400">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          {entries.length > 200 && <p className="pt-1 text-[10px] text-muted-foreground">+{entries.length - 200} ocultos</p>}
        </div>
      )}
    </div>
  )
}
