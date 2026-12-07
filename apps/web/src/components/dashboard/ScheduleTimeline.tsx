import { useMemo, useState } from 'react'
import { addDays, addMonths, differenceInCalendarDays, format, startOfDay, startOfMonth } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarRange, ChevronRight, Download, FileText } from 'lucide-react'
import type { SalaryState } from '@/hooks/useSalary'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { Modal } from '@/components/ui/Modal'
import { entryDisplayDate, STATUS_META } from '@/components/fixed/status'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { useDisplayName } from '@/hooks/useDisplayName'
import { downloadPeriodReport } from '@/lib/periodReport'
import {
  entryKey, formatCOP, topAccounts, monthEntries, monthKey, monthRange, payDatesBetween, salaryLedgers, PERSONAL_CATEGORIES, FIXED_EXPENSE_CATEGORIES,
  type PeriodLedger, type SalaryPeriod,
} from '@/shared'
import { DashCard, EmptyNote, SERIES } from './shared'
import { CARD_GRID, DrillCard, type CardPart } from './DrillCard'
import { RankBars, type RankItem } from './RankBars'
import { DetailModal, type Detail } from './DetailModal'

/** Months drawn, counted from the one the first confirmed salary falls in. */
const MONTHS_SHOWN = 6
const DAY_MS = 86_400_000

interface Part {
  key: string
  label: string
  value: number
  color: string
}

interface Block {
  id: string
  start: Date
  end: Date
  amount: number
  /** Not paid yet: only its dates and expected salary are known, so no breakdown is drawn. */
  upcoming: boolean
  current: boolean
  parts: Part[]
  whole: number
  overrun: number
  period: SalaryPeriod
  ledger: PeriodLedger | null
}

interface Props {
  salary: SalaryState
  expenses: any[]
  paymentIndex: Map<string, { paidAmount: number; paymentDate?: Date | string }>
}

const shortDate = (d: Date) => format(d, 'd MMM', { locale: es })
const lastDay = (d: Date) => new Date(d.getTime() - DAY_MS)

type MovementType = 'fixed' | 'additional' | 'occasional' | 'income'
type MovementState = 'paid' | 'pending' | 'overdue'

interface Movement {
  id: string
  type: MovementType
  date: Date
  label: string
  sub: string
  amount: number
  state: MovementState
  icon: string
  category: { label: string; icon: string; color: string }
}

interface Week { n: number; start: Date; end: Date; items: Movement[] }

const TYPES = [
  { key: 'fixed', label: 'Gastos fijos', color: SERIES.fixed },
  { key: 'additional', label: 'Adicionales', color: SERIES.additional },
  { key: 'occasional', label: 'Ocasionales', color: SERIES.occasional },
] as const

const STATE_LABEL: Record<MovementState, string> = { paid: 'Pagado', pending: 'Pendiente', overdue: 'Vencido' }

