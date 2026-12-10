import type { ReactNode } from 'react'
import { clsx } from 'clsx'
import type { LucideIcon } from 'lucide-react'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { formatCOP } from '@/shared'
import type { SpendKind } from '@/lib/reports'

import { CAT, KIND, MONEY, OTHER, POLARITY, STATUS } from '@/components/ui/palette'

/** Everything comes from the app's one chart palette (components/ui/palette.ts). */
export { CAT, OTHER, STATUS, POLARITY }
export const KIND_COLOR: Record<SpendKind, string> = KIND
/** Income against spending, the same everywhere in the app. */
export const FLOW = { income: MONEY.income, spent: MONEY.spent } as const
export const SURFACE = '#181c36'

export const CHART = {
  tick: { fill: '#cfd9e0', fontSize: 11 },
  grid: 'rgba(255,255,255,0.07)',
  axis: 'rgba(255,255,255,0.14)',
}

export function compactCOP(n: number): string {
  const a = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1).replace('.', ',')}M`
  if (a >= 1_000) return `${sign}$${Math.round(a / 1_000)}K`
  return `${sign}$${Math.round(a)}`
}

export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

export function Card({ title, subtitle, icon: Icon, tone = CAT[0], actions, children, className }: {
  title: string; subtitle?: string; icon?: LucideIcon; tone?: string; actions?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section className={clsx('rounded-2xl border border-white/10 bg-[#181c36] p-4 sm:p-5 space-y-4 shadow-xl min-w-0', className)}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {Icon && (
            <span className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border" style={{ color: tone, backgroundColor: tone + '1f', borderColor: tone + '55' }}>
              <Icon size={17} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#f3f5f6]">{title}</h2>
            {subtitle && <p className="text-[11px] text-[#cfd9e0] mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {actions}
      </header>
      {children}
    </section>
  )
}

/** One headline figure. */
export function Kpi({ label, value, hint, icon: Icon, tone = CAT[0] }: { label: string; value: ReactNode; hint?: ReactNode; icon: LucideIcon; tone?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#181c36] p-4 shadow-xl min-w-0">
      <div className="flex items-center gap-2 text-[11px] font-semibold text-[#cfd9e0]">
        <Icon size={14} style={{ color: tone }} aria-hidden="true" /> {label}
      </div>
      <p className="mt-1.5 text-xl font-bold font-mono text-[#f3f5f6] truncate">{value}</p>
      {hint && <div className="mt-1 text-[11px] text-[#cfd9e0]">{hint}</div>}
    </div>
  )
}

/** A row of mutually exclusive choices (period range, level of detail…). */
export function Segmented<T extends string | number>({ value, options, onChange, label, size = 'md' }: {
  value: T; options: { value: T; label: string; title?: string }[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md'
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-xl border border-white/10 bg-[#141830] p-0.5 gap-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={clsx(
            'rounded-[10px] font-semibold transition-colors',
            size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
            o.value === value ? 'bg-brand-500/20 text-brand-300 border border-brand-500/40' : 'text-[#cfd9e0] hover:text-[#f3f5f6] border border-transparent',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export interface TipRow { color?: string; name: string; value: string; strong?: boolean }

export function TooltipBox({ title, rows, footer }: { title?: string; rows: TipRow[]; footer?: ReactNode }) {
  return (
    <div className="px-3.5 py-2.5 min-w-[160px] max-w-[280px] rounded-xl bg-white/[0.09] backdrop-blur-2xl border border-white/20 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_16px_38px_-8px_rgba(0,0,0,0.75)]">
      {title && <p className="text-[11px] font-semibold text-[#c7ccd1] mb-1.5 first-letter:uppercase">{title}</p>}
      <div className="space-y-1">
        {rows.map((r) => (
          <p key={r.name} className="flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-1.5 min-w-0 text-[#d3dde3]">
              {r.color && <span className="w-2.5 h-2.5 rounded-[3px] flex-shrink-0" style={{ backgroundColor: r.color }} aria-hidden="true" />}
              <span className="truncate">{r.name}</span>
            </span>
            <span className={clsx('font-mono flex-shrink-0 text-[#f3f5f6]', r.strong ? 'font-bold' : 'font-semibold')}>{r.value}</span>
          </p>
        ))}
      </div>
      {footer && <div className="mt-1.5 pt-1.5 border-t border-white/10 text-[11px] text-[#d3dde3]">{footer}</div>}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string; kind?: 'bar' | 'line' }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Leyenda">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5 text-[11px] text-[#c7ccd1]">
          {i.kind === 'line'
            ? <span className="w-3.5 h-0.5 rounded-full" style={{ backgroundColor: i.color }} aria-hidden="true" />
            : <span className="w-2.5 h-2.5 rounded-[3px]" style={{ backgroundColor: i.color }} aria-hidden="true" />}
          {i.label}
        </li>
      ))}
    </ul>
  )
}

/** Up / down / same in words and with an arrow (never color alone). `invert`: going up is good (income). */
export function Change({ now, before, invert = false, suffix = 'que antes' }: { now: number; before: number; invert?: boolean; suffix?: string }) {
  if (before <= 0) return <span className="text-[11px] text-[#cfd9e0]">sin datos para comparar</span>
  const diff = now - before
  const p = Math.round((Math.abs(diff) / before) * 100)
  if (p < 3) return <span className="inline-flex items-center gap-1 text-[11px] text-[#d3dde3]"><Minus size={12} aria-hidden="true" /> igual {suffix}</span>
  const up = diff > 0
  const bad = invert ? !up : up
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={clsx('inline-flex items-center gap-1 text-[11px] font-semibold', bad ? 'text-red-300' : 'text-emerald-300')}>
      <Icon size={13} aria-hidden="true" /> {p}% {up ? 'más' : 'menos'} {suffix}
    </span>
  )
}

export function Empty({ children, icon: Icon }: { children: ReactNode; icon: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-[#cfd9e0]">
      <Icon size={22} className="text-[#8b93a1]" aria-hidden="true" />
      {children}
    </div>
  )
}

/** A table of the figures behind a chart, folded: the chart's accessible alternative and the exact numbers. */
export function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group rounded-xl border border-white/10 bg-[#141830]">
      <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-[#cfd9e0] hover:text-[#f3f5f6]">Ver tabla de datos</summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="text-left text-[#cfd9e0]">{head.map((h, i) => <th key={h} className={clsx('py-1.5 pr-3 font-semibold', i > 0 && 'text-right')}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-white/[0.06]">
                {r.map((c, j) => <td key={j} className={clsx('py-1.5 pr-3', j > 0 ? 'text-right font-mono text-[#f3f5f6]' : 'text-[#d3dde3]')}>{typeof c === 'number' ? formatCOP(c) : c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
