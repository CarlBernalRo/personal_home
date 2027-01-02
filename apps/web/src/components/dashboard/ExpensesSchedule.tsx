import { useEffect, useMemo, useRef, useState } from 'react'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { addMonths, format, startOfDay, startOfMonth } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, ListChecks, Maximize2, Pause, Play } from 'lucide-react'
import { clsx } from 'clsx'
import type { DashboardData } from '@/hooks/useDashboardData'
import { useFocusToday } from '@/hooks/useFocusToday'
import { useHouseholdOwed } from '@/hooks/useHouseholdOwed'
import { useMyHouseholds } from '@/hooks/useMyHouseholds'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { DetailModal, type Detail } from './DetailModal'
import { inkOn } from '@/components/ui/SegmentedBar'
import { AccountChip } from '@/components/ui/AccountChip'
import { amountFor, dueDateFor, getStatus, isPaused, monthKey, monthRange, occurrencesInMonth, PERSONAL_CATEGORIES, paymentKey, FIXED_EXPENSE_CATEGORIES } from '@/shared'
import { STATUS_META, type StatusKey } from '@/components/fixed/status'
import { DashCard, EmptyNote, SERIES } from './shared'

/** Months drawn, counted from the one the first confirmed salary falls in (the same axis as "Cronograma por período"). */
const MONTHS_SHOWN = 6
const DAY_MS = 86_400_000
/** Width of one day on the line: wide enough for a circle, so the line scrolls sideways. */
const DAY_W = 38
/** A run of days with nothing in it is not drawn day by day: it is squeezed into one short break of this width. */
const GAP_W = 24
/** The left column with the name of each row, and the height of a row of circles. */
const LABEL_W = 100
const LANE_H = 38
const LANES_TOP = 46

export interface Item {
  id: string
  label: string
  sub: string
  amount: number
  color: string
  /** Text for the state of a fixed payment; empty for spends. */
  state: string
  /** Urgency of the state (higher = needs more attention), to color the day's circle. */
  rank: number
  /** Account the money came out of (or, for an unpaid expense, the one it is set to be paid from). */
  accountId?: string
  /** The account is only the planned one: the payment is not made yet. */
  planned?: boolean
  /** For a payment made on a different day than its due date: when it was due. */
  note?: string
  /** Screenshot of the payment / spend sent from Telegram. */
  attachmentId?: string
}

/** Sky blue: what moves in the household (abonos paid and debts still to pay). */
export const HOUSEHOLD = SERIES.household

/** Green, like "te queda": money that came in. */
export const INCOME = SERIES.income

export type Track = 'fixed' | 'additional' | 'occasional' | 'household' | 'income'

/** Urgency from which a payment asks for attention: about to be due (4) or overdue (5). */
const URGENT = 4
const TRACK_ICON: Record<Track, string> = { income: 'money', fixed: 'receipt', additional: 'bag', occasional: 'repeat', household: 'housing' }
/** How long each day stays in focus while the line plays by itself. */
const PLAY_MS = 850

export interface Day {
  day: number
  date: Date
  fixed: Item[]
  additional: Item[]
  occasional: Item[]
  household: Item[]
  income: Item[]
}

const dayKey = (d: Date) => startOfDay(d).getTime()
const longDay = (d: Date) => format(d, "EEEE d 'de' MMMM", { locale: es })
const RANK: Record<string, number> = { overdue: 5, 'due-soon': 4, pending: 3, upcoming: 2, auto: 1, paid: 0 }

/**
 * Every day from `from` (inclusive) to `to` (exclusive) that has money moving, with what moved split by type:
 * fixed payments (on the day paid, or due), additional and occasional spends, money in and the shared expenses.
 */
