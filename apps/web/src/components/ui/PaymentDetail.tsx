import type { ReactNode } from 'react'
import { differenceInCalendarDays } from 'date-fns'
import { clsx } from 'clsx'

/** The pieces every dialog about a payment is built with, so they all read the same way. */

/** "Vence en 3 días", "Venció hace 2 días"… */
export function dueText(due: Date, today = new Date()): string {
  const days = differenceInCalendarDays(due, today)
  if (days === 0) return 'Vence hoy'
  if (days === 1) return 'Vence mañana'
  if (days === -1) return 'Venció ayer'
  return days > 0 ? `Vence en ${days} días` : `Venció hace ${-days} días`
}

/** The card on top: what it is, the figure that matters and when. */
export function PaymentHero({ tone, icon, label, figure, caption, badge, aside }: {
  /** Colour of its state or kind. */
  tone: string
  icon: ReactNode
  /** What the big figure is. */
  label: string
  figure: ReactNode
  /** The line under the figure (a date, usually). */
  caption?: ReactNode
  /** State chip, top left. */
  badge?: ReactNode
  /** Top right: who it belongs to, or the actions. */
  aside?: ReactNode
}) {
  return (
    <div className="rounded-2xl border p-4 sm:p-5 space-y-4" style={{ borderColor: `${tone}55`, background: `linear-gradient(135deg, ${tone}33, ${tone}0a 70%)` }}>
      {(badge || aside) && (
        <div className="flex min-h-[28px] flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">{badge}</div>
          <div className="flex items-center gap-2">{aside}</div>
        </div>
      )}
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl" style={{ backgroundColor: `${tone}33`, color: tone }} aria-hidden="true">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-xs text-slate-300">{label}</p>
          <p className="break-words font-mono text-3xl font-extrabold leading-tight tracking-tight text-white">{figure}</p>
          {caption && <p className="mt-0.5 text-xs text-slate-300">{caption}</p>}
        </div>
      </div>
    </div>
  )
}

export interface Fact {
  label: string
  value: ReactNode
  icon: ReactNode
  /** Colour of its icon (the account's, the category's). */
  color?: string
  /** Takes the whole row. */
  wide?: boolean
}

/** The rest of the data, one tile each. */
export function FactGrid({ facts }: { facts: (Fact | false | null | undefined)[] }) {
  const shown = facts.filter(Boolean) as Fact[]
  return (
    <dl className="stagger grid grid-cols-1 sm:grid-cols-2 gap-2">
      {shown.map((f, i) => {
        const color = f.color ?? '#7dd3fc'
        // an odd last one takes the row instead of leaving a hole
        const alone = i === shown.length - 1 && shown.filter((x) => !x.wide).length % 2 === 1
        return (
          <div key={f.label} className={clsx('flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2.5', (f.wide || alone) && 'sm:col-span-2')}>
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `${color}26`, color }} aria-hidden="true">{f.icon}</span>
            <div className="min-w-0">
              <dt className="text-[11px] text-slate-400">{f.label}</dt>
              <dd className="break-words text-sm font-semibold text-slate-100">{f.value}</dd>
            </div>
          </div>
        )
      })}
    </dl>
  )
}

/** A short explanation, set apart from the data. */
export function InfoNote({ icon, children, tone = '#38bdf8' }: { icon: ReactNode; children: ReactNode; tone?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border px-3 py-2.5 text-xs leading-relaxed text-slate-300" style={{ borderColor: `${tone}40`, backgroundColor: `${tone}14` }}>
      <span className="mt-px flex-shrink-0" style={{ color: tone }} aria-hidden="true">{icon}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
