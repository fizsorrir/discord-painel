import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Activity,
  Archive,
  BarChart3,
  Copy,
  Eye,
  Gamepad2,
  Image,
  LayoutDashboard,
  ListTodo,
  LogOut,
  MessageSquare,
  MicOff,
  MoveRight,
  Package,
  PhoneOff,
  Radio,
  Search,
  Settings,
  Shield,
  Skull,
  Sparkles,
  Terminal,
  Timer,
  Trash2,
  User,
  UserMinus,
  UserSearch,
  Users,
  VolumeX,
  Wrench,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"

interface Comando {
  href: string
  label: string
  group: string
  icon: React.ReactNode
  keywords?: string
}

const COMANDOS: Comando[] = [
  { href: "/", label: "Visão Geral", group: "Geral", icon: <LayoutDashboard size={15} />, keywords: "home dashboard inicio painel" },
  { href: "/perfil", label: "Perfil", group: "Geral", icon: <User size={15} />, keywords: "conta avatar banner status device" },
  { href: "/analytics", label: "Analytics", group: "Geral", icon: <BarChart3 size={15} />, keywords: "estatisticas graficos atividade" },
  { href: "/controle-exercito", label: "Gerenciar Contas", group: "Conta", icon: <Users size={15} />, keywords: "contas pool voz massivo exercito" },
  { href: "/limpar-dm", label: "Limpar DM", group: "Mensagens", icon: <Trash2 size={15} />, keywords: "mensagens apagar limpar" },
  { href: "/limpar-dm-amigos", label: "Limpar DM dos Amigos", group: "Mensagens", icon: <Trash2 size={15} />, keywords: "amigos mensagens" },
  { href: "/limpar-dms", label: "Limpar DMs Abertas", group: "Mensagens", icon: <MessageSquare size={15} />, keywords: "dms abertas" },
  { href: "/limpar-package", label: "Limpar Package", group: "Mensagens", icon: <Package size={15} />, keywords: "package presentes" },
  { href: "/fechar-dms", label: "Fechar DMs", group: "Mensagens", icon: <PhoneOff size={15} />, keywords: "fechar dms" },
  { href: "/remover-amigos", label: "Remover Amigos", group: "Conta", icon: <UserMinus size={15} />, keywords: "amigos remover" },
  { href: "/sair-servidores", label: "Sair de Servidores", group: "Conta", icon: <LogOut size={15} />, keywords: "servidores sair" },
  { href: "/clonar-servidor", label: "Clonar Servidor", group: "Conta", icon: <Copy size={15} />, keywords: "clonar backup servidor" },
  { href: "/scraper-icones", label: "Scraper Ícones", group: "Conta", icon: <Image size={15} />, keywords: "icones imagens scraper" },
  { href: "/desconectar-call", label: "Desconectar Call", group: "Call", icon: <PhoneOff size={15} />, keywords: "voz call sair" },
  { href: "/mover-call", label: "Mover Call", group: "Call", icon: <MoveRight size={15} />, keywords: "voz mover canal" },
  { href: "/farm-call", label: "Farm Call", group: "Call", icon: <Timer size={15} />, keywords: "voz farm tempo" },
  { href: "/mutar-call", label: "Mutar Call", group: "Call", icon: <MicOff size={15} />, keywords: "voz mutar" },
  { href: "/ensurdecer-call", label: "Ensurdecer Call", group: "Call", icon: <VolumeX size={15} />, keywords: "voz ensurdecer" },
  { href: "/listar-call", label: "Listar Call", group: "Call", icon: <Users size={15} />, keywords: "voz listar membros" },
  { href: "/elevador", label: "Elevador", group: "Call", icon: <MoveRight size={15} />, keywords: "voz mover elevador" },
  { href: "/coleira", label: "Coleira", group: "Call", icon: <Shield size={15} />, keywords: "voz proteger prender" },
  { href: "/proteger-user", label: "Proteger User", group: "Call", icon: <Shield size={15} />, keywords: "voz proteger" },
  { href: "/tormentar", label: "Tormentar", group: "Call", icon: <Activity size={15} />, keywords: "voz tormentar" },
  { href: "/seguir-usuario", label: "Seguir Usuário", group: "Call", icon: <UserSearch size={15} />, keywords: "voz seguir user" },
  { href: "/osint", label: "Deep OSINT", group: "OSINT", icon: <Eye size={15} />, keywords: "osint dossie perfil investigacao" },
  { href: "/monitoramento", label: "Monitoramento ao Vivo", group: "OSINT", icon: <Radio size={15} />, keywords: "monitorar voz presenca tempo real" },
  { href: "/monitoramento/config", label: "Configuração OSINT", group: "OSINT", icon: <Settings size={15} />, keywords: "monitoramento configurar contas alvos" },
  { href: "/server-nuke", label: "Server Nuke / Raid", group: "Ofensiva", icon: <Skull size={15} />, keywords: "nuke raid bot" },
  { href: "/backups", label: "Backups", group: "Dados", icon: <Archive size={15} />, keywords: "backup dados" },
  { href: "/tasks", label: "Tasks", group: "Sistema", icon: <ListTodo size={15} />, keywords: "tarefas tasks" },
  { href: "/terminal", label: "Terminal", group: "Sistema", icon: <Terminal size={15} />, keywords: "terminal console" },
  { href: "/rpc", label: "Rich Presence", group: "Sistema", icon: <Gamepad2 size={15} />, keywords: "rpc presenca jogo" },
  { href: "/configuracoes", label: "Configurações", group: "Sistema", icon: <Wrench size={15} />, keywords: "config tema aparencia background" },
]

