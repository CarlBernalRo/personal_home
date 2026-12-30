import { useState } from 'react'
import { addDays, format, startOfDay, startOfWeek } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { amountFor, formatCOP, isMoneyMasked, ownPaidAmount } from '@/shared'
import { STATUS_META, entryDisplayDate, entryStatusKey } from '@/components/fixed/status'
import { flowKind, worst, type FlowItem, type TimelineEntry } from './MoneyTimeline'

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/** 1.441.000 → "1,4 M"; 64.300 → "64 mil"; 4.200 → "4,2 mil": short enough for a calendar cell. */
export function shortCOP(v: number): string {
  if (isMoneyMasked()) return '••'
  const a = Math.abs(v)
  const t = (n: number) => n.toFixed(1).replace('.', ',').replace(/,0$/, '')
  if (a >= 1_000_000) return `${t(a / 1_000_000)} M`
  if (a >= 10_000) return `${Math.round(a / 1000)} mil`
  if (a >= 1000) return `${t(a / 1000)} mil`
  return `${Math.round(a)}`
}

/** Even shorter, for a phone's cell: "1,5M", "220k". */
function tinyCOP(v: number): string {
  if (isMoneyMasked()) return '••'
  const a = Math.abs(v)
  if (a >= 1_000_000) return `${(a / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')}M`
  if (a >= 1000) return `${Math.round(a / 1000)}k`
  return `${Math.round(a)}`
}

interface Day {
  out: number
  inn: number
  count: number
  dots: string[]
  alert: boolean
  /** A fixed payment still to be made on that day. */
  due: boolean
}

interface Props {
  bounds: { start: Date; end: Date }
  /** The same (already filtered) fixed entries and movements the list shows. */
  entries: TimelineEntry[]
  items: FlowItem[]
  /** The day the list is showing at its top (start of day, ms). */
  activeDay: number | null
  onPickDay: (day: number) => void
}

/**
 * The pay period drawn as a calendar, week by week, from its first day to its last (not the calendar month: a
 * period crosses two). Each day is tinted by how much money left that day, carries a dot per kind of movement, and
 * opens that day in the list next to it. The last column sums each week.
 */
