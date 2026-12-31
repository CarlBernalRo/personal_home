import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, format, startOfDay } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronDown } from 'lucide-react'
import { clsx } from 'clsx'
import type { DashboardData } from '@/hooks/useDashboardData'
import { useHouseholdOwed } from '@/hooks/useHouseholdOwed'
import { useMyHouseholds } from '@/hooks/useMyHouseholds'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { HOUSEHOLD, INCOME, useScheduleDays, type Day, type Item, type Track } from '@/components/dashboard/ExpensesSchedule'
import { SERIES } from '@/components/dashboard/shared'
import { Tile } from './HomeBlocks'

const TRACKS: { track: Track; label: string; color: string }[] = [
  { track: 'income', label: 'Ingresos', color: INCOME },
  { track: 'fixed', label: 'Fijos', color: SERIES.fixed },
  { track: 'additional', label: 'Adicionales', color: SERIES.additional },
  { track: 'occasional', label: 'Ocasionales', color: SERIES.occasional },
  { track: 'household', label: 'Compartidos', color: HOUSEHOLD },
]

const counts = (i: Item) => !i.state.startsWith('Anterior')

/**
 * The pay period as a vertical line, one stop per day that has money moving. Each stop has a ball per type
 * (with how many there are), so a glance tells which days carry fixed payments, spends or money in. Tap a day
 * to see what is in it. It opens on today.
 */