const GRUPOS = ["Geral", "OSINT", "Call", "Conta", "Mensagens", "Ofensiva", "Dados", "Sistema"]

function normalizar(texto: string) {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
}

export function CommandPalette() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const filtrados = useMemo(() => {
    const q = normalizar(query.trim())
    if (!q) return COMANDOS
    return COMANDOS.filter((c) => {
      const alvo = normalizar(`${c.label} ${c.group} ${c.keywords || ""} ${c.href}`)
      return q.split(/\s+/).every((parte) => alvo.includes(parte))
    })
  }, [query])

  useEffect(() => {
    if (active >= filtrados.length) setActive(0)
  }, [filtrados.length, active])

  useEffect(() => {
    const abrir = () => {
      setOpen(true)
      setQuery("")
      setActive(0)
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((prev) => {
          if (prev) return false
          setQuery("")
          setActive(0)
          return true
        })
      }
      // Botão/atalho global disparado pela barra superior.
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("hell:command-palette", abrir)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("hell:command-palette", abrir)
    }
  }, [])

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: "nearest" })
  }, [active])

  if (!open) return null

  const executar = (cmd: Comando) => {
    setOpen(false)
    navigate(cmd.href)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActive((v) => (filtrados.length ? (v + 1) % filtrados.length : 0))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((v) => (filtrados.length ? (v - 1 + filtrados.length) % filtrados.length : 0))
    } else if (e.key === "Enter") {
      e.preventDefault()
      const cmd = filtrados[active]
      if (cmd) executar(cmd)
    }
  }

  let cursor = -1
  const gruposVisiveis = GRUPOS.map((grupo) => {
    const itens = filtrados.filter((c) => c.group === grupo)
    return { grupo, itens }
  }).filter((g) => g.itens.length > 0)

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-md animate-in fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div className="palette-shell w-full max-w-xl animate-in zoom-in-95 slide-in-from-top-2 duration-150">
        <div className="flex items-center gap-3 border-b border-border/60 px-4 py-3">
          <Search size={16} className="shrink-0 text-primary" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            placeholder="Buscar página, ferramenta ou conta..."
            className="h-7 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
          />
          <button
            onClick={() => setOpen(false)}
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="Fechar"
          >
            <X size={13} />
          </button>
        </div>

        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
          {filtrados.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <Search size={22} className="text-muted-foreground/40" />
              <p className="text-sm font-semibold text-foreground/80">Nada encontrado</p>
              <p className="text-xs text-muted-foreground">Tente "voz", "osint", "perfil" ou "nuke".</p>
            </div>
          ) : (
            gruposVisiveis.map(({ grupo, itens }) => (
              <div key={grupo} className="mb-1">
                <p className="px-2 pb-1 pt-2 text-[9px] font-black uppercase tracking-[0.2em] text-muted-foreground/60">
                  {grupo}
                </p>
                {itens.map((cmd) => {
                  cursor += 1
                  const idx = cursor
                  return (
                    <button
                      key={cmd.href}
                      data-index={idx}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => executar(cmd)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors",
                        active === idx ? "bg-primary/12 text-foreground" : "text-muted-foreground hover:bg-secondary/40",
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/40",
                          active === idx ? "border-primary/30 bg-primary/10 text-primary" : "bg-background/40",
                        )}
                      >
                        {cmd.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold">{cmd.label}</span>
                        <span className="block truncate font-mono text-[10px] text-muted-foreground/70">{cmd.href}</span>
                      </span>
                      {active === idx && <span className="kbd shrink-0">↵</span>}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border/60 px-4 py-2 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-2">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span>
            navegar
            <span className="kbd">↵</span>
            abrir
          </span>
          <span className="flex items-center gap-1.5 text-primary/70">
            <Sparkles size={10} /> {filtrados.length} comandos
          </span>
        </div>
      </div>
    </div>
  )
}
