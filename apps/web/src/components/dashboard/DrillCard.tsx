import type { ReactNode } from 'react'
import { clsx } from 'clsx'
import { ChevronRight } from 'lucide-react'
import { useMoneyMask } from '@/hooks/useMoneyMask'

export interface CardPart {
  key: string
  label: string
  color: string
  paid: number
  pending?: number
}

/**
 * The card of every level of a breakdown (period, week, day): a heading, one big figure, a bar to compare it with
 * its neighbours (the faded part is still to be paid) and what it is made of.
 */
export function DrillCard({ eyebrow, title, current, dashed, mainLabel, mainValue, mainTone, parts = [], scale = 1, footer, onClick, label }: {
  eyebrow: string
  title: string
  current?: boolean
  dashed?: boolean
  mainLabel: string
  mainValue: number | null
  mainTone?: string
  parts?: CardPart[]
  /** What a full bar stands for: the heaviest card of the level. */
  scale?: number
  footer?: ReactNode
  onClick?: () => void
  label?: string
}) {
  const money = useMoneyMask()
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-label={label}
      data-current={current || undefined}
      className={clsx(
        'group flex h-full w-full min-w-0 flex-col gap-3 rounded-2xl border p-3.5 text-left transition duration-200 enabled:hover:-translate-y-1 enabled:hover:bg-white/[0.06] disabled:cursor-default',
        current ? 'border-sky-400/60 bg-sky-500/[0.08]' : 'border-white/[0.08] bg-white/[0.03]',
        dashed && 'border-dashed !border-white/20',
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">{eyebrow}</span>
          <span className="block truncate text-xs font-semibold text-white">{title}</span>
        </span>
        {current ? (
          <span className="flex-shrink-0 rounded-full bg-sky-400 px-2 py-0.5 text-[9px] font-bold uppercase text-[#06131d]">Hoy</span>
        ) : onClick ? <ChevronRight size={14} className="flex-shrink-0 text-slate-500 group-hover:text-white" aria-hidden="true" /> : null}
      </span>

      <span className="block">
        <span className="block text-[11px] text-slate-400">{mainLabel}</span>
        <span className={clsx('block truncate font-mono text-xl font-extrabold', mainTone ?? 'text-white')}>{mainValue === null ? '—' : money(mainValue)}</span>
      </span>

      {parts.length > 0 && (
        <>
          <span className="grow-x flex h-2 w-full gap-px overflow-hidden rounded-full bg-white/[0.07]" aria-hidden="true">
            {parts.map((p) => (
              <span key={p.key} className="contents">
                {p.paid > 0 && <span className="h-full" style={{ width: `${(p.paid / scale) * 100}%`, backgroundColor: p.color }} />}
                {!!p.pending && p.pending > 0 && <span className="h-full" style={{ width: `${(p.pending / scale) * 100}%`, backgroundColor: `${p.color}55` }} />}
              </span>
            ))}
          </span>
          <span className="block space-y-1">
            {parts.map((p) => (
              <span key={p.key} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex min-w-0 items-center gap-1.5 text-slate-300">
                  <span className="h-2 w-2 flex-shrink-0 rounded-full border-2" style={{ borderColor: p.color, background: p.paid > 0 ? p.color : 'transparent' }} aria-hidden="true" />
                  <span className="truncate">{p.label}</span>
                </span>
                <span className="flex-shrink-0 font-mono text-white">{money(p.paid + (p.pending ?? 0))}</span>
              </span>
            ))}
          </span>
        </>
      )}

      {footer && <span className="mt-auto block space-y-1 text-[11px] empty:hidden">{footer}</span>}
    </button>
  )
}

export const CARD_GRID = { gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }
