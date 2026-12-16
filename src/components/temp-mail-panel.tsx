import { useEffect, useRef, useState } from "react"
import {
  Mail, Plus, Loader2, RefreshCw, Trash2, Copy, Check, Inbox, ExternalLink,
  KeyRound, MailOpen, X, AlertCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api-client"
import { cn } from "@/lib/utils"

interface TempInbox {
  id: string
  email: string
  provider: string
  createdAt: string
  label?: string
  note?: string
}

interface TempMessage {
  id: string
  from: string
  subject: string
  excerpt: string
  timestamp: number
  read: boolean
  bodyText?: string
  codes?: string[]
  links?: string[]
}

export function TempMailPanel() {
  const [inboxes, setInboxes] = useState<TempInbox[]>([])
  const [selected, setSelected] = useState<TempInbox | null>(null)
  const [messages, setMessages] = useState<TempMessage[]>([])
  const [openMessage, setOpenMessage] = useState<TempMessage | null>(null)
  const [label, setLabel] = useState("")
  const [providers, setProviders] = useState<any[]>([])
  const [provider, setProvider] = useState("mailtm")
  const [domain, setDomain] = useState("")
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState("")
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const copy = (value: string) => {
    navigator.clipboard.writeText(value)
    setCopied(value)
    setTimeout(() => setCopied(""), 1500)
  }

  const loadInboxes = async (keep?: string) => {
    try {
      const res: any = await api.listTempInboxes()
      const list = (res?.data || []) as TempInbox[]
      setInboxes(list)
      const current = keep || selected?.id
      if (current) {
        const found = list.find((item) => item.id === current)
        if (found) setSelected(found)
      } else if (list[0]) {
        setSelected(list[0])
      }
    } catch (e: any) {
      setError(e?.message || "Falha ao listar caixas")
    } finally {
      setLoading(false)
    }
  }

  const loadMessages = async (inbox: TempInbox, silent = false) => {
    if (!silent) setRefreshing(true)
    try {
      const res: any = await api.getTempInbox(inbox.id)
      setMessages((res?.data?.messages || []) as TempMessage[])
      setError("")
    } catch (e: any) {
      if (!silent) setError(e?.message || "Falha ao ler inbox")
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    loadInboxes()
    api.getTempEmailProviders()
      .then((res: any) => {
        const list = (res?.data || []) as any[]
        setProviders(list)
        const preferred = list.find((item) => item.recommended) || list[0]
        if (preferred) {
          setProvider(preferred.id)
          setDomain(preferred.domains?.[0] || "")
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (!selected) return
    loadMessages(selected)
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = setInterval(() => loadMessages(selected, true), 12_000)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id])

  const handleCreate = async () => {
    setCreating(true)
    setError("")
    try {
      const res: any = await api.createTempInbox(label.trim() || undefined, provider, domain || undefined)
      const inbox = res?.data as TempInbox
      setLabel("")
      await loadInboxes(inbox?.id)
      if (inbox) setSelected(inbox)
    } catch (e: any) {
      setError(e?.message || "Falha ao criar e-mail temporário")
    } finally {
      setCreating(false)
    }
  }

  const changeProvider = (id: string) => {
    setProvider(id)
    const found = providers.find((item) => item.id === id)
    setDomain(found?.domains?.[0] || "")
  }

  const handleRead = async (message: TempMessage) => {
    if (!selected) return
    setReading(true)
    try {
      const res: any = await api.readTempMessage(selected.id, message.id)
      setOpenMessage(res?.data as TempMessage)
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, read: true } : m)))
    } catch (e: any) {
      setError(e?.message || "Falha ao abrir mensagem")
    } finally {
      setReading(false)
    }
  }

  const handleDelete = async (inbox: TempInbox) => {
    try {
      await api.deleteTempInbox(inbox.id)
      setSelected(null)
      setMessages([])
      await loadInboxes()
    } catch (e: any) {
      setError(e?.message || "Falha ao remover caixa")
    }
  }

  return (
    <div className="premium-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-400">
            <Mail size={17} />
          </div>
          <div>
            <h3 className="text-sm font-bold">E-mails temporários</h3>
            <p className="text-[11px] text-muted-foreground">
              Crie caixas para contas alt e leia códigos de verificação sem sair do painel.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-widest text-muted-foreground">Provedor</label>
            <select
              value={provider}
              onChange={(e) => changeProvider(e.target.value)}
              className="h-9 rounded-lg border border-border bg-background/50 px-2 text-[11px] font-bold"
            >
              {providers.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </div>
          {(provider === "mailtm" || provider === "mailgw") && (
            <div>
              <label className="mb-1 block text-[9px] font-bold uppercase tracking-widest text-muted-foreground">Domínio</label>
              <select
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="h-9 max-w-[190px] rounded-lg border border-border bg-background/50 px-2 font-mono text-[11px]"
              >
                {(providers.find((item) => item.id === provider)?.domains || []).map((item: string) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-widest text-muted-foreground">Nome</label>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={provider === "gmail-alias" ? "seugmail" : "opcional"}
              className="h-9 w-28 bg-background/50 text-xs"
            />
          </div>
          <Button size="sm" className="h-9" onClick={handleCreate} disabled={creating}>
            {creating ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Plus size={14} className="mr-1.5" />}
            Criar e-mail
          </Button>
        </div>
      </div>

      {(() => {
        const current = providers.find((item) => item.id === provider)
        if (!current) return null
        const fallback = provider === "temp-mail.asia"
        return (
          <div className={`flex items-start gap-2 border-b px-5 py-2 text-[10px] ${
            fallback ? "border-amber-500/20 bg-amber-500/5 text-amber-300" : "border-border/40 bg-secondary/10 text-muted-foreground"
          }`}>
            <AlertCircle size={12} className="mt-0.5 shrink-0" />
            <span>
              {current.description}
              {provider === "mailtm" || provider === "mailgw"
                ? " Para Discord, prefira domínios que não estejam na lista de bloqueio; se um falhar, crie outra caixa em outro domínio."
                : ""}
            </span>
          </div>
        )
      })()}

      {error && (
        <div className="flex items-center gap-2 border-b border-red-500/20 bg-red-500/5 px-5 py-2 text-[11px] text-red-300">
          <AlertCircle size={12} /> {error}
        </div>
      )}

      <div className="grid gap-0 md:grid-cols-[240px_1fr]">
        <div className="border-b border-border/40 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Caixas ({inboxes.length})
            </span>
            <button onClick={() => loadInboxes()} className="text-muted-foreground transition-colors hover:text-foreground">
              <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
          <div className="max-h-[240px] space-y-1 overflow-auto px-2 pb-3">
            {inboxes.length === 0 && !loading && (
              <p className="px-2 py-6 text-center text-[11px] text-muted-foreground">
                Nenhuma caixa criada ainda.
              </p>
            )}
            {inboxes.map((inbox) => (
              <button
                key={inbox.id}
                onClick={() => setSelected(inbox)}
                className={cn(
                  "group flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-all",
                  selected?.id === inbox.id
                    ? "border-primary/35 bg-primary/10"
                    : "border-transparent hover:bg-white/5",
                )}
              >
                <Inbox size={13} className={selected?.id === inbox.id ? "text-primary" : "text-muted-foreground"} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[10px] text-foreground">{inbox.email}</p>
                  <p className="text-[9px] text-muted-foreground">{inbox.label || "sem etiqueta"}</p>
                </div>
                <span
                  onClick={(e) => { e.stopPropagation(); copy(inbox.email) }}
                  className="text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                >
                  {copied === inbox.email ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                </span>
                <span
                  onClick={(e) => { e.stopPropagation(); handleDelete(inbox) }}
                  className="text-muted-foreground opacity-0 transition-opacity hover:text-red-400 group-hover:opacity-100"
                >
                  <Trash2 size={12} />
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="min-w-0">
          {!selected ? (
            <div className="flex h-[240px] flex-col items-center justify-center gap-2 text-center">
              <Mail size={26} className="text-muted-foreground/40" />
              <p className="text-[11px] text-muted-foreground">Selecione ou crie uma caixa para ver a inbox.</p>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center gap-2 border-b border-border/40 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[11px] text-foreground">{selected.email}</p>
                  <p className="text-[9px] uppercase tracking-widest text-muted-foreground">
                    {selected.provider} · atualiza a cada 12s
                  </p>
                </div>
                <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={() => copy(selected.email)}>
                  {copied === selected.email ? <Check size={11} className="mr-1" /> : <Copy size={11} className="mr-1" />}
                  Copiar
                </Button>
                <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={() => loadMessages(selected)} disabled={refreshing}>
                  {refreshing ? <Loader2 size={11} className="mr-1 animate-spin" /> : <RefreshCw size={11} className="mr-1" />}
                  Atualizar
                </Button>
              </div>

              <div className="max-h-[240px] divide-y divide-border/30 overflow-auto">
                {messages.length === 0 && !refreshing && (
                  <p className="px-4 py-10 text-center text-[11px] text-muted-foreground">
                    {selected.provider === "gmail-alias"
                      ? "Este alias entrega na sua caixa Gmail real. Abra o Gmail e procure pela mensagem do Discord."
                      : "Nenhuma mensagem ainda. Use este e-mail para criar a conta e aguarde o código."}
                  </p>
                )}
                {messages.map((message) => (
                  <button
                    key={message.id}
                    onClick={() => handleRead(message)}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/5"
                  >
                    <MailOpen size={13} className={message.read ? "mt-1 text-muted-foreground/50" : "mt-1 text-primary"} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className={cn("truncate text-[11px]", message.read ? "text-muted-foreground" : "font-bold text-foreground")}>
                          {message.subject}
                        </p>
                        <span className="ml-auto shrink-0 text-[9px] text-muted-foreground">
                          {new Date(message.timestamp).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{message.from}</p>
                      <p className="mt-0.5 line-clamp-1 text-[10px] text-muted-foreground/80">{message.excerpt}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {openMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={() => setOpenMessage(null)}>
          <div className="max-h-[80vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-border p-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{openMessage.subject}</p>
                <p className="truncate text-[10px] text-muted-foreground">{openMessage.from}</p>
              </div>
              <button onClick={() => setOpenMessage(null)} className="text-muted-foreground hover:text-foreground">
                <X size={16} />
              </button>
            </div>
            <div className="max-h-[52vh] space-y-3 overflow-auto p-4">
              {!!openMessage.codes?.length && (
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-primary">
                    <KeyRound size={12} /> Códigos detectados
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {openMessage.codes.map((code) => (
                      <button
                        key={code}
                        onClick={() => copy(code)}
                        className="rounded-lg border border-primary/30 bg-background/60 px-3 py-1.5 font-mono text-sm font-bold text-foreground hover:bg-primary/10"
                      >
                        {code} {copied === code ? <Check size={11} className="ml-1 inline text-emerald-400" /> : <Copy size={11} className="ml-1 inline" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!!openMessage.links?.length && (
                <div className="rounded-xl border border-border bg-secondary/20 p-3">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Links</p>
                  <div className="space-y-1">
                    {openMessage.links.map((link) => (
                      <a key={link} href={link} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-[11px] text-primary hover:underline">
                        <ExternalLink size={10} /> {link}
                      </a>
                    ))}
                  </div>
                </div>
              )}
              <pre className="whitespace-pre-wrap break-words rounded-xl border border-border bg-background/40 p-3 font-sans text-[12px] leading-relaxed text-foreground/90">
                {openMessage.bodyText || openMessage.excerpt}
              </pre>
            </div>
            <div className="flex justify-between border-t border-border p-3">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-[11px]"
                onClick={() => copy(openMessage.bodyText || openMessage.excerpt)}
              >
                <Copy size={12} className="mr-1.5" /> Copiar conteúdo
              </Button>
              <Button size="sm" className="h-8 text-[11px]" onClick={() => setOpenMessage(null)}>
                Fechar
              </Button>
            </div>
          </div>
        </div>
      )}

      {reading && (
        <div className="pointer-events-none fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl border border-border bg-card/95 px-4 py-2 text-xs text-muted-foreground shadow-xl">
          <Loader2 size={13} className="animate-spin" /> Abrindo mensagem...
        </div>
      )}
    </div>
  )
}
