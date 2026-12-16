import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/* ──────────────────────────────────────────────────────────────────────────
 * Kit visual compartilhado
 * Peças pequenas e reutilizáveis para manter as telas consistentes sem
 * duplicar classes gigantes em cada página.
 * ────────────────────────────────────────────────────────────────────────── */

export function PageHero({
  icon,
  eyebrow,
  title,
  description,
  badge,
  actions,
  children,
  className,
}: {
  icon?: ReactNode
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  badge?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("page-hero p-6 sm:p-7", className)}>
      <div className="page-hero-glow" aria-hidden />
      <div className="relative flex flex-wrap items-center justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4">
          {icon && (
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <div className="absolute inset-0 rounded-2xl bg-primary/25 blur-md" aria-hidden />
              <span className="relative">{icon}</span>
            </div>
          )}
          <div className="min-w-0">
            {(eyebrow || badge) && (
              <div className="mb-1 flex flex-wrap items-center gap-2">
                {eyebrow && (
                  <span className="text-[9px] font-black uppercase tracking-[0.28em] text-primary/80">
                    {eyebrow}
                  </span>
                )}
                {badge}
              </div>
            )}
            <h1 className="text-2xl font-black tracking-tight text-foreground">{title}</h1>
            {description && (
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="relative mt-5">{children}</div>}
    </div>
  )
}

export function SectionCard({
  title,
  icon,
  hint,
  action,
  children,
  className,
  bodyClassName,
  padded = true,
}: {
  title?: ReactNode
  icon?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  padded?: boolean
}) {
  return (
    <section className={cn("premium-card", padded && "p-5", className)}>
      {(title || action || hint) && (
        <div className={cn("flex flex-wrap items-center justify-between gap-3", padded ? "mb-4" : "px-5 pb-3 pt-5")}>
          <div className="flex min-w-0 items-center gap-2">
            {title && (
              <h2 className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-primary">
                {icon}
                <span className="truncate">{title}</span>
              </h2>
            )}
            {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
          </div>
          {action}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}

export type StatTone = "default" | "primary" | "emerald" | "amber" | "sky" | "violet" | "red"

const TONE_CLASS: Record<StatTone, { text: string; bg: string }> = {
  default: { text: "text-foreground", bg: "bg-secondary/60 text-muted-foreground" },
  primary: { text: "text-primary", bg: "bg-primary/10 text-primary" },
  emerald: { text: "text-emerald-400", bg: "bg-emerald-500/10 text-emerald-400" },
  amber: { text: "text-amber-400", bg: "bg-amber-500/10 text-amber-400" },
  sky: { text: "text-sky-400", bg: "bg-sky-500/10 text-sky-400" },
  violet: { text: "text-violet-400", bg: "bg-violet-500/10 text-violet-400" },
  red: { text: "text-red-400", bg: "bg-red-500/10 text-red-400" },
}

export function StatTile({
  label,
  value,
  sub,
  icon,
  tone = "default",
  className,
}: {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  icon?: ReactNode
  tone?: StatTone
  className?: string
}) {
  const t = TONE_CLASS[tone]
  return (
    <div className={cn("glass-tile group p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.16em] text-muted-foreground">
          {icon}
          <span className="truncate">{label}</span>
        </span>
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", t.text)} style={{ background: "currentColor" }} aria-hidden />
      </div>
      <p className={cn("mt-2 truncate text-lg font-black tabular-nums tracking-tight", t.text)}>{value}</p>
      {sub && <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border/30 bg-background/20 px-6 py-10 text-center",
        className,
      )}
    >
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-border/40 bg-secondary/30 text-muted-foreground/70">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-foreground/85">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn("live-dot", className)} aria-hidden>
      <span />
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}

export function Sparkline({
  values,
  className,
  stroke = "var(--primary)",
}: {
  values: number[]
  className?: string
  stroke?: string
}) {
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? 100 / (values.length - 1) : 100
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(28 - (v / max) * 24).toFixed(2)}`)
    .join(" ")
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={cn("h-8 w-full", className)} aria-hidden>
      <polyline
        points={points}
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        opacity="0.85"
      />
    </svg>
  )
}
