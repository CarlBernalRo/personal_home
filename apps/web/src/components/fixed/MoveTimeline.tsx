import { differenceInCalendarDays, format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { ArrowRight, Check } from 'lucide-react'
import { formatCOP } from '@/shared'
import type { Dated, ImpactMonth } from './moveImpact'

const sum = (list: Dated[]) => list.reduce((t, x) => t + (x.amount ?? 0), 0)
const same = (a: Dated, b: Dated) => a.date.getTime() === b.date.getTime() && a.amount === b.amount
const byDate = (a: Dated, b: Dated) => a.date.getTime() - b.date.getTime()

/** What stays, what leaves and what arrives in a month (a day can hold the same charge twice). */
function split({ before, after }: ImpactMonth) {
  const left = [...before]
  const kept: Dated[] = []
  const added: Dated[] = []
  for (const x of after) {
    const i = left.findIndex((y) => same(x, y))
    if (i < 0) added.push(x)
    else { kept.push(x); left.splice(i, 1) }
  }
  return { removed: left.sort(byDate), added: added.sort(byDate), kept: kept.sort(byDate) }
}

/** A date as a calendar leaf. */
function Leaf({ item, tone }: { item: Dated; tone: 'removed' | 'added' | 'kept' }) {
  const state = tone === 'removed' ? 'Sale' : tone === 'added' ? 'Entra' : 'Sigue'
  return (
    <span
      role="img"
      aria-label={`${state}: ${format(item.date, "EEEE d 'de' MMMM", { locale: es })}${item.paid ? ', pagado' : ''}`}
      className={clsx(
        'relative flex w-11 flex-shrink-0 flex-col items-center rounded-xl border py-1 leading-none',
        tone === 'added' && 'border-sky-300 bg-sky-500 text-white shadow-[0_4px_14px_-4px_rgba(14,165,233,0.9)]',
        tone === 'removed' && 'border-dashed border-white/25 text-[#8a93b8]',
        tone === 'kept' && 'border-white/10 bg-white/[0.05] text-[#d3dde3]',
      )}
    >
      <span className="text-[9px] font-semibold uppercase">{format(item.date, 'EEE', { locale: es }).replace('.', '')}</span>
      <span className={clsx('mt-0.5 font-mono text-base font-bold tabular-nums', tone === 'removed' && 'line-through')}>{item.date.getDate()}</span>
      {item.paid && <Check size={10} className="absolute -right-1 -top-1 rounded-full bg-emerald-500 p-px text-white" aria-hidden="true" />}
    </span>
  )
}

/** What the month is charged and how that changes: the difference in money, or how many days the date shifts. */
function Totals({ m, big, left }: { m: ImpactMonth; big?: boolean; left?: boolean }) {
  const { removed, added } = split(m)
  const diff = sum(m.after) - sum(m.before)
  const priced = [...m.before, ...m.after].some((x) => x.amount !== undefined)
  const shift = removed.length === 1 && added.length === 1 ? differenceInCalendarDays(added[0].date, removed[0].date) : 0
  return (
    <div className={left ? 'flex flex-wrap items-baseline gap-x-2' : 'flex-shrink-0 text-right'}>
      {priced && <p className={clsx('font-mono font-bold tabular-nums', big ? 'text-sm' : 'text-xs', m.changed ? 'text-[#f3f5f6]' : 'text-[#8a93b8]')}>{formatCOP(sum(m.after))}</p>}
      {diff !== 0 ? (
        <p className={clsx('font-mono text-[10px] font-semibold', diff > 0 ? 'text-amber-300' : 'text-emerald-300')}>{diff > 0 ? '+' : '−'}{formatCOP(Math.abs(diff))}</p>
      ) : shift !== 0 ? (
        <p className="text-[10px] font-semibold text-sky-300">{shift > 0 ? '+' : '−'}{Math.abs(shift)} {Math.abs(shift) === 1 ? 'día' : 'días'}</p>
      ) : !m.changed && <p className="text-[10px] text-[#8a93b8]">igual</p>}
    </div>
  )
}

/** One month in a row: only the days the change touches, from the first to the last, the old one struck and the new one lit. */
function MonthRow({ m }: { m: ImpactMonth }) {
  const [y, mm] = m.month.split('-').map(Number)
  const { removed, added, kept } = split(m)
  const count = (list: Dated[], d: number) => list.filter((x) => x.date.getDate() === d).length
  // a month that changes shows everything between its dates; one that doesn't, just its dates
  const marked = [...removed, ...added, ...kept].map((x) => x.date.getDate()).sort((a, b) => a - b)
  const days = !m.changed || marked.length === 0 ? [...new Set(marked)] : Array.from({ length: marked[marked.length - 1] - marked[0] + 1 }, (_, i) => marked[0] + i)
  const priced = [...m.before, ...m.after].some((x) => x.amount !== undefined)
  return (
    <li className={clsx('flex items-center gap-4 rounded-2xl border px-4 py-3', m.changed ? 'border-sky-400/30 bg-white/[0.04]' : 'border-white/[0.07]')}>
      <div className="w-32 flex-shrink-0">
        <p className={clsx('mb-0.5 text-sm font-bold capitalize', m.changed ? 'text-[#f3f5f6]' : 'text-[#8a93b8]')}>{format(new Date(y, mm - 1, 1), 'MMMM', { locale: es })} <span className="font-mono text-[11px] font-normal text-[#8a93b8]">{y}</span></p>
        <Totals m={m} big left />
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-y-2" aria-hidden="true">
        {days.map((d, i) => {
          const date = new Date(y, mm - 1, d)
          const tone = count(added, d) ? 'added' : count(removed, d) ? 'removed' : count(kept, d) ? 'kept' : null
          const total = count(added, d) + count(kept, d)
          const range = m.changed && days.length > 1
          return (
            <span key={d} className="flex w-11 flex-col items-center gap-1">
              <span className={clsx('text-[9px] font-semibold uppercase', tone ? 'text-[#d3dde3]' : 'text-[#8a93b8]')}>{format(date, 'EEE', { locale: es }).replace('.', '')}</span>
              <span className={clsx('flex w-full justify-center py-0.5', range && 'bg-sky-500/15', range && i === 0 && 'rounded-l-full', range && i === days.length - 1 && 'rounded-r-full')}>
                <span className={clsx(
                  'relative flex h-8 w-8 items-center justify-center rounded-full font-mono text-xs tabular-nums',
                  tone === 'added' && 'bg-sky-500 font-bold text-white shadow-[0_0_0_3px_rgba(14,165,233,0.25)]',
                  tone === 'removed' && 'border border-dashed border-white/50 bg-[#181c36] text-[#cfd9e0] line-through',
                  tone === 'kept' && 'bg-white/[0.14] font-bold text-white',
                  !tone && 'text-[#8a93b8]',
                )}>
                  {d}
                  {total > 1 && <span className="absolute -right-1.5 -top-1 rounded-full bg-amber-400 px-1 text-[8px] font-bold leading-3 text-[#181c36]">×{total}</span>}
                </span>
              </span>
            </span>
          )
        })}
        {m.after.length === 0 && <span className="ml-3 mt-3 text-[11px] text-[#8a93b8]">{priced ? 'sin cobro' : 'sin fecha'}</span>}
      </div>
      <p className="sr-only">
        {removed.map((x) => `Sale el ${x.date.getDate()}. `)}{added.map((x) => `Entra el ${x.date.getDate()}. `)}{kept.map((x) => `Sigue el ${x.date.getDate()}. `)}
      </p>
    </li>
  )
}

/**
 * Month by month, on a rail: the date that leaves (struck through), the one that arrives (lit) and the ones that stay,
 * with what that month is charged. Wide screens have room for the days in between, so they get a calendar row per month.
 */
export function MoveTimeline({ months, ongoing }: { months: ImpactMonth[]; ongoing?: string }) {
  return (
    <>
    <ol className="hidden space-y-2 lg:block">
      {months.map((m) => <MonthRow key={m.month} m={m} />)}
    </ol>
    {ongoing && <p className="hidden text-center text-[11px] text-[#cfd9e0] lg:block">{ongoing}</p>}

    <ol className="pt-1 lg:hidden">
      {months.map((m, i) => {
        const [y, mm] = m.month.split('-').map(Number)
        const { removed, added, kept } = split(m)
        const priced = [...m.before, ...m.after].some((x) => x.amount !== undefined)
        const last = i === months.length - 1
        return (
          <li key={m.month} className="flex gap-3">
            <div className="w-9 flex-shrink-0 pt-2.5 text-right leading-none">
              <p className={clsx('text-xs font-bold uppercase', m.changed ? 'text-[#f3f5f6]' : 'text-[#8a93b8]')}>{format(new Date(y, mm - 1, 1), 'MMM', { locale: es }).replace('.', '')}</p>
              <p className="mt-1 font-mono text-[10px] text-[#8a93b8]">{y}</p>
            </div>

            {/* the rail */}
            <div className="relative flex w-3 flex-shrink-0 justify-center" aria-hidden="true">
              <span className={clsx('absolute w-px bg-white/15', i === 0 ? 'top-4' : 'top-0', last && !ongoing ? 'h-4' : 'bottom-0')} />
              <span className={clsx('relative mt-3.5 h-3 w-3 rounded-full border-2', m.changed ? 'border-sky-300 bg-sky-500 shadow-[0_0_0_4px_rgba(14,165,233,0.18)]' : 'border-white/30 bg-[#181c36]')} />
            </div>

            <div className={clsx('mb-2 flex min-w-0 flex-1 items-center justify-between gap-2 rounded-2xl px-2.5 py-2', m.changed ? 'border border-white/10 bg-white/[0.04]' : 'border border-transparent')}>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {removed.map((x, k) => <Leaf key={`r${k}`} item={x} tone="removed" />)}
                {removed.length > 0 && added.length > 0 && <ArrowRight size={14} className="text-[#8a93b8]" aria-hidden="true" />}
                {kept.map((x, k) => <Leaf key={`k${k}`} item={x} tone="kept" />)}
                {added.map((x, k) => <Leaf key={`a${k}`} item={x} tone="added" />)}
                {m.after.length === 0 && <span className="text-[11px] text-[#8a93b8]">{priced ? 'sin cobro' : 'sin fecha'}</span>}
              </div>

              <Totals m={m} />
            </div>
          </li>
        )
      })}

      {ongoing && (
        <li className="flex gap-3">
          <span className="w-9 flex-shrink-0" />
          <span className="flex w-3 flex-shrink-0 flex-col items-center gap-1" aria-hidden="true">
            {[0, 1, 2].map((d) => <span key={d} className="h-1 w-1 rounded-full" style={{ background: `rgba(255,255,255,${0.35 - d * 0.1})` }} />)}
          </span>
          <p className="text-[11px] text-[#cfd9e0]">{ongoing}</p>
        </li>
      )}
    </ol>
    </>
  )
}