/** Every dated thing the period's figures are made of (what is reserved has no date). */
function movementsOf(block: Block, salary: SalaryState, expenses: any[], paymentIndex: Props['paymentIndex']): Movement[] {
  const { period: p, ledger } = block
  if (!ledger) return []
  const today = new Date()
  const within = (d: Date) => d.getTime() >= p.start.getTime() && d.getTime() < p.end.getTime()
  const fixedCat = (id: unknown) => FIXED_EXPENSE_CATEGORIES.find((c) => c.id === id) ?? FIXED_EXPENSE_CATEGORIES[FIXED_EXPENSE_CATEGORIES.length - 1]
  const personalCat = (id: unknown) => PERSONAL_CATEGORIES.find((c) => c.id === id) ?? PERSONAL_CATEGORIES[PERSONAL_CATEGORIES.length - 1]
  const out: Movement[] = []

  for (const e of monthRange(monthKey(p.start), monthKey(lastDay(p.end))).flatMap((m) => monthEntries(expenses, m, paymentIndex, today))) {
    if (!e.due || !within(e.due)) continue
    const amount = ledger.rows.get(entryKey(e))?.amount ?? 0
    if (amount <= 0) continue
    const cat = fixedCat((e.fe as any).category)
    const state: MovementState = e.owed.length === 0 ? 'paid' : e.arrears.length > 0 || e.status === 'overdue' ? 'overdue' : 'pending'
    out.push({ id: `fx|${entryKey(e)}`, type: 'fixed', date: startOfDay(entryDisplayDate(e) && within(entryDisplayDate(e)!) ? entryDisplayDate(e)! : e.due), label: (e.fe as any).concept as string, sub: cat.label, amount, state, icon: cat.icon, category: cat })
  }

  const personal = new Map(salary.personal.map((x) => [x.id as string, x]))
  for (const x of salary.spends) {
    if (!within(startOfDay(x.date))) continue
    const budget = x.budgetId ? salary.budgets.find((b) => b.id === x.budgetId) : undefined
    const cat = personalCat((personal.get(x.id)?.category as string | undefined) ?? budget?.category)
    out.push({ id: x.id, type: x.budgetId ? 'occasional' : 'additional', date: startOfDay(x.date), label: x.concept || budget?.concept || 'Gasto', sub: cat.label, amount: x.amount, state: 'paid', icon: cat.icon, category: cat })
  }

  const money = { label: 'Ingresos', icon: 'money', color: SERIES.left }
  out.push({ id: `sal|${p.id}`, type: 'income', date: startOfDay(p.start), label: 'Sueldo', sub: 'Sueldo', amount: p.amount, state: 'paid', icon: 'money', category: money })
  for (const x of salary.extras) {
    if (within(startOfDay(x.date))) out.push({ id: `ext|${x.id}`, type: 'income', date: startOfDay(x.date), label: x.concept, sub: 'Ingreso adicional', amount: x.amount, state: 'paid', icon: 'money', category: money })
  }
  return out
}

/** Whole weeks from the first day of the period; the days left over join the last one. */
function weeksOf(p: SalaryPeriod, movements: Movement[]): Week[] {
  const count = Math.max(1, Math.round(differenceInCalendarDays(p.end, p.start) / 7))
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(startOfDay(p.start), i * 7)
    const end = i === count - 1 ? p.end : addDays(start, 7)
    // a payment made outside the period's days still belongs to it: it goes in the first or the last week
    const items = movements.filter((x) => (i === 0 || x.date >= start) && (i === count - 1 || x.date < end))
    return { n: i + 1, start, end, items }
  })
}

/**
 * The periods from the general to the particular: every period as a card, then its weeks and categories, then the
 * days of a week, then each movement. Periods still to come show only their dates and expected salary.
 */
