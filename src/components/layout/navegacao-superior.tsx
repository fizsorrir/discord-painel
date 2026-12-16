

import { useLocation } from "react-router-dom"
import { Link } from "react-router-dom"
import { ChevronRight, Home, Minus, Square, X, Command } from "lucide-react"
import { useWebSocket } from "@/hooks/use-websocket"
import { cn } from "@/lib/utils"

interface ItemBreadcrumb {
  titulo: string
  href: string
}

const mapaRotas: Record<string, string> = {
  "": "Visão Geral",
  "tokens": "Tokens",
  "logs": "Logs",
  "limpar-dm": "Limpar DM",
  "limpar-dm-amigos": "Limpar DM dos Amigos",
  "limpar-dms": "Limpar DMs Abertas",
  "remover-amigos": "Remover Amigos",
  "sair-servidores": "Sair de Servidores",
  "fechar-dms": "Fechar DMs",
  "abrir-dms": "Abrir DMs",
  "desconectar-call": "Desconectar Call",
  "mover-call": "Mover Call",
  "farm-call": "Farm Call",
  "mutar-call": "Mutar Call",
  "ensurdecer-call": "Ensurdecer Call",
  "listar-call": "Listar Call",
  "elevador": "Elevador",
  "coleira": "Coleira",
  "proteger-user": "Proteger User",
  "silenciar-call": "Silenciar Call",
  "clonar-servidor": "Clonar Servidor",
  "server-info": "Server Info",
  "user-info": "User Info",
  "scraper-icones": "Scraper Ícones",
  "rich-presence": "Rich Presence",
  "zaralho-nickname": "Zaralho Nickname",
  "analytics": "Analytics",
  "monitoramento": "OSINT",
  "config": "Configuração OSINT",
  "osint": "Perfil Público",
  "configuracoes": "Configurações",
  "server-nuke": "Server Nuke / Raid",
  "seguir-usuario": "Seguir Usuário",
}

export function NavegacaoSuperior() {
  const caminhoAtual = useLocation().pathname
  const segmentos = caminhoAtual.split("/").filter(Boolean)
  const { connected } = useWebSocket()

  const gerarBreadcrumbs = (): ItemBreadcrumb[] => {
    const breadcrumbs: ItemBreadcrumb[] = [
      { titulo: "Início", href: "/" }
    ]

    let caminhoAcumulado = ""
    segmentos.forEach((segmento) => {
      caminhoAcumulado += `/${segmento}`
      const titulo = mapaRotas[segmento] || segmento
      breadcrumbs.push({ titulo, href: caminhoAcumulado })
    })

    return breadcrumbs
  }

  const breadcrumbs = gerarBreadcrumbs()
  const paginaAtual = breadcrumbs[breadcrumbs.length - 1]?.titulo || "Visão Geral"

  return (
    <header
      className="premium-topbar sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border px-6 backdrop-blur-xl"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <div className="flex flex-col gap-0.5">
        <nav className="flex items-center gap-1.5 text-[11px]">
          {breadcrumbs.map((item, indice) => (
            <div key={item.href} className="flex items-center gap-1.5">
              {indice === 0 ? (
                <Link
                  to={item.href}
                  className="flex items-center gap-1 text-muted-foreground/70 transition-colors hover:text-primary"
                  style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                >
                  <Home size={12} />
                </Link>
              ) : indice < breadcrumbs.length - 1 ? (
                <Link
                  to={item.href}
                  className="text-muted-foreground/70 transition-colors hover:text-primary"
                  style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                >
                  {item.titulo}
                </Link>
              ) : (
                <span className="font-semibold text-foreground/90">
                  {item.titulo}
                </span>
              )}
              {indice < breadcrumbs.length - 1 && (
                <ChevronRight size={11} className="text-muted-foreground/30" />
              )}
            </div>
          ))}
        </nav>
        <h1 className="flex items-center gap-2 text-[17px] font-bold tracking-tight text-foreground">
          {paginaAtual}
        </h1>
      </div>

      <div className="flex items-center gap-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <div className={cn(
          "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-widest",
          connected
            ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
            : "border-yellow-500/20 bg-yellow-500/10 text-yellow-300"
        )}>
          <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-yellow-400")} />
          {connected ? 'Ao vivo' : 'Reconectando'}
        </div>

        <button
          onClick={() => window.dispatchEvent(new CustomEvent("hell:command-palette"))}
          className="hidden items-center gap-1.5 rounded-lg border border-border/50 bg-background/40 px-2.5 py-1.5 text-[10px] font-semibold text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground md:flex"
          title="Abrir paleta de comandos"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <Command size={11} /> Ctrl K
        </button>

        {typeof window !== 'undefined' && window.electronAPI && (
          <div className="ml-1 flex items-center gap-0.5">
            <button
              onClick={() => window.electronAPI?.window.minimize()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Minus size={13} />
            </button>
            <button
              onClick={() => window.electronAPI?.window.maximize()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Square size={11} />
            </button>
            <button
              onClick={() => window.electronAPI?.window.close()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/80 hover:text-white"
            >
              <X size={13} />
            </button>
          </div>
        )}
      </div>
    </header>
  )
}