export function useScheduleDays(
  data: Pick<DashboardData, 'salary' | 'fixed'>,
  from: Date,
  to: Date,
  household: ReturnType<typeof useHouseholdOwed>,
  householdList: ReturnType<typeof useMyHouseholds>,
): Day[] {
  const { salary, fixed } = data
  const today = new Date()
  return useMemo(() => {
    const inRange = (d: Date) => d.getTime() >= from.getTime() && d.getTime() < to.getTime()
    const map = new Map<number, Day>()
    const at = (date: Date) => {
      const k = dayKey(date)
      const d = map.get(k) ?? { day: k, date: new Date(k), fixed: [], additional: [], occasional: [], household: [], income: [] }
      map.set(k, d)
      return d
    }

    // every occurrence of every fixed expense due in the range, with the state it is in
    // one month beyond the range too: a bill due just after it may have been paid inside it
    for (const m of monthRange(monthKey(from), monthKey(to))) {
      for (const { fe, occMonth, due } of occurrencesInMonth(fixed.expenses, m)) {
        const payment = fixed.paymentIndex.get(paymentKey(fe.id, occMonth))
        // a payment is drawn on the day it was paid; an unpaid one on its due date
        const paidOn = payment?.paymentDate ? startOfDay(payment.paymentDate instanceof Date ? payment.paymentDate : new Date(payment.paymentDate)) : null
        const shownOn = paidOn && !isNaN(paidOn.getTime()) ? paidOn : due
        if (!inRange(shownOn)) continue
        const status = getStatus(fe, occMonth, payment, today)
        if (status === 'na') continue
        const key: StatusKey = payment ? ((payment as any).auto ? 'auto' : (payment as any).crossed ? 'crossed' : 'paid') : status
        at(shownOn).fixed.push({
          id: `${fe.id}|${occMonth}`,
          label: fe.concept as string,
          sub: FIXED_EXPENSE_CATEGORIES.find((c) => c.id === fe.category)?.label ?? '',
          amount: payment ? payment.paidAmount : amountFor(fe, occMonth),
          color: STATUS_META[key].dot,
          state: STATUS_META[key].label,
          rank: RANK[key] ?? 0,
          accountId: (payment ? (payment as any).accountId : fe.accountId) as string | undefined,
          planned: !payment,
          attachmentId: payment ? ((payment as any).attachmentId as string | undefined) : undefined,
          note: payment && shownOn.getTime() !== startOfDay(due).getTime() ? `vencía el ${format(due, "d 'de' MMM", { locale: es })}` : undefined,
        })
      }
    }

    // additional spends (the ones that count, and the older ones kept as history)
    for (const e of salary.personal as any[]) {
      // occasional spends and what the user put into shared expenses have their own rows
      if (e.variableBudgetId || e.householdExpenseId) continue
      const date = e.date instanceof Date ? e.date : new Date(e.date)
      if (!inRange(date)) continue
      const counted = Boolean(e.tracked)
      at(date).additional.push({
        id: e.id as string,
        label: e.description as string,
        sub: PERSONAL_CATEGORIES.find((c) => c.id === e.category)?.label ?? (e.category as string),
        amount: e.amount as number,
        color: counted ? SERIES.additional : '#6b7280',
        state: counted ? '' : 'Anterior · no cuenta',
        rank: 0,
        accountId: e.accountId as string | undefined,
        attachmentId: e.attachmentId as string | undefined,
      })
    }
    // spends of the occasional (variable) expenses
    const budgets = salary.budgets
    for (const e of salary.personal as any[]) {
      if (!e.variableBudgetId) continue
      const date = e.date instanceof Date ? e.date : new Date(e.date)
      if (!inRange(date)) continue
      const budget = budgets.find((b) => b.id === e.variableBudgetId)
      at(date).occasional.push({
        id: e.id as string,
        label: (e.description as string) || budget?.concept || 'Gasto ocasional',
        sub: budget?.concept ?? 'Ocasional',
        amount: e.amount as number,
        color: SERIES.occasional,
        state: '',
        rank: 0,
        accountId: e.accountId as string | undefined,
        attachmentId: e.attachmentId as string | undefined,
      })
    }
    // what is still to be spent of this period's occasional expenses, on their usual day (those without one have no date)
    const period = salary.currentPeriod
    if (period) {
      const periodMonth = monthKey(new Date(period.end.getTime() - DAY_MS))
      for (const b of budgets) {
        if (!b.active || b.source === 'household-debt' || !b.paymentDay || isPaused(b, periodMonth)) continue
        const due = monthRange(monthKey(period.start), periodMonth)
          .map((m) => dueDateFor(b.paymentDay, m))
          .find((d) => d && d.getTime() >= period.start.getTime() && d.getTime() < period.end.getTime())
        const spent = salary.variable.spends
          .filter((x) => x.budgetId === b.id && x.date >= period.start && x.date < period.end)
          .reduce((sum, x) => sum + x.amount, 0)
        if (!due || !inRange(due) || b.amount - spent <= 0) continue
        at(due).occasional.push({
          id: `budget|${b.id}`, label: b.concept, sub: 'Ocasional por gastar', amount: b.amount - spent,
          color: STATUS_META.upcoming.dot, state: 'Estimado', rank: RANK.upcoming, accountId: b.accountId, planned: true,
        })
      }
    }
    // money that came in: the confirmed salaries and the extra incomes
    for (const s of salary.salaries as any[]) {
      if (!inRange(s.date)) continue
      at(s.date).income.push({ id: `sal|${s.id}`, label: 'Sueldo', sub: 'Sueldo', amount: s.amount, color: INCOME, state: 'Recibido', rank: 0, accountId: s.accountId, attachmentId: s.attachmentId })
    }
    for (const x of salary.extras as any[]) {
      if (!inRange(x.date)) continue
      at(x.date).income.push({ id: `ext|${x.id}`, label: x.concept, sub: 'Ingreso adicional', amount: x.amount, color: INCOME, state: 'Recibido', rank: 0, accountId: x.accountId, attachmentId: x.attachmentId })
    }

    // household: what the user put into shared expenses and paid as abonos (real money out), and what is still owed
    const houseName = (id: string) => householdList.find((h) => h.id === id)?.name ?? 'Grupo'
    for (const e of salary.personal as any[]) {
      if (!e.householdExpenseId) continue
      const date = e.date instanceof Date ? e.date : new Date(e.date)
      if (!inRange(date)) continue
      at(date).household.push({
        id: e.id as string, label: e.description as string, sub: 'Tu aporte a un gasto compartido', amount: e.amount as number,
        color: HOUSEHOLD, state: 'Pagado', rank: 0, accountId: e.accountId as string | undefined, attachmentId: e.attachmentId as string | undefined,
      })
    }
    for (const a of household.abonos) {
      if (!inRange(a.date)) continue
      at(a.date).household.push({
        id: `abono|${a.id}`,
        label: 'Abono en el grupo',
        sub: houseName(a.householdId),
        amount: a.amount,
        color: HOUSEHOLD,
        state: 'Pagado',
        rank: 0,
        accountId: a.accountId,
        attachmentId: a.attachmentId,
      })
    }
    for (const l of household.lines) {
      // a debt without an agreed date is owed already: it sits on today
      const when = l.dueDate ?? startOfDay(today)
      if (!inRange(when)) continue
      const left = Math.round((startOfDay(when).getTime() - startOfDay(today).getTime()) / DAY_MS)
      const key: StatusKey = !l.dueDate ? 'pending' : left < 0 ? 'overdue' : left <= 7 ? 'due-soon' : 'upcoming'
      at(when).household.push({
        id: `debt|${l.id}`,
        label: l.concept,
        sub: `Deuda · ${houseName(l.householdId)}`,
        amount: l.remaining,
        color: STATUS_META[key].dot,
        state: STATUS_META[key].label,
        rank: RANK[key] ?? 0,
        planned: true,
        note: l.dueDate ? undefined : 'sin fecha de pago',
      })
    }
    return [...map.values()].sort((a, b) => a.day - b.day)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixed.expenses, fixed.paymentIndex, salary.personal, salary.salaries, salary.extras, salary.budgets, salary.variable, salary.currentPeriod, household.abonos, household.lines, householdList, from.getTime(), to.getTime()])
}