export function ScheduleTimeline({ salary, expenses, paymentIndex }: Props) {
  const today = new Date()
  const money = useMoneyMask()
  // where the user is in the breakdown: all periods → one period (its weeks) → one week (its days)
  const [periodId, setPeriodId] = useState<string | null>(null)
  const [weekN, setWeekN] = useState<number | null>(null)
  const [summaryId, setSummaryId] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)

  const earliest = [...salary.periods].sort((a, b) => a.start.getTime() - b.start.getTime())[0]?.start
  const from = startOfMonth(earliest && earliest.getTime() < today.getTime() ? earliest : today)
  const to = startOfMonth(addMonths(from, MONTHS_SHOWN))

  const blocks = useMemo<Block[]>(() => {
    const confirmed = salary.periods
    // chained, so every period starts with what the previous one left over
    const ledgers = salaryLedgers(confirmed, expenses, paymentIndex, today, salary.extras, salary.variable)

    const done = confirmed.flatMap((p): Block[] => {
      const l = ledgers.get(p.id)
      if (!l || p.end.getTime() <= from.getTime() || p.start.getTime() >= to.getTime()) return []
      const parts: Part[] = [
        { key: 'fixed', label: 'Gastos fijos', value: l.committed, color: SERIES.fixed },
        { key: 'additional', label: 'Adicionales', value: l.additionalSpent, color: SERIES.additional },
        { key: 'occasional', label: 'Ocasionales', value: l.variableSpent, color: SERIES.occasional },
        { key: 'reserved', label: 'Reservado', value: l.variableReserved, color: SERIES.reserved },
        { key: 'left', label: 'Te queda', value: Math.max(0, l.remaining), color: SERIES.left },
      ].filter((x) => x.value > 0)
      const used = parts.reduce((s, x) => s + x.value, 0)
      return [{
        id: p.id, start: p.start, end: p.end, amount: p.amount, upcoming: false,
        current: today.getTime() >= p.start.getTime() && today.getTime() < p.end.getTime(),
        parts, whole: Math.max(used, p.amount + l.extraTotal + l.carryIn),
        overrun: l.remaining < 0 ? -l.remaining : 0, period: p, ledger: l,
      }]
    })

    // the pay schedule says when the next ones fall; they get no breakdown until the salary is paid
    const lastEnd = [...confirmed].sort((a, b) => b.end.getTime() - a.end.getTime())[0]?.end
    // by calendar month the next periods are the coming months, with the salary the schedule expects in each
    const calendarNext: { date: Date; amount: number; end: Date }[] = []
    if (salary.periodMode === 'calendar' && salary.schedule && lastEnd) {
      for (let s = new Date(lastEnd.getFullYear(), lastEnd.getMonth(), 1); s.getTime() < to.getTime(); s = new Date(s.getFullYear(), s.getMonth() + 1, 1)) {
        const e = new Date(s.getFullYear(), s.getMonth() + 1, 1)
        const amount = payDatesBetween(salary.schedule, s, lastDay(e)).reduce((sum, x) => sum + x.amount, 0)
        if (amount > 0) calendarNext.push({ date: s, amount, end: e })
      }
    }
    const pays = salary.periodMode === 'calendar' ? [] : salary.schedule && lastEnd ? payDatesBetween(salary.schedule, lastEnd, to) : []
    const upcoming = [...calendarNext.map((c): Block => ({
      id: `next|${c.date.getTime()}`, start: c.date, end: c.end, amount: c.amount, upcoming: true, current: false,
      parts: [], whole: 0, overrun: 0, period: { id: `next|${c.date.getTime()}`, start: c.date, end: c.end, amount: c.amount }, ledger: null,
    })), ...pays.map((p, i): Block => {
      const end = pays[i + 1]?.date ?? new Date(p.date.getTime() + 30 * DAY_MS)
      return {
        id: `next|${p.date.getTime()}`, start: p.date, end, amount: p.amount, upcoming: true, current: false,
        parts: [], whole: 0, overrun: 0, period: { id: `next|${p.date.getTime()}`, start: p.date, end, amount: p.amount }, ledger: null,
      }
    })]
    return [...done, ...upcoming]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salary.periods, salary.schedule, salary.periodMode, salary.extras, salary.variable, expenses, paymentIndex, from.getTime()])

  const hasDone = blocks.some((b) => !b.upcoming)
  const block = blocks.find((b) => b.id === periodId && !b.upcoming) ?? null
  const movements = useMemo(
    () => (block ? movementsOf(block, salary, expenses, paymentIndex) : []),
    [block, salary, expenses, paymentIndex],
  )
  const weeks = block ? weeksOf(block.period, movements) : []
  const week = weeks.find((w) => w.n === weekN) ?? null

  const range = (a: Date, b: Date) => `${shortDate(a)} – ${shortDate(lastDay(b))}`
  const spend = (list: Movement[]) => list.filter((x) => x.type !== 'income')
  const total = (list: Movement[]) => list.reduce((s, x) => s + x.amount, 0)
  const partsOf = (list: Movement[]): CardPart[] => TYPES
    .map((t) => {
      const own = list.filter((x) => x.type === t.key)
      return { key: t.key, label: t.label, color: t.color, paid: total(own.filter((x) => x.state === 'paid')), pending: total(own.filter((x) => x.state !== 'paid')) }
    })
    .filter((p) => p.paid + p.pending > 0)

  /** Footer of the week and day cards: money that came in and late payments. */
  const notes = (list: Movement[]) => {
    const income = total(list.filter((x) => x.type === 'income'))
    const late = list.filter((x) => x.state === 'overdue').length
    if (!income && !late) return undefined
    return (
      <>
        {income > 0 && <span className="block text-emerald-300">Entró <b className="font-mono">+{money(income)}</b></span>}
        {late > 0 && <span className="sched-alert block rounded-lg bg-rose-500/15 px-2 py-1 font-semibold text-rose-300" style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>{late} {late === 1 ? 'pago vencido' : 'pagos vencidos'}</span>}
      </>
    )
  }

  function openList(title: string, list: Movement[], caption: string) {
    const spending = spend(list)
    const income = list.filter((x) => x.type === 'income')
    const only = spending.length === 0
    setDetail({
      title,
      caption: only ? 'Entró' : caption,
      total: total(only ? income : spending),
      tone: only ? SERIES.left : SERIES.fixed,
      icon: CalendarRange,
      summary: !only && income.length > 0 ? [{ label: 'Entró', value: total(income), color: SERIES.left }] : undefined,
      rows: [...list].sort((x, y) => x.date.getTime() - y.date.getTime()).map((x) => ({
        key: x.id, label: x.label, amount: x.amount, icon: x.icon,
        color: x.state === 'overdue' ? '#f43f5e' : x.type === 'income' ? SERIES.left : TYPES.find((t) => t.key === x.type)!.color,
        badge: x.type === 'income' ? undefined : { label: STATE_LABEL[x.state], className: STATUS_META[x.state].chip },
        sub: [format(x.date, "EEE d 'de' MMM", { locale: es }), x.sub].filter(Boolean).join(' · '),
      })),
    })
  }

  // ── level 1: the periods ──
  const heaviestPeriod = Math.max(...blocks.map((b) => (b.ledger ? b.ledger.committed + b.ledger.additionalSpent + b.ledger.variableSpent + b.ledger.variableReserved : 0)), 1)
  const periodCards = blocks.map((b) => {
    const title = range(b.start, b.end)
    if (b.upcoming || !b.ledger) {
      return <li key={b.id}><DrillCard eyebrow="Próximo" title={title} dashed mainLabel="Sueldo esperado" mainValue={b.amount} mainTone="text-slate-300" /></li>
    }
    const l = b.ledger
    const short = l.remaining < 0
    return (
      <li key={b.id}>
        <DrillCard
          eyebrow={b.current ? 'Período actual' : 'Período'}
          title={title}
          current={b.current}
          mainLabel={short ? 'Te faltó' : b.current ? 'Te queda' : 'Te sobró'}
          mainValue={Math.abs(l.remaining)}
          mainTone={short ? 'text-rose-300' : 'text-emerald-300'}
          scale={heaviestPeriod}
          parts={b.parts.filter((p) => p.key !== 'left').map((p) => ({ key: p.key, label: p.label, color: p.color, paid: p.value }))}
          footer={<span className="block text-slate-400">Disponible <b className="font-mono text-slate-200">{money(b.amount + l.extraTotal + l.carryIn)}</b></span>}
          onClick={() => { setPeriodId(b.id); setWeekN(null) }}
          label={`Ver las semanas del período ${title}`}
        />
      </li>
    )
  })

  // ── level 2: the weeks of a period, and its categories ──
  const heaviestWeek = Math.max(...weeks.map((w) => total(spend(w.items))), 1)
  const categories: RankItem[] = [...spend(movements).reduce((map, x) => map.set(x.category.label, { ...x.category, value: (map.get(x.category.label)?.value ?? 0) + x.amount }), new Map<string, { label: string; icon: string; color: string; value: number }>()).values()]
    .sort((a, b) => b.value - a.value)
    .map((c) => ({ key: c.label, ...c }))

  // ── level 3: the days of a week that have something ──
  const days = week
    ? [...week.items.reduce((map, x) => map.set(startOfDay(x.date).getTime(), [...(map.get(startOfDay(x.date).getTime()) ?? []), x]), new Map<number, Movement[]>())].sort((a, b) => a[0] - b[0])
    : []
  const heaviestDay = Math.max(...days.map(([, list]) => total(spend(list))), 1)

  const crumb = 'rounded-md px-1.5 py-0.5 font-semibold text-sky-400 hover:bg-white/5 hover:text-sky-300'
  const today0 = startOfDay(today)

  return (
    <DashCard
      title={salary.periodMode === 'calendar' ? 'Cronograma por mes' : 'Cronograma por período'}
      eyebrow="De lo general a lo particular"
      icon={CalendarRange}
      tone={SERIES.fixed}
      info="Empieza por los períodos. Haz clic en uno para ver sus semanas y categorías, en una semana para ver sus días y en un día para ver cada movimiento. La barra compara las tarjetas entre sí; la parte tenue está pendiente."
    >
      {!hasDone ? (
        <EmptyNote icon={CalendarRange}>Confirma tu sueldo para ver el cronograma de tus períodos.</EmptyNote>
      ) : (
        <>
          <nav aria-label="Nivel del cronograma" className="flex flex-wrap items-center gap-1 text-xs">
            {block ? <button type="button" onClick={() => { setPeriodId(null); setWeekN(null) }} className={crumb}>Períodos</button> : <span className="px-1.5 font-semibold text-white">Períodos</span>}
            {block && (
              <>
                <ChevronRight size={13} className="text-slate-500" aria-hidden="true" />
                {week ? <button type="button" onClick={() => setWeekN(null)} className={crumb}>{range(block.start, block.end)}</button> : <span className="px-1.5 font-semibold text-white">{range(block.start, block.end)}</span>}
              </>
            )}
            {week && (
              <>
                <ChevronRight size={13} className="text-slate-500" aria-hidden="true" />
                <span className="px-1.5 font-semibold text-white">Semana {week.n}</span>
              </>
            )}
            {block && !week && (
              <button type="button" onClick={() => setSummaryId(block.id)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-semibold text-slate-200 hover:bg-white/10">
                <FileText size={13} aria-hidden="true" /> Resumen y PDF
              </button>
            )}
          </nav>

          {!block && (
            <ul
              className="stagger card-rail grid gap-3"
              style={CARD_GRID}
              ref={(el) => {
                // on phones: opens centred on the current period (only once, so swiping is never undone)
                if (!el || el.dataset.centred || el.scrollWidth <= el.clientWidth) return
                const now = el.querySelector('[data-current]')?.closest('li') ?? el.querySelector('[data-current]')
                if (!now) return
                el.dataset.centred = '1'
                const a = now.getBoundingClientRect(), b = el.getBoundingClientRect()
                el.scrollLeft += a.left - b.left - (b.width - a.width) / 2
              }}
            >
              {periodCards}
            </ul>
          )}

          {block && !week && (
            <>
              <ul className="stagger grid gap-3" style={CARD_GRID}>
                {weeks.map((w) => (
                  <li key={w.n}>
                    <DrillCard
                      eyebrow={`Semana ${w.n}`}
                      title={range(w.start, w.end)}
                      current={today0 >= w.start && today0 < w.end}
                      mainLabel={spend(w.items).length ? 'Gastos' : 'Sin gastos'}
                      mainValue={spend(w.items).length ? total(spend(w.items)) : null}
                      scale={heaviestWeek}
                      parts={partsOf(w.items)}
                      footer={notes(w.items)}
                      onClick={w.items.length ? () => setWeekN(w.n) : undefined}
                      label={`Ver los días de la semana ${w.n}`}
                    />
                  </li>
                ))}
              </ul>
              {categories.length > 0 && (
                <div className="border-t border-white/[0.06] pt-3">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">En qué se fue este período</p>
                  <RankBars items={categories.slice(0, 6)} label="Gastos del período por categoría" onSelect={(c) => openList(c.label, spend(movements).filter((x) => x.category.label === c.key), 'Gastado en la categoría')} />
                </div>
              )}
              {block.ledger!.variableReserved > 0 && (
                <p className="text-[11px] text-slate-400">Además hay {money(block.ledger!.variableReserved)} reservados para ocasionales, que no tienen fecha y por eso no salen en las semanas.</p>
              )}
            </>
          )}

          {week && (
            <ul className="stagger grid gap-3" style={CARD_GRID}>
              {days.map(([time, list]) => {
                const date = new Date(time)
                const title = format(date, "EEEE d 'de' MMM", { locale: es })
                const heading = title.charAt(0).toUpperCase() + title.slice(1)
                const spending = spend(list)
                const ago = differenceInCalendarDays(date, today0)
                return (
                  <li key={time}>
                    <DrillCard
                      eyebrow={ago === 1 ? 'Mañana' : ago === -1 ? 'Ayer' : `${list.length} ${list.length === 1 ? 'movimiento' : 'movimientos'}`}
                      title={heading}
                      current={ago === 0}
                      mainLabel={spending.length ? 'Gastos' : 'Sin gastos'}
                      mainValue={spending.length ? total(spending) : null}
                      scale={heaviestDay}
                      parts={partsOf(list)}
                      footer={notes(list)}
                      onClick={() => openList(heading, list, 'Gastos del día')}
                      label={`Ver los movimientos del ${title}`}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      <PeriodDetail
        block={blocks.find((b) => b.id === summaryId && !b.upcoming) ?? null}
        salary={salary}
        expenses={expenses}
        paymentIndex={paymentIndex}
        onClose={() => setSummaryId(null)}
      />
      <DetailModal detail={detail} onClose={() => setDetail(null)} />
    </DashCard>
  )
}

const inPeriod = (d: Date, p: SalaryPeriod) => d.getTime() >= p.start.getTime() && d.getTime() < p.end.getTime()

/** What one period holds: where the money comes from and goes, with every item behind each colour. */
function PeriodDetail({ block, salary, expenses, paymentIndex, onClose }: {
  block: Block | null
  salary: SalaryState
  expenses: any[]
  paymentIndex: Props['paymentIndex']
  onClose: () => void
}) {
  const detail = useMemo(() => {
    if (!block?.ledger) return null
    const { period: p, ledger } = block
    const today = new Date()
    // fixed expenses charged to this period, in date order, with what each took out of the salary
    const fixed = monthRange(monthKey(p.start), monthKey(lastDay(p.end)))
      .flatMap((m) => monthEntries(expenses, m, paymentIndex, today))
      .filter((e) => e.due && inPeriod(e.due, p))
      .map((e) => ({ e, amount: ledger.rows.get(entryKey(e))?.amount ?? 0 }))
      .filter((x) => x.amount > 0)
      .sort((a, b) => a.e.due!.getTime() - b.e.due!.getTime())
    const additional = salary.personal
      .filter((x) => x.tracked && !x.variableBudgetId)
      .map((x) => ({ id: x.id as string, concept: x.description as string, category: x.category as string, amount: x.amount as number, accountId: x.accountId as string | undefined, date: (x.date instanceof Date ? x.date : new Date(x.date)) as Date }))
      .filter((x) => inPeriod(x.date, p))
      .sort((a, b) => a.date.getTime() - b.date.getTime())
    const occasional = salary.spends
      .filter((x) => x.budgetId && inPeriod(x.date, p))
      .sort((a, b) => a.date.getTime() - b.date.getTime())
    const extras = salary.extras.filter((x) => inPeriod(x.date, p)).sort((a, b) => a.date.getTime() - b.date.getTime())
    return { fixed, additional, occasional, extras }
  }, [block, salary.personal, salary.spends, salary.extras, expenses, paymentIndex])

  const userName = useDisplayName()
  const { showToast } = useToast()
  const [downloading, setDownloading] = useState(false)

  if (!block || !block.ledger || !detail) return null
  const { period: p, ledger: l } = block
  const day = (d: Date) => format(d, "d 'de' MMM", { locale: es })
  const available = p.amount + l.extraTotal + l.carryIn
  const used = l.committed + l.additionalSpent + l.variableSpent + l.variableReserved
  const pctUsed = available > 0 ? Math.round((used / available) * 100) : 0

  async function download() {
    if (!block || !block.ledger || !detail) return
    setDownloading(true)
    try {
      const accountName = (id?: string) => (id ? (salary.accounts.find((a: any) => a.id === id)?.name as string | undefined) : undefined) ?? ''
      await downloadPeriodReport({
        userName,
        generatedAt: new Date(),
        start: p.start,
        end: lastDay(p.end),
        salary: p.amount,
        extras: detail.extras.map((x) => ({ concept: x.concept, date: x.date, amount: x.amount })),
        extraTotal: l.extraTotal,
        carryIn: l.carryIn,
        available,
        totals: { fixed: l.committed, additional: l.additionalSpent, occasional: l.variableSpent, reserved: l.variableReserved },
        remaining: l.remaining,
        fixed: detail.fixed.map(({ e, amount }) => ({
          concept: e.fe.concept as string,
          category: FIXED_EXPENSE_CATEGORIES.find((c) => c.id === e.fe.category)?.label ?? (e.fe.category as string),
          // a paid payment goes on the day it was paid
          due: entryDisplayDate(e),
          amount,
          state: e.owed.length === 0 ? 'Pagado' : e.arrears.length > 0 || e.status === 'overdue' ? 'Vencido' : 'Por pagar',
          paidOn: e.owed.length === 0 && e.payment?.paymentDate ? (e.payment.paymentDate instanceof Date ? e.payment.paymentDate : new Date(e.payment.paymentDate)) : null,
        })),
        additional: detail.additional.map((x) => ({
          concept: x.concept,
          category: PERSONAL_CATEGORIES.find((c) => c.id === x.category)?.label ?? x.category,
          date: x.date,
          amount: x.amount,
          account: accountName(x.accountId),
        })),
        occasional: detail.occasional.map((x) => ({ concept: x.concept, date: x.date, amount: x.amount })),
        accounts: topAccounts(salary.accounts as any[]).map((a: any) => ({ name: a.name as string, balance: a.balance as number })),
      })
    } catch {
      showToast('No se pudo generar el reporte', 'error')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Período ${day(p.start)} – ${day(lastDay(p.end))}`}>
      <div className="space-y-4">
        <p className="text-sm text-[#c7ccd1] leading-relaxed">
          {l.remaining < 0
            ? <>Los gastos de este período superan lo disponible por <span className="font-mono font-semibold text-red-300">{formatCOP(-l.remaining)}</span>.</>
            : <>De <span className="font-mono font-semibold text-[#f0fae8]">{formatCOP(available)}</span> disponibles ya hay comprometido el <span className="font-semibold text-[#f0fae8]">{pctUsed}%</span>. Te quedan <span className="font-mono font-semibold text-brand-300">{formatCOP(l.remaining)}</span>.</>}
        </p>

        <div className="flex h-3 gap-px" aria-hidden="true">
          {block.parts.map((x) => <div key={x.key} className="h-full rounded-[2px]" style={{ width: `${(x.value / block.whole) * 100}%`, backgroundColor: x.color }} />)}
        </div>

        <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
          {block.parts.filter((x) => x.value > 0).map((x) => (
            <li key={x.key} className="flex items-center gap-2 min-w-0 text-xs">
              <span className="w-2.5 h-2.5 rounded-[3px] flex-shrink-0" style={{ backgroundColor: x.color }} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[#d3dde3] truncate">{x.label}</span>
                <span className="block font-mono font-semibold text-[#f0fae8]">{formatCOP(x.value)}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="rounded-xl border border-white/10 bg-[#1f2445] p-3 space-y-2">
          <p className="text-xs text-[#d3dde3] leading-relaxed">
            El reporte en PDF explica el período paso a paso: de dónde vino el dinero, a dónde se fue y el detalle de cada gasto fijo, adicional y ocasional.
          </p>
          <Button type="button" className="w-full" notched onClick={download} disabled={downloading}>
            <Download size={15} aria-hidden="true" /> {downloading ? 'Generando reporte…' : 'Descargar reporte (PDF)'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
