import { isMoneyMasked } from '@/shared'
import type { ReactNode } from 'react'
import { TIP_SURFACE } from '@/components/ui/tooltipStyle'
import { Link } from 'react-router-dom'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { IconTip } from '@/components/ui/IconTip'
import { clsx } from 'clsx'
import { KIND, MONEY, POLARITY } from '@/components/ui/palette'

/** Series colors, from the app's one chart palette (components/ui/palette.ts). Fixed order: never re-sorted. */
export const SERIES = {
  fixed: KIND.fixed,
  additional: KIND.additional,
  occasional: KIND.occasional,
  household: KIND.household,
  reserved: MONEY.reserved,
  left: MONEY.left,
  income: MONEY.income,
  negative: POLARITY.negative,
} as const

export const SURFACE = 'rgb(var(--s1))'
/** Diverging poles for household balances (blue: they owe you, magenta: you owe). */
export const POLE = { owedToMe: POLARITY.positive, owed: POLARITY.negative } as const

/** Chrome tokens for recharts (axis text, hairline grid, baseline). */
export const CHART = {
  tick: { fill: 'rgb(var(--t2))', fontSize: 11 },
  grid: 'rgb(var(--ink-overlay) / 0.08)',
  axis: 'rgb(var(--ink-overlay) / 0.16)',
  text: 'rgb(var(--t1))',
}

/** $1,2M / $850K style, for axes where the full amount would not fit. */
export function compactCOP(n: number): string {
  if (isMoneyMasked()) return '$ ••'
  const a = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1).replace('.', ',')}M`
  if (a >= 1_000) return `${sign}$${Math.round(a / 1_000)}K`
  return `${sign}$${Math.round(a)}`
}

interface CardProps {
  title: string
  /** Micro-label above the title (font-pixel). */
  eyebrow?: string
  icon: LucideIcon
  /** Accent of the icon chip. */
  tone?: string
  to?: string
  linkLabel?: string
  className?: string
  /** Explains what the card shows; appears as a tooltip on its icon. */
  info?: string
  children: ReactNode
}

/** Standard dashboard card: Executive BI dark navy tile with clean typography, optional tooltip and action link. */
export function DashCard({ title, eyebrow, icon: Icon, tone = '#0ea5e9', to, linkLabel = 'Ver todo', className, info, children }: CardProps) {
  return (
    <section
      className={clsx(
        'h-full rounded-xl bg-s1 border border-white/[0.08] hover:border-sky-400/30 transition-colors p-4 sm:p-5 min-w-0 flex flex-col gap-4 relative overflow-hidden',
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[2px] opacity-80"
        style={{ background: `linear-gradient(90deg, ${tone}, transparent 70%)` }}
      />
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-[11px] font-semibold text-slate-400 truncate mb-0.5">
              {eyebrow}
            </p>
          )}
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[15px] font-bold text-white tracking-tight truncate">{title}</h2>
            {info && (
              <IconTip text={info} className="inline-flex flex-shrink-0 cursor-help focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-white/[0.08] text-[10px] font-bold text-slate-400 hover:text-white transition-colors">?</span>
              </IconTip>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {to && (
            <Link
              to={to}
              aria-label={`${linkLabel}: ${title}`}
              className="inline-flex items-center gap-1 rounded-lg bg-s3 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 hover:text-sky-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 transition-colors"
            >
              {linkLabel} <ArrowRight size={12} />
            </Link>
          )}
          {!to && (
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center bg-s3"
              style={{ color: tone }}
              aria-hidden="true"
            >
              <Icon size={14} />
            </div>
          )}
        </div>
      </header>
      {children}
    </section>
  )
}

/** Short empty state for a card or chart with nothing to draw. */
export function EmptyNote({ children, icon: Icon, height }: { children: ReactNode; icon?: LucideIcon; height?: number }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 text-center text-xs text-t2 border border-dashed border-white/10 rounded-xl px-4 py-6"
      style={height ? { minHeight: height } : undefined}
    >
      {Icon && <Icon size={18} className="text-t2" aria-hidden="true" />}
      <p>{children}</p>
    </div>
  )
}

export interface TipRow {
  /** Series color: drawn as a short line key. */
  color?: string
  name: string
  value: string
  /** Bold the row (totals). */
  strong?: boolean
}

/** Tooltip body in the app's theme: values lead, names follow. */
export function TooltipBox({ title, rows, footer }: { title?: string; rows: TipRow[]; footer?: ReactNode }) {
  return (
    <div className={`px-3.5 py-2.5 min-w-[150px] max-w-[260px] ${TIP_SURFACE}`}>
      {title && <p className="text-[11px] font-semibold text-t3 mb-1.5 capitalize">{title}</p>}
      <div className="space-y-1">
        {rows.map((r) => (
          <p key={r.name} className="flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-1.5 min-w-0 text-t2">
              {r.color && <span className="w-3 h-0.5 rounded-full flex-shrink-0" style={{ backgroundColor: r.color }} aria-hidden="true" />}
              <span className="truncate">{r.name}</span>
            </span>
            <span className={clsx('font-mono flex-shrink-0 text-t1', r.strong ? 'font-bold' : 'font-semibold')}>{r.value}</span>
          </p>
        ))}
      </div>
      {footer && <div className="mt-1.5 pt-1.5 border-t border-white/10 text-[11px] text-t2">{footer}</div>}
    </div>
  )
}

export interface LegendItem {
  label: string
  color: string
  /** 'line' draws a key for line series; bars and areas use a swatch. */
  kind?: 'bar' | 'line'
}

/** Legend in text tones; the color lives only in the key beside each name. */
export function Legend({ items, className }: { items: LegendItem[]; className?: string }) {
  return (
    <ul className={clsx('flex flex-wrap gap-x-4 gap-y-1.5', className)} aria-label="Leyenda">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5 text-[11px] text-t3">
          {i.kind === 'line'
            ? <span className="w-3.5 h-0.5 rounded-full" style={{ backgroundColor: i.color }} aria-hidden="true" />
            : <span className="w-2.5 h-2.5 rounded-[3px]" style={{ backgroundColor: i.color }} aria-hidden="true" />}
          {i.label}
        </li>
      ))}
    </ul>
  )
}