/**
 * The spending along time, on one horizontal line like "Cronograma por período": each day that has payments
 * is a circle with how many there are. A day with fixed expenses and additional spends gets two circles (the
 * fixed one colored by its most urgent state, the additional one in the spends' color). Click a circle to see
 * what is behind it.
 */
export function ExpensesSchedule({ data }: { data: Pick<DashboardData, 'salary' | 'fixed'> }) {
  const { salary, fixed } = data
  const money = useMoneyMask()
  // the day under the pointer (or reached with the arrows / the player), and the type the user isolated
  const [focus, setFocus] = useState<number | null>(null)
  const [only, setOnly] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false)
  // walking the line (player or arrows, paused or not): the day it is on gets a border
  const [walking, setWalking] = useState(false)
  const today = new Date()
  const [selected, setSelected] = useState<{ track: Track; day: number } | null>(null)
  const household = useHouseholdOwed(true)
  const householdList = useMyHouseholds(true)
  const scroller = useRef<HTMLDivElement>(null)

  const earliest = [...salary.periods].sort((a, b) => a.start.getTime() - b.start.getTime())[0]?.start
  const from = startOfMonth(earliest && earliest.getTime() < today.getTime() ? earliest : today)
  const to = startOfMonth(addMonths(from, MONTHS_SHOWN))
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => addMonths(from, i))

  const days = useScheduleDays(data, from, to, household, householdList)

  // The axis: only the days that have something (and today, so its mark has a place) take room; the empty stretches
  // between them are squeezed into a short break. `x` maps any date onto it, so months and salary periods follow along.
  const todayKey = dayKey(today)
  const axis = useMemo(() => {
    const keys = new Set(days.map((d) => d.day))
    if (todayKey >= from.getTime() && todayKey < to.getTime()) keys.add(todayKey)
    const cells = [...keys].sort((a, b) => a - b)
    const left = new Map<number, number>()
    const breaks: { at: number; days: number }[] = []
    let cursor = 0
    cells.forEach((k, i) => {
      if (i > 0) {
        const empty = Math.round((k - cells[i - 1]) / DAY_MS) - 1
        if (empty > 0) { breaks.push({ at: cursor + GAP_W / 2, days: empty }); cursor += GAP_W }
      }
      left.set(k, cursor)
      cursor += DAY_W
    })
    const width = Math.max(cursor, DAY_W)
    const x = (date: Date) => {
      const t = dayKey(date)
      if (cells.length === 0 || t <= cells[0]) return 0
      if (t > cells[cells.length - 1]) return width
      const exact = left.get(t)
      if (exact !== undefined) return exact
      // inside a squeezed stretch: placed in proportion to how far through it the date is
      const next = cells.findIndex((c) => c > t)
      const prev = cells[next - 1]
      const empty = Math.round((cells[next] - prev) / DAY_MS) - 1
      const through = (Math.round((t - prev) / DAY_MS) - 1) / empty
      return left.get(prev)! + DAY_W + GAP_W * through
    }
    return { cells, left, breaks, width, x }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, todayKey, from.getTime(), to.getTime()])
  const { x, width: axisW } = axis

  // open on today, so the nearest payments are the first thing seen
  const todayCell = axis.left.get(todayKey)
  useFocusToday(scroller, () => (todayCell !== undefined ? todayCell + DAY_W / 2 : null), days.length > 0)

  const periods = salary.periods.filter((p) => p.end.getTime() > from.getTime() && p.start.getTime() < to.getTime())
  const todayX = todayCell !== undefined ? todayCell + DAY_W / 2 : -1

  const picked = (() => {
    if (!selected) return null
    const d = days.find((b) => b.day === selected.day)
    if (!d) return null
    const items = d[selected.track]
    return { date: d.date, items, total: items.reduce((s, i) => s + i.amount, 0) }
  })()

  // the focus rests on today: it only leaves while the pointer, the arrows or the player are on another day
  const focusKey = focus ?? todayKey
  const focused: Day = days.find((d) => d.day === focusKey) ?? { day: focusKey, date: new Date(focusKey), fixed: [], additional: [], occasional: [], household: [], income: [] }
  const prevDay = [...days].reverse().find((d) => d.day < focusKey)
  const nextDay = days.find((d) => d.day > focusKey)

  // the days with something overdue, to jump to them
  const lateDays = days.filter((d) => [...d.fixed, ...d.household].some((i) => i.rank === 5))
  const lateCount = lateDays.reduce((n, d) => n + [...d.fixed, ...d.household].filter((i) => i.rank === 5).length, 0)

  const total = (items: Item[]) => items.reduce((sum, i) => sum + (i.state.startsWith('Anterior') ? 0 : i.amount), 0)
  // what had come in and gone out of the current period's money by the day in focus
  const period = periods.find((p) => focusKey !== null && focusKey >= p.start.getTime() && focusKey < p.end.getTime())
  const upTo = period ? days.filter((d) => d.day >= startOfDay(period.start).getTime() && d.day <= (focusKey as number)) : []
  const runningIn = upTo.reduce((sum, d) => sum + total(d.income), 0)
  const runningOut = upTo.reduce((sum, d) => sum + total([...d.fixed, ...d.additional, ...d.occasional, ...d.household].filter((i) => !i.planned)), 0)

  const scrollTo = (key: number) => {
    const el = scroller.current
    const left = axis.left.get(key)
    if (el && left !== undefined) el.scrollTo({ left: Math.max(0, left + DAY_W / 2 - el.clientWidth / 2), behavior: 'smooth' })
  }
  const go = (key: number) => {
    setFocus(key)
    scrollTo(key)
  }
  const step = (d: Day | undefined) => {
    if (!d) return
    setPlaying(false)
    setWalking(true)
    go(d.day)
  }
  /** Back to today. */
  const rest = () => {
    setPlaying(false)
    setWalking(false)
    setFocus(null)
    scrollTo(todayKey)
  }
  /** The pointer or a click takes the focus; the player is not interrupted by circles passing under a still pointer. */
  const look = (key: number) => {
    if (playing) return
    setWalking(false)
    setFocus(key)
  }

  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      // it walks one salary period and ends where it should be left: on today
      if (nextDay && period && nextDay.day < period.end.getTime()) go(nextDay.day)
      else rest()
    }, PLAY_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, focusKey, days.length])

  function play() {
    if (playing) { setPlaying(false); return }
    // paused half way: it goes on from there; otherwise it starts where the current period does
    if (!walking) {
      const current = periods.find((p) => todayKey >= p.start.getTime() && todayKey < p.end.getTime())
      const first = (current && days.find((d) => d.day >= startOfDay(current.start).getTime())) || days[0]
      if (!first) return
      go(first.day)
    }
    setWalking(true)
    setPlaying(true)
  }

  function detailOf(): Detail | null {
    if (!picked || !selected) return null
    const track = lanes.find((l) => l.track === selected.track)
    const color = track?.color ?? SERIES.fixed
    return {
      title: `${track?.label ?? ''} · ${longDay(picked.date)}`,
      caption: selected.track === 'income' ? 'Entró' : 'Total del día',
      total: total(picked.items),
      tone: color,
      icon: ListChecks,
      rows: picked.items.map((i) => ({
        key: i.id, label: i.label, amount: i.amount, color: i.color, icon: TRACK_ICON[selected.track],
        sub: [i.sub, i.state, i.note].filter(Boolean).join(' · '),
        extra: i.accountId || i.attachmentId ? (
          <span className="flex items-center justify-between gap-2">
            <AccountChip account={salary.accounts.find((a: any) => a.id === i.accountId)} planned={i.planned} />
            {i.attachmentId && <AttachmentButton compact attachmentId={i.attachmentId} />}
          </span>
        ) : undefined,
      })),
    }
  }

  // where the circles start arriving from
  const todayCol = days.filter((d) => d.day < todayKey).length

  const circle = (track: Track, d: Day, items: Item[]) => {
    if (items.length === 0) return null
    // How many payments sit in each state (or color), most urgent first: the circle is split in those proportions
    const groups = new Map<string, { color: string; state: string; rank: number; count: number }>()
    for (const i of items) {
      const g = groups.get(i.color) ?? { color: i.color, state: i.state, rank: i.rank, count: 0 }
      g.count += 1
      groups.set(i.color, g)
    }
    const parts = [...groups.values()].sort((a, b) => b.rank - a.rank || b.count - a.count)
    const mixed = parts.length > 1
    let acc = 0
    const stops = parts.map((g) => {
      const from = (acc / items.length) * 100
      acc += g.count
      return `${g.color} ${from}% ${(acc / items.length) * 100}%`
    })
    // a short tooltip: how many and in what state, plus the total; the list of payments is one click away
    const plural = (state: string, n: number) => {
      const t = state.toLowerCase()
      if (n === 1 || !t || t.startsWith('anterior') || t === 'por vencer') return t
      return t.startsWith('pagado autom') ? t.replace('pagado', 'pagados') : `${t}s`
    }
    const kind = track === 'fixed' ? (items.length === 1 ? 'gasto fijo' : 'gastos fijos')
      : track === 'income' ? (items.length === 1 ? 'ingreso' : 'ingresos')
      : track === 'household' ? (items.length === 1 ? 'movimiento del grupo' : 'movimientos del grupo')
      : track === 'occasional' ? (items.length === 1 ? 'gasto ocasional' : 'gastos ocasionales')
      : (items.length === 1 ? 'gasto adicional' : 'gastos adicionales')
    const mix = mixed ? ` (${parts.map((g) => `${g.count} ${g.state ? plural(g.state, g.count) : 'adicionales'}`).join(', ')})` : ''
    const label = `${format(d.date, "d 'de' MMMM", { locale: es })} · ${items.length} ${kind}${mix} · ${money(items.reduce((sum, i) => sum + i.amount, 0))}`
    const on = d.day === focusKey
    // parts come most urgent first
    const alert = parts[0].rank >= URGENT ? parts[0].color : null
    return (
      <button
        key={track}
        type="button"
        onClick={() => { setPlaying(false); setSelected({ track, day: d.day }) }}
        onMouseEnter={() => look(d.day)}
        onFocus={() => look(d.day)}
        title={label}
        aria-label={label}
        className={clsx('relative z-10 flex items-center justify-center rounded-full transition-all duration-200 hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white', on ? 'h-[32px] w-[32px]' : 'h-[26px] w-[26px]', alert && 'sched-alert')}
        style={{ ...(mixed ? { background: `conic-gradient(${stops.join(', ')})` } : { backgroundColor: parts[0].color }), ...(alert ? ({ '--alert': alert } as React.CSSProperties) : {}) }}
      >
        {mixed ? (
          // a dark center keeps the number readable over any mix of colors; the ring shows the proportions
          <span className="w-[16px] h-[16px] rounded-full bg-s1 flex items-center justify-center text-[11px] font-bold font-mono text-white">{items.length}</span>
        ) : (
          <span className="text-[12px] font-bold font-mono" style={{ color: inkOn(parts[0].color) }}>{items.length}</span>
        )}
      </button>
    )
  }

  // The rows of the chart: only those that have something at some point, each labeled on the left
  const lanes = ([
    { track: 'income', label: 'Ingresos', color: INCOME },
    { track: 'fixed', label: 'Gastos fijos', color: SERIES.fixed },
    { track: 'additional', label: 'Adicionales', color: SERIES.additional },
    { track: 'occasional', label: 'Ocasionales', color: SERIES.occasional },
    { track: 'household', label: 'Compartidos', color: HOUSEHOLD },
  ] as { track: Track; label: string; color: string }[]).filter((l) => days.some((d) => d[l.track].length > 0))
  const axisY = LANES_TOP + lanes.length * LANE_H + 2
  const chartH = axisY + 24

  return (
    <DashCard
      title="Cronograma de gastos"
      eyebrow="Histórico completo"
      icon={ListChecks}
      tone="#52b69a"
      info="Pasa el cursor por un día para verlo arriba, usa las flechas o el botón de reproducir para recorrerlos y toca el nombre de una fila para resaltarla. Cada círculo es un día con pagos y dice cuántos son: el de gastos fijos va coloreado por su estado de pago y el de adicionales en violeta, el de ocasionales en rosa (lo gastado y lo que falta, en su día usual), el de compartidos en azul cielo (tus aportes, abonos y deudas por pagar; las que no tienen fecha salen hoy) y los ingresos (sueldo e ingresos adicionales) en verde. Si un día tiene de varios tipos, aparecen varios círculos. Haz clic en uno para ver el detalle. Desliza para recorrer los meses."
    >
      {days.length === 0 ? (
        <EmptyNote icon={ListChecks}>Aún no hay gastos para dibujar.</EmptyNote>
      ) : (
        <div onMouseLeave={() => { if (!playing && !walking) setFocus(null) }}>
          {focused && (
            <div className="mb-3 rounded-2xl border border-white/10 bg-gradient-to-br from-sky-500/[0.12] via-violet-500/[0.07] to-transparent p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => step(prevDay)} disabled={!prevDay} className="rounded-full border border-white/15 p-1.5 text-slate-200 enabled:hover:bg-white/10 disabled:opacity-30" aria-label="Día anterior con movimientos"><ChevronLeft size={15} /></button>
                  <button type="button" onClick={play} className="rounded-full bg-sky-400 p-2 text-ink transition hover:scale-110 hover:bg-sky-300" aria-label={playing ? 'Pausar el recorrido' : 'Recorrer el período'}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
                  <button type="button" onClick={() => step(nextDay)} disabled={!nextDay} className="rounded-full border border-white/15 p-1.5 text-slate-200 enabled:hover:bg-white/10 disabled:opacity-30" aria-label="Día siguiente con movimientos"><ChevronRight size={15} /></button>
                  <p className="ml-1 text-sm font-bold capitalize text-t1">{longDay(focused.date)}{focused.day === todayKey && <span className="ml-2 rounded-full bg-sky-400 px-2 py-0.5 align-middle text-[11px] font-bold text-ink">Hoy</span>}</p>
                </div>
                {lateCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      // each click goes to the next one
                      step(lateDays.find((d) => d.day > focusKey) ?? lateDays[0])
                    }}
                    className="sched-alert rounded-full bg-rose-500/20 px-3 py-1 text-[11px] font-bold text-rose-300 hover:bg-rose-500/30"
                    style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}
                  >
                    {lateCount} {lateCount === 1 ? 'pago vencido' : 'pagos vencidos'} · ver
                  </button>
                )}
                {period && (
                  <dl className="flex gap-4 text-right">
                    <div><dt className="text-[11px] text-slate-400">Entró hasta aquí</dt><dd className="font-mono text-sm font-bold text-emerald-300"><AnimatedNumber value={runningIn} format={money} /></dd></div>
                    <div><dt className="text-[11px] text-slate-400">Salió hasta aquí</dt><dd className="font-mono text-sm font-bold text-white"><AnimatedNumber value={runningOut} format={money} /></dd></div>
                  </dl>
                )}
              </div>
              <ul key={focused.day} className="mt-3 flex min-h-[48px] flex-wrap items-center gap-2">
                {lanes.every((l) => focused[l.track].length === 0) && <li className="sched-rise text-xs text-slate-400">Sin movimientos este día.</li>}
                {lanes.filter((l) => focused[l.track].length > 0).map((l, i) => {
                  const urgent = focused[l.track].reduce<Item | null>((top, x) => (x.rank >= URGENT && x.rank > (top?.rank ?? 0) ? x : top), null)
                  return (
                  <li key={l.track} className="sched-rise" style={{ animationDelay: `${i * 60}ms` }}>
                    <button type="button" onClick={() => { setPlaying(false); setSelected({ track: l.track, day: focused.day }) }} className={clsx('flex items-center gap-2.5 rounded-xl bg-s1 px-3 py-2 text-left transition hover:-translate-y-0.5', urgent && 'sched-alert')} style={urgent ? ({ '--alert': urgent.color } as React.CSSProperties) : undefined}>
                      <span className="h-8 w-1 rounded-full" style={{ backgroundColor: l.color }} aria-hidden="true" />
                      <span>
                        <span className="block max-w-[200px] truncate text-[11px] text-slate-400">{focused[l.track].length === 1 ? focused[l.track][0].label : `${l.label} · ${focused[l.track].length}`}</span>
                        <span className="block font-mono text-sm font-bold text-white">{money(focused[l.track].reduce((sum, x) => sum + x.amount, 0))}</span>
                      </span>
                      {urgent && <span className="rounded-full px-1.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: `${urgent.color}30`, color: urgent.color }}>{urgent.state}</span>}
                      <Maximize2 size={12} className="text-slate-500" aria-hidden="true" />
                    </button>
                  </li>
                  )
                })}
              </ul>
            </div>
          )}
          <div className="flex">
            {/* the Y axis: what each row of circles is */}
            <div className="relative flex-shrink-0" style={{ width: LABEL_W, height: chartH }} role="group" aria-label="Resaltar un tipo">
              {lanes.map((l, i) => (
                <button
                  type="button"
                  key={l.track}
                  onClick={() => setOnly((o) => (o === l.track ? null : l.track))}
                  aria-pressed={only === l.track}
                  title={only === l.track ? 'Ver todos' : `Resaltar ${l.label.toLowerCase()}`}
                  className={clsx('absolute left-0 flex items-center gap-1.5 rounded-lg px-1.5 text-left text-[10px] font-semibold leading-none transition', only === l.track ? 'bg-white/10 text-white' : 'text-t3 hover:bg-white/5', only && only !== l.track && 'opacity-40')}
                  style={{ top: LANES_TOP + i * LANE_H, height: LANE_H - 4, width: LABEL_W - 4 }}
                >
                  <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: l.color }} />
                  <span className="truncate">{l.label}</span>
                </button>
              ))}
            </div>
            <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto scrollbar-none pb-1">
              <div className="relative" style={{ width: axisW, height: chartH }}>
                {/* today's line goes first so it sits under the period ranges and the circles */}
                {todayX >= 0 && (
                  <>
                    <span className="sched-pulse absolute w-0.5 -translate-x-1/2 rounded-full bg-gradient-to-b from-sky-300 to-violet-400 pointer-events-none" style={{ left: todayX, top: 44, bottom: 0, boxShadow: '0 0 12px 2px rgba(56,189,248,0.7)' }} aria-hidden="true" />
                    <span className="absolute bottom-0 -translate-x-1/2 rounded bg-white/90 px-1 text-[11px] font-bold text-ink pointer-events-none" style={{ left: todayX }}>Hoy</span>
                  </>
                )}

                {/* month axis: only the months that have something (the others were squeezed away) */}
                {months.filter((m) => axis.cells.some((c) => c >= m.getTime() && c < addMonths(m, 1).getTime())).map((m, i) => (
                  <span key={m.getTime()} className="absolute top-0 text-[10px] font-semibold capitalize text-t2 border-l border-white/15 pl-1.5 h-4" style={{ left: x(m) }}>
                    {format(m, i === 0 || m.getMonth() === 0 ? 'MMMM yyyy' : 'MMMM', { locale: es })}
                  </span>
                ))}

                {/* the salary periods, as context for the dates */}
                {periods.map((p) => {
                  const left = Math.max(0, x(p.start))
                  const right = Math.min(axisW, x(p.end))
                  if (right <= left) return null
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => step(days.find((d) => d.day >= startOfDay(p.start).getTime()))}
                      className={clsx('absolute top-5 h-5 truncate rounded-full border px-2 text-left font-mono text-[9px] leading-[18px] transition hover:brightness-125', period?.id === p.id ? 'border-sky-400/60 bg-sky-500/20 text-white' : 'border-white/10 bg-white/[0.05] text-t2')}
                      style={{ left, width: right - left - 2 }}
                    >
                      {format(p.start, 'd MMM', { locale: es })} – {format(new Date(p.end.getTime() - DAY_MS), 'd MMM', { locale: es })}
                    </button>
                  )
                })}

                {/* one band per row, so each circle can be read against the label at the left */}
                {lanes.map((l, i) => (
                  <span key={l.track} className="absolute left-0 right-0 rounded-full pointer-events-none transition-opacity duration-300" style={{ top: LANES_TOP + i * LANE_H, height: LANE_H - 4, background: `linear-gradient(90deg, ${l.color}14, ${l.color}08)`, opacity: only && only !== l.track ? 0.25 : 1 }} aria-hidden="true" />
                ))}

                {walking && axis.left.has(focusKey) && (
                  <span
                    className="pointer-events-none absolute rounded-xl border-2 border-sky-300 transition-all duration-500 ease-out"
                    style={{ left: x(focused.date) + 1, width: DAY_W - 2, top: LANES_TOP - 5, height: axisY - LANES_TOP + 26 }}
                    aria-hidden="true"
                  />
                )}

                {/* the line of days, with the day number under every day that has something */}
                <span className="absolute left-0 right-0 h-px bg-white/15" style={{ top: axisY }} aria-hidden="true" />
                {/* a stretch of days with nothing in it, squeezed: a small break in the line says how long it was */}
                {axis.breaks.map((b) => (
                  <span
                    key={b.at}
                    title={`${b.days} ${b.days === 1 ? 'día' : 'días'} sin movimientos`}
                    aria-label={`${b.days} ${b.days === 1 ? 'día' : 'días'} sin movimientos`}
                    className="absolute h-[18px] -translate-x-1/2 cursor-default bg-s1 px-0.5 text-[12px] font-bold leading-[18px] tracking-[-0.08em] text-t3"
                    style={{ left: b.at, top: axisY - 9 }}
                  >
                    ···
                  </span>
                ))}
                {days.map((d, col) => (
                  <div key={d.day}>
                    {lanes.map((l, i) => d[l.track].length > 0 && (
                      <div key={l.track} className="absolute transition-opacity duration-300" style={{ left: x(d.date), width: DAY_W, top: LANES_TOP + i * LANE_H, height: LANE_H - 4, opacity: only && only !== l.track ? 0.18 : 1 }}>
                        {/* arrives after its neighbours; the delay stops growing so a long line doesn't take forever */}
                        <div className="sched-pop flex h-full items-center justify-center" style={{ animationDelay: `${Math.min(900, Math.abs(col - Math.max(0, todayCol)) * 40 + i * 30)}ms` }}>
                          {circle(l.track, d, d[l.track])}
                        </div>
                      </div>
                    ))}
                    <button type="button" onClick={() => step(d)} className={clsx('absolute text-center text-[10px] font-mono transition hover:text-white', d.day === focusKey ? 'font-bold text-white' : 'text-t2')} style={{ left: x(d.date), width: DAY_W, top: axisY + 5 }}>{d.date.getDate()}</button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 text-[10px] text-t2">
            {(['paid', 'auto', 'crossed', 'overdue', 'due-soon', 'pending', 'upcoming'] as StatusKey[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_META[k].dot }} aria-hidden="true" />
                {STATUS_META[k].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: SERIES.additional }} aria-hidden="true" /> Gasto adicional
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: HOUSEHOLD }} aria-hidden="true" /> Pagado en grupos
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: SERIES.occasional }} aria-hidden="true" /> Gasto ocasional
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: INCOME }} aria-hidden="true" /> Ingreso
            </span>
          </div>
        </div>
      )}

      <DetailModal detail={detailOf()} onClose={() => setSelected(null)} />
    </DashCard>
  )
}
