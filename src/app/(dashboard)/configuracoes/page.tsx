
import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Palette,
  Save,
  Loader2,
  Bell,
  BellOff,
  FolderOpen,
  HardDrive,
  Monitor,
  Wrench,
  X,
  Trash2,
  AlertTriangle,
  Sparkles,
  Grid3x3,
  Type,
  Square,
  Image as ImageIcon,
  ShieldCheck,
  Link2,
  Timer,
  ShieldAlert,
} from "lucide-react"
import { api } from "@/lib/api-client"
import { ProxyManager } from "@/components/proxy-manager"
import { aplicarCorPainel, aplicarAparencia, aplicarTema, resetarTema, aplicarFundo } from "@/hooks/use-cor-painel"
import { TEMAS, getTema } from "@/lib/themes"
import { ColorPicker } from "@/components/ui/color-picker"
import { ThemePickerModal } from "@/components/theme-picker-modal"
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import type { AppSettings } from "@/types/api"

const DELAY_OPTIONS = [
  { value: 100, label: "100ms", desc: "Turbo" },
  { value: 150, label: "150ms", desc: "Rápido" },
  { value: 250, label: "250ms", desc: "Equilibrado" },
  { value: 500, label: "500ms", desc: "Conservador" },
]

export default function PaginaConfiguracoes() {
  const [settings, setSettings] = useState<Partial<AppSettings>>({
    corPainel: "#ff2f55",
    tema: "how-is-hell",
    delay: 150,
    aguardarFetch: true,
    aparencia: {
      bloomIntensidade: "normal",
      estiloCards: "flat",
      tamanhoFonte: "normal",
      mostrarGrade: true,
    },
    general: {
      language: "pt-BR",
      notifications: true,
      minimizeToTray: true,
      logLevel: "info",
    },
    storage: {
      backupsDir: "",
      logsDir: "",
    },
    safety: {
      enabled: true,
      minDelay: 900,
      maxDelay: 2400,
      cooldownEvery: 120,
      cooldownMs: 90000,
      presenceRotation: true,
      presenceMinMinutes: 12,
      presenceMaxMinutes: 35,
      autoPauseOnRateLimit: true,
      maxActionsPerHour: 1200,
      typingSimulation: true,
    },
    background: {
      mode: "none",
      url: "",
      path: "",
      opacity: 0.35,
      blur: 6,
      dim: 0.55,
    },
  })
  const [salvando, setSalvando] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [customDelay, setCustomDelay] = useState(false)
  const savedSettings = useRef<string>("")

  const hasChanges = JSON.stringify(settings) !== savedSettings.current

  useEffect(() => {
    api.getSettings()
      .then((res) => {
        const data = res.data as Partial<AppSettings>
        setSettings(data)
        savedSettings.current = JSON.stringify(data)
        if (data.delay && !DELAY_OPTIONS.some((o) => o.value === data.delay)) {
          setCustomDelay(true)
        }
      })
      .catch(() => {})
      .finally(() => setCarregando(false))
  }, [])

  const handleSave = async () => {
    setSalvando(true)
    try {
      await api.updateSettings(settings)
      const temaId = settings.tema || 'custom'
      if (temaId === 'custom' || temaId === 'padrao') {
        resetarTema()
        if (temaId === 'custom' && settings.corPainel) aplicarCorPainel(settings.corPainel)
      } else {
        const tema = getTema(temaId)
        if (tema) aplicarTema(tema)
      }
      if (settings.aparencia) aplicarAparencia(settings.aparencia)
      aplicarFundo(settings.background)
      savedSettings.current = JSON.stringify(settings)
    } catch {} finally {
      setSalvando(false)
    }
  }

  const updateGeneral = (key: string, value: unknown) => {
    setSettings((s) => ({
      ...s,
      general: { ...s.general!, [key]: value } as AppSettings["general"],
    }))
  }

  const updateAparencia = (key: string, value: unknown) => {
    setSettings((s) => {
      const novaAparencia = { ...s.aparencia!, [key]: value } as AppSettings["aparencia"]
      aplicarAparencia(novaAparencia)
      return { ...s, aparencia: novaAparencia }
    })
  }

  const updateSafety = (key: string, value: unknown) => {
    setSettings((s) => ({
      ...s,
      safety: { ...s.safety!, [key]: value } as AppSettings["safety"],
    }))
  }

  const backgroundSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const persistBackground = (background: AppSettings["background"]) => {
    if (backgroundSaveRef.current) clearTimeout(backgroundSaveRef.current)
    backgroundSaveRef.current = setTimeout(() => {
      api.updateSettings({ background }).catch(() => {})
    }, 700)
  }

  const updateBackground = (patch: Partial<AppSettings["background"]>) => {
    setSettings((s) => {
      const next = { ...s.background!, ...patch } as AppSettings["background"]
      aplicarFundo(next)
      persistBackground(next)
      return { ...s, background: next }
    })
  }

  const pickBackground = async () => {
    const file = await window.electronAPI?.dialog.openFile([
      { name: "Imagens", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] },
    ])
    if (file) updateBackground({ mode: "local", path: file })
  }

  const pickDirectory = async (key: "backupsDir" | "logsDir") => {
    const dir = await window.electronAPI?.dialog.openDirectory()
    if (dir) {
      setSettings((s) => ({
        ...s,
        storage: { ...s.storage!, [key]: dir } as AppSettings["storage"],
      }))
    }
  }

  const Toggle = ({ ativado, aoAlternar }: { ativado: boolean; aoAlternar: () => void }) => (
    <button
      onClick={aoAlternar}
      className={`relative h-6 w-11 rounded-full transition-colors ${
        ativado ? "bg-primary" : "bg-secondary"
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-foreground transition-transform ${
          ativado ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  )

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={32} className="animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-foreground">Configurações</h1>
        <p className="text-sm text-muted-foreground">Gerencie todas as configurações do How is Hell</p>
      </div>

      <div className="rounded-xl border border-border bg-card/40 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/10">
            <Palette size={18} className="text-purple-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Aparência</h2>
            <p className="text-xs text-muted-foreground">Personalize as cores e o visual do painel</p>
          </div>
        </div>

        <div className="space-y-6">
          <div>
            <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-3 block">
              Tema
            </label>
            <ThemePickerModal
              tema={settings.tema ?? "custom"}
              corPainel={settings.corPainel ?? "#ffffff"}
              background={settings.background}
              onBackgroundChange={updateBackground}
              onPickBackground={pickBackground}
              onSelectTema={(temaId) => {
                setSettings((s) => ({ ...s, tema: temaId }))
                if (temaId === 'custom' || temaId === 'padrao') {
                  resetarTema()
                  if (temaId === 'custom' && settings.corPainel) aplicarCorPainel(settings.corPainel)
                } else {
                  const t = getTema(temaId)
                  if (t) aplicarTema(t)
                }
              }}
              onSelectCor={(cor) => {
                setSettings((s) => ({ ...s, corPainel: cor }))
                resetarTema()
                aplicarCorPainel(cor)
              }}
            />
          </div>

          <div className="border-t border-border" />

          <div>
            <div className="flex items-center gap-2 mb-3">
              <Sparkles size={14} className="text-muted-foreground" />
              <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Intensidade do Bloom
              </label>
            </div>
            <p className="text-xs text-muted-foreground mb-3">Controla o brilho das luzes de fundo</p>
            <div className="grid grid-cols-4 gap-2">
              {([
                { value: "desligado", label: "Desligado", desc: "Sem efeito" },
                { value: "sutil", label: "Sutil", desc: "Discreto" },
                { value: "normal", label: "Normal", desc: "Padrão" },
                { value: "intenso", label: "Intenso", desc: "Vibrante" },
              ] as const).map((opt) => {
                const selected = settings.aparencia?.bloomIntensidade === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => updateAparencia("bloomIntensidade", opt.value)}
                    className={`flex flex-col items-center rounded-lg border p-3 transition-all ${
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                    }`}
                  >
                    <span className="text-sm font-semibold">{opt.label}</span>
                    <span className="text-[10px]">{opt.desc}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-border" />

          <div>
            <div className="flex items-center gap-2 mb-3">
              <Square size={14} className="text-muted-foreground" />
              <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Estilo dos Cards
              </label>
            </div>
            <p className="text-xs text-muted-foreground mb-3">Visual dos painéis e seções</p>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: "flat", label: "Flat", desc: "Sólido" },
                { value: "glass", label: "Glass", desc: "Transparente" },
                { value: "bordered", label: "Bordered", desc: "Destaque" },
              ] as const).map((opt) => {
                const selected = settings.aparencia?.estiloCards === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => updateAparencia("estiloCards", opt.value)}
                    className={`flex flex-col items-center rounded-lg border p-3 transition-all ${
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                    }`}
                  >
                    <span className="text-sm font-semibold">{opt.label}</span>
                    <span className="text-[10px]">{opt.desc}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-border" />

          <div>
            <div className="flex items-center gap-2 mb-3">
              <Type size={14} className="text-muted-foreground" />
              <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Tamanho da Fonte
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: "pequeno", label: "Pequeno", desc: "14px" },
                { value: "normal", label: "Normal", desc: "16px" },
                { value: "grande", label: "Grande", desc: "18px" },
              ] as const).map((opt) => {
                const selected = settings.aparencia?.tamanhoFonte === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => updateAparencia("tamanhoFonte", opt.value)}
                    className={`flex flex-col items-center rounded-lg border p-3 transition-all ${
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                    }`}
                  >
                    <span className="text-sm font-semibold">{opt.label}</span>
                    <span className="text-[10px]">{opt.desc}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-border" />

          <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
            <div className="flex items-center gap-3">
              <Grid3x3 size={16} className={settings.aparencia?.mostrarGrade ? "text-primary" : "text-muted-foreground"} />
              <div>
                <p className="text-sm font-medium text-foreground">Grade de fundo</p>
                <p className="text-xs text-muted-foreground">Exibe uma grade sutil no plano de fundo</p>
              </div>
            </div>
            <Toggle
              ativado={settings.aparencia?.mostrarGrade ?? true}
              aoAlternar={() => updateAparencia("mostrarGrade", !settings.aparencia?.mostrarGrade)}
            />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card/40 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10">
            <ImageIcon size={18} className="text-sky-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Plano de fundo</h2>
            <p className="text-xs text-muted-foreground">Use uma imagem local ou um link (Imgur, etc.) atrás de todo o painel</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {([
              { value: "none", label: "Nenhum", desc: "Só o tema" },
              { value: "url", label: "Link", desc: "Imgur / URL" },
              { value: "local", label: "Arquivo", desc: "Imagem local" },
            ] as const).map((opt) => (
              <button
                key={opt.value}
                onClick={() => updateBackground({ mode: opt.value })}
                className={`rounded-lg border p-3 text-center transition-all ${
                  settings.background?.mode === opt.value
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                }`}
              >
                <span className="block text-sm font-semibold">{opt.label}</span>
                <span className="block text-[10px]">{opt.desc}</span>
              </button>
            ))}
          </div>

          {settings.background?.mode === "url" && (
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={settings.background?.url || ""}
                  onChange={(e) => updateBackground({ url: e.target.value })}
                  placeholder="https://i.imgur.com/..."
                  className="h-10 border-border bg-secondary/40 pl-9 text-xs"
                />
              </div>
              <Button
                variant="outline"
                className="h-10 rounded-lg text-xs"
                onClick={() => updateBackground({ url: settings.background?.url || "" })}
              >
                Aplicar
              </Button>
            </div>
          )}

          {settings.background?.mode === "local" && (
            <div className="flex items-center gap-2">
              <Button variant="outline" className="h-10 rounded-lg text-xs" onClick={pickBackground}>
                <FolderOpen size={14} className="mr-2" /> Escolher imagem
              </Button>
              <span className="truncate font-mono text-[10px] text-muted-foreground">
                {settings.background?.path || "nenhum arquivo selecionado"}
              </span>
            </div>
          )}

          {settings.background?.mode !== "none" && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <div className="mb-1 flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <span>Opacidade</span><span>{Math.round((settings.background?.opacity ?? 0.35) * 100)}%</span>
                </div>
                <input type="range" min={0.05} max={1} step={0.05} value={settings.background?.opacity ?? 0.35}
                  onChange={(e) => updateBackground({ opacity: Number(e.target.value) })}
                  className="w-full accent-[var(--primary)]" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <span>Desfoque</span><span>{settings.background?.blur ?? 0}px</span>
                </div>
                <input type="range" min={0} max={30} step={1} value={settings.background?.blur ?? 0}
                  onChange={(e) => updateBackground({ blur: Number(e.target.value) })}
                  className="w-full accent-[var(--primary)]" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <span>Escurecer</span><span>{Math.round((settings.background?.dim ?? 0) * 100)}%</span>
                </div>
                <input type="range" min={0} max={0.95} step={0.05} value={settings.background?.dim ?? 0}
                  onChange={(e) => updateBackground({ dim: Number(e.target.value) })}
                  className="w-full accent-[var(--primary)]" />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card/40 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10">
            <ShieldCheck size={18} className="text-emerald-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Proteção anti-ban</h2>
            <p className="text-xs text-muted-foreground">Humaniza o ritmo das ações para reduzir o risco de desativação</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">Modo seguro</p>
              <p className="text-xs text-muted-foreground">Aplica jitter, pausas longas e limites por conta em todas as ferramentas</p>
            </div>
            <Toggle ativado={settings.safety?.enabled ?? true} aoAlternar={() => updateSafety("enabled", !settings.safety?.enabled)} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-secondary/20 p-4">
              <div className="mb-1 flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <span>Delay mínimo</span><span>{settings.safety?.minDelay ?? 0} ms</span>
              </div>
              <input type="range" min={0} max={5000} step={50} value={settings.safety?.minDelay ?? 0}
                onChange={(e) => updateSafety("minDelay", Number(e.target.value))} className="w-full accent-[var(--primary)]" />
            </div>
            <div className="rounded-lg border border-border bg-secondary/20 p-4">
              <div className="mb-1 flex justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <span>Delay máximo</span><span>{settings.safety?.maxDelay ?? 0} ms</span>
              </div>
              <input type="range" min={0} max={10000} step={100} value={settings.safety?.maxDelay ?? 0}
                onChange={(e) => updateSafety("maxDelay", Number(e.target.value))} className="w-full accent-[var(--primary)]" />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-secondary/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Pausa longa a cada</p>
              <Input type="number" min={0} value={settings.safety?.cooldownEvery ?? 0}
                onChange={(e) => updateSafety("cooldownEvery", Number(e.target.value))}
                className="mt-2 h-9 border-border bg-background/50 text-xs" />
            </div>
            <div className="rounded-lg border border-border bg-secondary/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Duração da pausa (s)</p>
              <Input type="number" min={0} value={Math.round((settings.safety?.cooldownMs ?? 0) / 1000)}
                onChange={(e) => updateSafety("cooldownMs", Number(e.target.value) * 1000)}
                className="mt-2 h-9 border-border bg-background/50 text-xs" />
            </div>
            <div className="rounded-lg border border-border bg-secondary/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Ações máx. / hora</p>
              <Input type="number" min={0} value={settings.safety?.maxActionsPerHour ?? 0}
                onChange={(e) => updateSafety("maxActionsPerHour", Number(e.target.value))}
                className="mt-2 h-9 border-border bg-background/50 text-xs" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
              <div className="flex items-center gap-2">
                <Timer size={15} className="text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">Rotação de presença</p>
                  <p className="text-[11px] text-muted-foreground">Alterna online/idle/dnd em intervalos aleatórios</p>
                </div>
              </div>
              <Toggle ativado={settings.safety?.presenceRotation ?? true} aoAlternar={() => updateSafety("presenceRotation", !settings.safety?.presenceRotation)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
              <div className="flex items-center gap-2">
                <ShieldAlert size={15} className="text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">Pausar ao tomar rate limit</p>
                  <p className="text-[11px] text-muted-foreground">Interrompe as tarefas e resfria a conta automaticamente</p>
                </div>
              </div>
              <Toggle ativado={settings.safety?.autoPauseOnRateLimit ?? true} aoAlternar={() => updateSafety("autoPauseOnRateLimit", !settings.safety?.autoPauseOnRateLimit)} />
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card/40 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
            <Wrench size={18} className="text-primary" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Ferramentas</h2>
            <p className="text-xs text-muted-foreground">Configurações de execução das ferramentas</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">Aguardar Fetch</p>
              <p className="text-xs text-muted-foreground">Aguarda a resposta da API antes de continuar</p>
            </div>
            <Toggle
              ativado={settings.aguardarFetch ?? true}
              aoAlternar={() => setSettings((s) => ({ ...s, aguardarFetch: !s.aguardarFetch }))}
            />
          </div>

          <div className="rounded-lg border border-border bg-secondary/20 p-4">
            <p className="text-sm font-medium text-foreground mb-1">Delay padrão</p>
            <p className="text-xs text-muted-foreground mb-4">Intervalo entre requisições. 100–250 ms é o modo turbo; aumente apenas se aparecer rate limit.</p>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {DELAY_OPTIONS.map((opt) => {
                const selected = !customDelay && settings.delay === opt.value
                return (
                  <button
                    key={opt.value}
                    onClick={() => {
                      setSettings((s) => ({ ...s, delay: opt.value }))
                      setCustomDelay(false)
                    }}
                    className={`flex flex-col items-center rounded-lg border p-3 transition-all ${
                      selected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                    }`}
                  >
                    <span className="text-sm font-semibold tabular-nums">{opt.label}</span>
                    <span className="text-[10px]">{opt.desc}</span>
                  </button>
                )
              })}
              <button
                onClick={() => setCustomDelay(true)}
                className={`flex flex-col items-center rounded-lg border p-3 transition-all ${
                  customDelay
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-secondary/30 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                }`}
              >
                <span className="text-sm font-semibold">Custom</span>
                <span className="text-[10px]">Manual</span>
              </button>
            </div>

            {customDelay && (
              <div className="mt-3 flex items-center gap-3">
                <Input
                  value={settings.delay ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value
                    if (raw === "") {
                      setSettings((s) => ({ ...s, delay: undefined as unknown as number }))
                    } else {
                      const n = parseInt(raw)
                      if (!isNaN(n)) setSettings((s) => ({ ...s, delay: n }))
                    }
                  }}
                  className="w-28 border-border bg-secondary/40 text-sm"
                  type="number"
                  min={50}
                  step={25}
                  autoFocus
                />
                <span className="text-xs text-muted-foreground">milissegundos</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card/40 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10">
            <Monitor size={18} className="text-blue-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Sistema</h2>
            <p className="text-xs text-muted-foreground">Comportamento geral da aplicação</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
            <div className="flex items-center gap-3">
              {settings.general?.notifications ? (
                <Bell size={16} className="text-primary" />
              ) : (
                <BellOff size={16} className="text-muted-foreground" />
              )}
              <div>
                <p className="text-sm font-medium text-foreground">Notificações</p>
                <p className="text-xs text-muted-foreground">Alertas do Windows ao iniciar e concluir limpezas</p>
              </div>
            </div>
            <Toggle
              ativado={settings.general?.notifications ?? true}
              aoAlternar={() => updateGeneral("notifications", !settings.general?.notifications)}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">Minimizar para bandeja</p>
              <p className="text-xs text-muted-foreground">Ao fechar, minimiza para a bandeja do sistema</p>
            </div>
            <Toggle
              ativado={settings.general?.minimizeToTray ?? true}
              aoAlternar={() => updateGeneral("minimizeToTray", !settings.general?.minimizeToTray)}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/20 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">Nível de log</p>
              <p className="text-xs text-muted-foreground">Define o nível de detalhe dos logs</p>
            </div>
            <select
              value={settings.general?.logLevel ?? "info"}
              onChange={(e) => updateGeneral("logLevel", e.target.value)}
              className="rounded-lg border border-border bg-secondary/40 px-3 py-1.5 text-sm text-foreground outline-none"
            >
              <option value="debug">Debug</option>
              <option value="info">Info</option>
              <option value="warn">Warn</option>
              <option value="error">Error</option>
            </select>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card/40 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500/10">
            <HardDrive size={18} className="text-orange-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Armazenamento</h2>
            <p className="text-xs text-muted-foreground">Diretórios para backup e logs</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-secondary/20 p-4">
            <div className="flex items-center gap-2 mb-2">
              <FolderOpen size={14} className="text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Diretório de backups</p>
            </div>
            <p className="text-xs text-muted-foreground mb-3">Onde os backups de mensagens serão salvos</p>
            <div className="flex gap-2">
              <Input
                value={settings.storage?.backupsDir ?? ""}
                readOnly
                placeholder="Selecione um diretório..."
                className="flex-1 border-border bg-secondary/40 font-mono text-sm"
              />
              <Button
                variant="outline"
                onClick={() => pickDirectory("backupsDir")}
                className="shrink-0 border-border text-muted-foreground hover:text-foreground"
              >
                <FolderOpen size={14} className="mr-2" />
                Selecionar
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-secondary/20 p-4">
            <div className="flex items-center gap-2 mb-2">
              <FolderOpen size={14} className="text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Diretório de logs</p>
            </div>
            <p className="text-xs text-muted-foreground mb-3">Onde os logs da aplicação serão salvos</p>
            <div className="flex gap-2">
              <Input
                value={settings.storage?.logsDir ?? ""}
                readOnly
                placeholder="Selecione um diretório..."
                className="flex-1 border-border bg-secondary/40 font-mono text-sm"
              />
              <Button
                variant="outline"
                onClick={() => pickDirectory("logsDir")}
                className="shrink-0 border-border text-muted-foreground hover:text-foreground"
              >
                <FolderOpen size={14} className="mr-2" />
                Selecionar
              </Button>
            </div>
          </div>
        </div>
      </div>

      <ProxyManager />

      <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/10">
            <AlertTriangle size={18} className="text-red-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Zona de Perigo</h2>
            <p className="text-xs text-muted-foreground">Ações irreversíveis que afetam todos os dados</p>
          </div>
        </div>

        <div className="rounded-lg border border-red-500/15 bg-red-500/5 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Trash2 size={16} className="text-red-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">Apagar todos os dados</p>
                <p className="text-xs text-muted-foreground">Remove tokens, backups, logs, analytics e avatares. As configurações são mantidas.</p>
              </div>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="shrink-0 border-red-500/30 text-red-400 hover:bg-red-500/10 hover:text-red-300 hover:border-red-500/50"
                >
                  <Trash2 size={14} className="mr-2" />
                  Apagar tudo
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="border-red-500/20 bg-card">
                <AlertDialogHeader>
                  <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10">
                    <AlertTriangle size={24} className="text-red-400" />
                  </div>
                  <AlertDialogTitle className="text-center">Apagar todos os dados?</AlertDialogTitle>
                  <AlertDialogDescription className="text-center">
                    Isso irá remover permanentemente todos os seus <span className="font-medium text-foreground">tokens, backups, logs, analytics e avatares</span>. As configurações serão mantidas. Esta ação não pode ser desfeita.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="mt-2 sm:justify-center">
                  <AlertDialogCancel className="border-border">Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={async () => {
                      try {
                        await api.clearAllData()
                        window.electronAPI?.notification.show({ title: "How is Hell", body: "Todos os dados foram apagados. Reinicie o app." })
                        window.electronAPI?.app.quit()
                      } catch {
                      }
                    }}
                    className="bg-red-500 text-white hover:bg-red-600"
                  >
                    <Trash2 size={14} className="mr-2" />
                    Sim, apagar tudo
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>

      <div
        className={`fixed bottom-6 left-64 right-0 z-50 flex justify-center pointer-events-none transition-all duration-300 ease-out ${
          hasChanges ? "translate-y-0 opacity-100" : "translate-y-16 opacity-0"
        }`}
      >
        <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-border bg-card/95 px-5 py-2.5 shadow-2xl shadow-black/40 backdrop-blur-xl">
          <div className="h-2 w-2 rounded-full bg-primary animate-pulse" />
          <span className="text-sm font-medium text-foreground">Alterações pendentes</span>
          <button
            onClick={() => {
              const prev = JSON.parse(savedSettings.current) as Partial<AppSettings>
              setSettings(prev)
              const temaId = prev.tema || 'custom'
              if (temaId === 'custom' || temaId === 'padrao') {
                resetarTema()
                if (temaId === 'custom' && prev.corPainel) aplicarCorPainel(prev.corPainel)
              } else {
                const t = getTema(temaId)
                if (t) aplicarTema(t)
              }
              if (prev.aparencia) aplicarAparencia(prev.aparencia)
            }}
            className="ml-1 flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X size={14} />
          </button>
          <Button
            onClick={handleSave}
            disabled={salvando}
            size="sm"
            className="rounded-full bg-primary px-5 text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            {salvando ? <Loader2 size={14} className="animate-spin mr-1.5" /> : null}
            Salvar
          </Button>
        </div>
      </div>
    </div>
  )
}