export function PeriodSchedule({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const household = useHouseholdOwed(true)
  const householdList = useMyHouseholds(true)
  const period = data.salary.currentPeriod
  const today = startOfDay(new Date())
  const from = startOfDay(period?.start ?? addDays(today, -15))
  const to = startOfDay(period?.end ?? addDays(today, 16))
  const days = useScheduleDays(data, from, to, household, householdList)
  const [open, setOpen] = useState<number | null>(null)
  const todayRef = useRef<HTMLLIElement>(null)
  const listRef = useRef<HTMLOListElement>(null)

  // today always has a stop, so "where am I" is on the line even on a quiet day
  const stops = useMemo<Day[]>(() => {
    const t = today.getTime()
    if (days.some((d) => d.day === t) || t < from.getTime() || t >= to.getTime()) return days
    return [...days, { day: t, date: new Date(t), fixed: [], additional: [], occasional: [], household: [], income: [] }].sort((a, b) => a.day - b.day)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, today.getTime()])

  // open on today: scroll the line (not the page) so today sits near the top
  useEffect(() => {
    const list = listRef.current, row = todayRef.current
    if (!list || !row) return
    list.scrollTop = Math.max(0, row.offsetTop - list.offsetTop - 12)
  }, [stops.length])

  // the period's money so far, and what is still ahead
  const sum = (pick: (d: Day) => Item[]) => stops.reduce((n, d) => n + pick(d).filter(counts).reduce((m, i) => m + i.amount, 0), 0)
  const came = sum((d) => d.income)
  const went = sum((d) => [...d.fixed, ...d.additional, ...d.occasional, ...d.household].filter((i) => !i.planned))
  const ahead = sum((d) => [...d.fixed, ...d.occasional, ...d.household].filter((i) => i.planned))

  const present = TRACKS.filter((t) => stops.some((d) => d[t.track].length > 0))
  const label = period
    ? `${format(from, 'd MMM', { locale: es })} – ${format(addDays(to, -1), 'd MMM', { locale: es })}`
    : 'Este mes'

  return (
    <Tile title="Cronograma" link={{ to: '/dinero', label: 'Mi dinero' }} className="flex flex-col xl:h-full xl:min-h-0">
      <p className="-mt-2 mb-3 text-xs text-t3">Período {label} · toca un día para ver qué tiene</p>
      {present.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-t2" aria-label="Tipos">
          {present.map((t) => (
            <li key={t.track} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} aria-hidden="true" /> {t.label}
            </li>
          ))}
          <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-warn" aria-hidden="true" /> Por vencer</li>
        </ul>
      )}

      {stops.length === 0 ? (
        <p className="py-6 text-center text-sm text-t3">Aún no hay movimientos en este período.</p>
      ) : (
        <ol ref={listRef} className="relative -mx-1 mb-3 max-h-[420px] min-h-0 overflow-y-auto px-1 xl:max-h-none xl:flex-1">
          {/* the spine */}
          <span className="pointer-events-none absolute bottom-2 left-[52px] top-2 w-0.5 rounded-full bg-line" aria-hidden="true" />
          {stops.map((d) => {
            const isToday = d.day === today.getTime()
            const future = d.day > today.getTime()
            const all = TRACKS.flatMap((t) => d[t.track])
            const urgent = [...d.fixed, ...d.household].some((i) => i.rank >= 4)
            const net = d.income.filter(counts).reduce((s, i) => s + i.amount, 0)
              - [...d.fixed, ...d.additional, ...d.occasional, ...d.household].filter(counts).reduce((s, i) => s + i.amount, 0)
            const expanded = open === d.day
            return (
              <li key={d.day} ref={isToday ? todayRef : undefined} className="relative">
                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : d.day)}
                  disabled={all.length === 0}
                  aria-expanded={all.length ? expanded : undefined}
                  className={clsx('group flex w-full items-center gap-3 rounded-2xl py-2 pr-2 text-left transition', all.length && 'hover:bg-s2', expanded && 'bg-s2')}
                >
                  <span className={clsx('w-10 flex-shrink-0 text-right leading-tight', future ? 'text-t3' : 'text-t1')}>
                    <span className="block font-display text-sm font-bold">{format(d.date, 'd')}</span>
                    <span className="block text-[10px] uppercase">{format(d.date, 'MMM', { locale: es }).replace('.', '')}</span>
                  </span>
                  {/* the stop on the spine */}
                  <span
                    className={clsx(
                      'relative z-[1] h-3.5 w-3.5 flex-shrink-0 rounded-full border-2',
                      isToday ? 'border-transparent [background:var(--grad-hero)] ring-4 ring-acc/25' : urgent ? 'border-danger bg-s1' : future ? 'border-dashed border-t3 bg-s1' : 'border-acc bg-s1',
                    )}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    {isToday && <span className="mb-0.5 block text-[11px] font-bold text-acc-fg">Hoy</span>}
                    {all.length === 0 ? (
                      <span className="text-xs text-t3">Sin movimientos</span>
                    ) : (
                      <span className="flex flex-wrap items-center gap-1">
                        {TRACKS.filter((t) => d[t.track].length > 0).map((t) => {
                          const n = d[t.track].length
                          // the ball keeps its type's colour; a ring says a payment in it is late (red) or about to be due (amber)
                          const top = Math.max(...d[t.track].map((i) => i.rank))
                          const pending = d[t.track].some((i) => i.planned)
                          return (
                            <span
                              key={t.track}
                              className={clsx(
                                'inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white shadow-sm',
                                top >= 5 ? 'ring-2 ring-danger ring-offset-1 ring-offset-s1' : top === 4 ? 'ring-2 ring-warn ring-offset-1 ring-offset-s1' : pending && 'opacity-70',
                              )}
                              style={{ background: t.color }}
                              title={`${t.label}: ${n}${pending ? ' por pagar' : ''}`}
                            >
                              {n}
                              <span className="sr-only"> {t.label}</span>
                            </span>
                          )
                        })}
                      </span>
                    )}
                  </span>
                  {all.length > 0 && (
                    <span className={clsx('flex-shrink-0 whitespace-nowrap text-right text-xs font-bold tabular-nums', net >= 0 ? 'text-pos' : 'text-t1')}>
                      {net >= 0 ? '+' : '−'}{money(Math.abs(net)).replace('-', '')}
                    </span>
                  )}
                  {all.length > 0 && <ChevronDown size={14} className={clsx('flex-shrink-0 text-t3 transition', expanded && 'rotate-180')} aria-hidden="true" />}
                </button>

                {expanded && (
                  <ul className="expand-in mb-2 ml-[68px] mr-1 space-y-1.5 rounded-2xl border border-line bg-s1 p-2.5">
                    {TRACKS.flatMap((t) => d[t.track].map((i) => ({ t, i }))).map(({ t, i }) => (
                      <li key={i.id} className="flex items-start gap-2 text-xs">
                        <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full" style={{ background: i.color || t.color }} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-t1">{i.label}</span>
                          <span className="block truncate text-[11px] text-t3">{[i.sub, i.state, i.note].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className={clsx('flex-shrink-0 whitespace-nowrap font-bold tabular-nums', t.track === 'income' ? 'text-pos' : 'text-t1')}>
                          {t.track === 'income' ? '+' : '−'}{money(i.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ol>
      )}

      <dl className="mt-auto grid grid-cols-1 gap-1.5 border-t border-line pt-3 sm:grid-cols-3 sm:gap-2 sm:text-center xl:grid-cols-1 xl:text-left">
        {[
          { k: 'Entró', v: came, cls: 'text-pos' },
          { k: 'Salió', v: went, cls: 'text-t1' },
          { k: 'Falta pagar', v: ahead, cls: 'text-warn' },
        ].map((x) => (
          <div key={x.k} className="flex items-baseline justify-between gap-2 rounded-2xl bg-s2 px-3 py-2 sm:block sm:px-2 xl:flex xl:px-3">
            <dt className="text-[11px] text-t3">{x.k}</dt>
            <dd className={clsx('whitespace-nowrap font-sans text-sm font-bold tabular-nums', x.cls)}>{money(x.v)}</dd>
          </div>
        ))}
      </dl>
    </Tile>
  )
}