export function PeriodCalendar({ bounds, entries, items, activeDay, onPickDay }: Props) {
  const days = new Map<number, Day>()
  const at = (d: Date) => {
    const k = startOfDay(d).getTime()
    let x = days.get(k)
    if (!x) { x = { out: 0, inn: 0, count: 0, dots: [], alert: false, due: false }; days.set(k, x) }
    return x
  }
  const dot = (x: Day, c: string) => { if (!x.dots.includes(c)) x.dots.push(c) }

  for (const e of entries) {
    const d = entryDisplayDate(e)
    if (!d) continue
    const x = at(d)
    const k = entryStatusKey(e)
    x.count++
    dot(x, STATUS_META[worst([k])].dot)
    if (k === 'arrears' || k === 'overdue') x.alert = true
    if (e.owner) continue
    // what is still owed counts as money that leaves that day; what was paid, as what left
    if (e.owed.length > 0) { x.out += e.total; x.due = true }
    else if (e.payment) x.out += ownPaidAmount(e.payment)
    else { x.out += amountFor(e.fe, e.hostMonth); x.due = true }
  }
  for (const i of items) {
    const x = at(i.date)
    x.count++
    dot(x, flowKind(i.kind).color)
    if (i.kind === 'transfer' || i.kind === 'reminder' || i.history || i.cash) continue
    if (i.amount < 0) x.out += -i.amount
    else x.inn += i.amount
  }

  const max = Math.max(1, ...[...days.values()].map((d) => d.out))
  const today = startOfDay(new Date()).getTime()
  const first = startOfDay(bounds.start)
  const last = startOfDay(new Date(bounds.end.getTime() - 86_400_000))
  const weeks: Date[][] = []
  for (let w = startOfWeek(first, { weekStartsOn: 1 }); w <= last; w = addDays(w, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)))
  }
  const inPeriod = (d: Date) => d >= first && d <= last
  // a period crosses two months: each gets a chip on top, and hovering it (or one of its days) lights up its days
  const mk = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`
  const [hoverMonth, setHoverMonth] = useState<string | null>(null)
  const months: { key: string; label: string; from: number; to: number; out: number }[] = []
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const key = mk(d)
    let m = months.find((x) => x.key === key)
    if (!m) { m = { key, label: format(d, 'MMMM yyyy', { locale: es }), from: d.getDate(), to: d.getDate(), out: 0 }; months.push(m) }
    m.to = d.getDate()
    m.out += days.get(d.getTime())?.out ?? 0
  }

  return (
    <div className="flex flex-col gap-3" onMouseLeave={() => setHoverMonth(null)}>
      <div className="flex flex-wrap items-stretch gap-2">
        {months.map((m, i) => {
          const on = hoverMonth === m.key
          return (
            <div
              key={m.key}
              onMouseEnter={() => setHoverMonth(m.key)}
              className={clsx('flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 transition',
                on ? 'border-acc bg-acc/10 shadow-card' : 'border-line bg-s2')}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className={clsx('h-2.5 w-2.5 flex-shrink-0 rounded-full', i === 0 ? 'bg-hot' : 'bg-acc')} aria-hidden="true" />
                <span className="truncate font-display text-sm font-bold capitalize text-t1">{m.label}</span>
                <span className="whitespace-nowrap text-[11px] text-t3">del {m.from} al {m.to}</span>
              </span>
              {m.out > 0 && <span className="whitespace-nowrap font-display text-xs font-bold tabular-nums text-t2 max-sm:hidden">−{shortCOP(m.out)}</span>}
            </div>
          )
        })}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(7,minmax(0,1fr))_4.75rem] sm:gap-1.5 text-center text-[11px] font-semibold text-t3">
        {WEEKDAYS.map((w, i) => <span key={w} className={clsx(i >= 5 && 'text-hot-fg')}>{w}</span>)}
        <span className="max-sm:hidden">Semana</span>
      </div>

      <div className="flex flex-col gap-1.5">
        {weeks.map((week) => {
          const weekOut = week.filter(inPeriod).reduce((s, d) => s + (days.get(d.getTime())?.out ?? 0), 0)
          return (
            <div key={week[0].getTime()} className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(7,minmax(0,1fr))_4.75rem] sm:gap-1.5">
              {week.map((d) => {
                const k = d.getTime()
                if (!inPeriod(d)) return <span key={k} className="rounded-xl border border-dashed border-line/60 opacity-40" aria-hidden="true" />
                const x = days.get(k)
                const isToday = k === today
                const ahead = k > today
                const active = activeDay === k
                const heat = x && x.out > 0 ? 0.1 + 0.45 * Math.sqrt(x.out / max) : 0
                const label = `${format(d, "EEEE d 'de' MMMM", { locale: es })}${x ? `: ${x.count} ${x.count === 1 ? 'movimiento' : 'movimientos'}${x.out ? `, salieron ${formatCOP(x.out)}` : ''}${x.inn ? `, entraron ${formatCOP(x.inn)}` : ''}` : ', sin movimientos'}`
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onPickDay(k)}
                    onMouseEnter={() => setHoverMonth(mk(d))}
                    aria-label={label}
                    aria-current={isToday ? 'date' : undefined}
                    className={clsx(
                      'group relative flex h-[58px] min-w-0 flex-col overflow-hidden rounded-lg border p-1 text-left sm:h-[74px] sm:rounded-xl sm:p-1.5 transition hover:-translate-y-0.5 hover:shadow-card',
                      ahead && x?.due ? 'border-2 border-dashed border-warn/70' : 'border-line',
                      hoverMonth && (hoverMonth === mk(d) ? 'ring-1 ring-acc/50' : 'opacity-35 saturate-50'),
                      !x && 'bg-s1',
                      active && 'ring-2 ring-acc ring-offset-1 ring-offset-canvas',
                      x?.alert && 'sched-alert',
                    )}
                    style={x ? { backgroundColor: heat ? `rgb(var(--coral) / ${heat.toFixed(2)})` : 'rgb(var(--s1))', '--alert': 'rgba(244,63,94,0.6)' } as React.CSSProperties : undefined}
                  >
                    {x && x.inn > 0 && <span className="absolute inset-x-0 top-0 h-1 bg-pos" aria-hidden="true" />}
                    <span className="flex items-start justify-between gap-1">
                      <span
                        className={clsx('rounded-full font-display text-[13px] font-bold leading-none', isToday ? 'px-1.5 py-1 text-on' : 'py-0.5 text-t1')}
                        style={isToday ? { background: 'var(--grad-hero)' } : undefined}
                      >
                        {d.getDate()}
                        {(d.getDate() === 1 || k === first.getTime()) && <span className="ml-0.5 text-[10px] font-semibold max-sm:hidden">{format(d, 'MMM', { locale: es }).replace('.', '')}</span>}
                      </span>
                      {x && x.count > 1 && <span className="text-[10px] font-semibold text-t3 max-sm:hidden">{x.count}</span>}
                    </span>
                    <span className="mt-auto truncate font-display text-[10px] font-bold tabular-nums sm:text-[12px]">
                      {x?.out ? <span className={ahead && x.due ? 'text-warn' : 'text-t1'}><span className="max-sm:hidden">−{shortCOP(x.out)}</span><span className="sm:hidden">{tinyCOP(x.out)}</span></span> : x?.inn ? <span className="text-pos"><span className="max-sm:hidden">+{shortCOP(x.inn)}</span><span className="sm:hidden">+{tinyCOP(x.inn)}</span></span> : null}
                    </span>
                    {x && (
                      <span className="mt-0.5 flex gap-[3px]" aria-hidden="true">
                        {x.dots.slice(0, 5).map((c) => <span key={c} className="h-1.5 w-1.5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: c }} />)}
                      </span>
                    )}
                  </button>
                )
              })}
              <span className="flex flex-col items-end justify-center rounded-xl bg-s2 px-1.5 text-right max-sm:hidden">
                <span className="whitespace-nowrap font-display text-[12px] font-bold tabular-nums text-t1">{weekOut ? `−${shortCOP(weekOut)}` : '—'}</span>
                <span className="text-[10px] text-t3">{format(week[0], 'd MMM', { locale: es }).replace('.', '')}</span>
              </span>
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-t2">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-8 rounded" style={{ background: 'linear-gradient(90deg, rgb(var(--coral) / 0.1), rgb(var(--coral) / 0.55))' }} aria-hidden="true" />
          Más color, más dinero sale ese día
        </span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border-2 border-dashed border-warn/70" aria-hidden="true" /> Pago por hacer</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-1 w-3 rounded bg-pos" aria-hidden="true" /> Entró dinero</span>
      </div>
    </div>
  )
}
