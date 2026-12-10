/**
 * The data behind the reports (Reportes and Mi dinero's period report): every spend and income of a pay period, worked
 * out from the same records Mi dinero lists, and the helpers that group them from the most general level (kind of
 * expense) down to each movement.
 */
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import {
  FIXED_EXPENSE_CATEGORIES, PERSONAL_CATEGORIES, amountFor, isPaused, monthBounds, monthKey, ownPaidAmount, periodEntries, shiftMonth,
  type MonthEntry,
} from '@/shared'
import type { SalaryState } from '@/hooks/useSalary'
import type { HouseholdAbono } from '@/hooks/useHouseholdOwed'

export type SpendKind = 'fixed' | 'additional' | 'household' | 'occasional'

export interface Spend {
  id: string
  kind: SpendKind
  concept: string
  amount: number
  date: Date
  category: string
  tagIds: string[]
  /** Account the money left from (none for cash registered without an account). */
  accountId?: string
  /** Group the abono went to (only for `household`). */
  householdId?: string
}

/** Something still to pay in the period (it does not weigh in what was spent): an unpaid fixed bill, or what is left of an occasional estimate. */
export interface PendingSpend { kind: SpendKind; concept: string; amount: number; category: string; tagIds: string[]; estimate: boolean }

export interface Inflow { id: string; concept: string; amount: number; date: Date; kind: 'salary' | 'extra'; accountId?: string }

const asDate = (d: unknown) => (d instanceof Date ? d : new Date(d as any))

export const categoryLabel = (id: string) =>
  PERSONAL_CATEGORIES.find((c) => c.id === id)?.label ?? FIXED_EXPENSE_CATEGORIES.find((c) => c.id === id)?.label ?? (id === 'hogar' ? 'Grupo' : 'Otro')

/**
 * Everything the user spent in a pay period: the money that really left their accounts (cash registered without an
 * account is not counted, as everywhere else; a fixed bill a group member paid is not the user's money either).
 */
export function spendsOf(salary: SalaryState, expenses: any[], paymentIndex: Map<string, any>, abonos: HouseholdAbono[], month: string, bounds: { start: Date; end: Date }) {
  const inside = (d: Date) => d.getTime() >= bounds.start.getTime() && d.getTime() < bounds.end.getTime()
  const out: Spend[] = []
  const entries = periodEntries(expenses, month, bounds, paymentIndex, new Date())
  for (const e of entries as MonthEntry<any>[]) {
    if (e.owed.length > 0 || !e.payment || !ownPaidAmount(e.payment)) continue
    out.push({
      id: `fx|${e.fe.id}|${e.hostMonth}`, kind: 'fixed', concept: e.fe.concept, amount: e.payment.paidAmount, date: asDate(e.payment.paymentDate),
      category: e.fe.category ?? 'otro', tagIds: e.fe.tagIds ?? [], accountId: (e.payment as any).accountId ?? e.fe.accountId,
    })
  }
  for (const x of salary.personal) {
    const date = asDate(x.date)
    if (!inside(date) || !salary.movesMoney(date, x.accountId)) continue
    if (x.variableBudgetId) out.push({ id: `sp|${x.id}`, kind: 'occasional', concept: x.description ?? 'Gasto ocasional', amount: x.amount, date, category: x.category ?? 'otro', tagIds: salary.budgets.find((b) => b.id === x.variableBudgetId)?.tagIds ?? [], accountId: x.accountId })
    else if (x.tracked) out.push({ id: `sp|${x.id}`, kind: 'additional', concept: x.description ?? 'Gasto', amount: x.amount, date, category: x.category ?? 'otro', tagIds: x.tagIds ?? [], accountId: x.accountId })
  }
  for (const a of abonos) {
    if (!inside(a.date) || !salary.movesMoney(a.date, a.accountId)) continue
    out.push({ id: `hh|${a.id}`, kind: 'household', concept: 'Abono en el grupo', amount: a.amount, date: a.date, category: 'hogar', tagIds: [], accountId: a.accountId, householdId: a.householdId })
  }
  const owed = entries.reduce((s, e) => s + (e.owed.length > 0 ? e.total : 0), 0)
  // still to pay in the period: unpaid fixed bills, and what is left of each occasional estimate (only while it is open)
  const pending: PendingSpend[] = []
  for (const e of entries as MonthEntry<any>[]) {
    if (e.owed.length > 0) pending.push({ kind: 'fixed', concept: e.fe.concept, amount: e.total, category: e.fe.category ?? 'otro', tagIds: e.fe.tagIds ?? [], estimate: false })
  }
  const open = new Date() >= bounds.start && new Date() < bounds.end
  if (open) {
    for (const b of salary.budgets) {
      if (!b.active || b.source === 'household-debt' || isPaused(b, month) || !(b.amount > 0)) continue
      const spent = out.filter((x) => x.kind === 'occasional' && salary.personal.some((p) => `sp|${p.id}` === x.id && p.variableBudgetId === b.id)).reduce((t, x) => t + x.amount, 0)
      if (b.amount - spent > 0) pending.push({ kind: 'occasional', concept: b.concept, amount: b.amount - spent, category: b.category, tagIds: b.tagIds ?? [], estimate: true })
    }
  }
  const inflows: Inflow[] = [...salary.salaries.map((i) => ({ ...i, kind: 'salary' as const })), ...salary.extras.map((i) => ({ ...i, kind: 'extra' as const }))]
    .filter((i) => inside(asDate(i.date)))
    .map((i: any) => ({ id: i.id, concept: i.concept ?? (i.kind === 'salary' ? 'Sueldo' : 'Ingreso'), amount: i.amount, date: asDate(i.date), kind: i.kind, accountId: i.accountId }))
  const income = inflows.reduce((s, i) => s + i.amount, 0)
  return { spends: out, owed, income, inflows, pending }
}

// ── Periods ────────────────────────────────────────────────────────────────

export interface ReportPeriod {
  month: string
  start: Date
  end: Date
  /** "abr", for axes. */
  label: string
  /** "15 mar – 14 abr". */
  range: string
  current: boolean
  spends: Spend[]
  inflows: Inflow[]
  income: number
  spent: number
  /** Unpaid fixed bills of the period (what is still owed). */
  owed: number
}

const DAY = 86_400_000
const fmtDay = (d: Date) => format(d, 'd MMM', { locale: es })

/** The last `count` pay periods up to the current one (oldest first), each with what came in and went out. */
export function reportPeriods(salary: SalaryState, expenses: any[], paymentIndex: Map<string, any>, abonos: HouseholdAbono[], count: number, today = new Date()): ReportPeriod[] {
  const currentMonth = salary.currentPeriod ? monthKey(new Date(salary.currentPeriod.end.getTime() - DAY)) : monthKey(today)
  const out: ReportPeriod[] = []
  for (let i = count - 1; i >= 0; i--) {
    const month = shiftMonth(currentMonth, -i)
    const b = monthBounds(month, salary.periods, salary.boundsSchedule)
    const r = spendsOf(salary, expenses, paymentIndex, abonos, month, b)
    const last = new Date(b.end.getTime() - DAY)
    out.push({
      month, start: b.start, end: b.end,
      label: format(last, 'MMM yy', { locale: es }),
      range: `${fmtDay(b.start)} – ${fmtDay(last)}`,
      current: today >= b.start && today < b.end,
      spends: r.spends, inflows: r.inflows, income: r.income, owed: r.owed,
      spent: r.spends.reduce((s, x) => s + x.amount, 0),
    })
  }
  return out
}

// ── Fixed expenses: each occurrence, paid or not, against its due date ─────

export interface FixedOccurrence {
  feId: string
  concept: string
  category: string
  /** Month of the occurrence (`2026-04`). */
  occMonth: string
  /** Pay period it falls in. */
  periodMonth: string
  due: Date | null
  estimated: number
  /** What the user paid (0 while unpaid, and when a group member paid it). */
  paid: number
  paidAt: Date | null
  /** Paid by someone else of the group's split. */
  paidByOther: boolean
  /** Days after the due date it was paid (negative: early); null while unpaid or without a date. */
  delay: number | null
  status: 'on-time' | 'late' | 'unpaid' | 'upcoming'
}

export function fixedOccurrences(expenses: any[], paymentIndex: Map<string, any>, periods: ReportPeriod[], today = new Date()): FixedOccurrence[] {
  const out: FixedOccurrence[] = []
  const seen = new Set<string>()
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  for (const p of periods) {
    for (const e of periodEntries(expenses, p.month, p, paymentIndex, today) as MonthEntry<any>[]) {
      const lines = e.owed.length ? e.owed : [{ occMonth: e.hostMonth, amount: amountFor(e.fe, e.hostMonth) }]
      for (const l of lines) {
        const key = `${e.fe.id}|${l.occMonth}`
        if (seen.has(key)) continue
        seen.add(key)
        const pay = e.owed.length ? null : e.payment
        const due = l.occMonth === e.hostMonth ? e.due : null
        const paidAt = pay?.paymentDate ? asDate(pay.paymentDate) : null
        const delay = paidAt && due ? Math.round((new Date(paidAt.getFullYear(), paidAt.getMonth(), paidAt.getDate()).getTime() - due.getTime()) / DAY) : null
        const status: FixedOccurrence['status'] = pay
          ? (delay !== null && delay > 0 ? 'late' : 'on-time')
          : (due && due >= todayStart ? 'upcoming' : 'unpaid')
        out.push({
          feId: e.fe.id, concept: e.fe.concept, category: e.fe.category ?? 'otro', occMonth: l.occMonth, periodMonth: p.month, due,
          estimated: amountFor(e.fe, l.occMonth), paid: pay ? ownPaidAmount(pay) : 0, paidAt, paidByOther: !!pay && !ownPaidAmount(pay), delay, status,
        })
      }
    }
  }
  return out
}

// ── Grouping, from the most general level to the most detailed ─────────────

export type Level = 'kind' | 'category' | 'tag' | 'account' | 'concept' | 'movement'

export interface Names {
  tag: (id: string) => string
  account: (id: string) => string
}

export const KIND_LABEL: Record<SpendKind, string> = { fixed: 'Gastos fijos', additional: 'Gastos adicionales', household: 'Abonos al grupo', occasional: 'Gastos ocasionales' }
export const NO_TAG = '__none'
export const NO_ACCOUNT = '__none'

/** The keys a spend belongs to at a level (a spend with several tags counts in each). */
export function keysOf(s: Spend, level: Level): string[] {
  switch (level) {
    case 'kind': return [s.kind]
    case 'category': return [s.category]
    case 'tag': return s.tagIds.length ? s.tagIds : [NO_TAG]
    case 'account': return [s.accountId || NO_ACCOUNT]
    case 'concept': return [s.concept.trim().toLowerCase()]
    case 'movement': return [s.id]
  }
}

export function labelOf(level: Level, key: string, names: Names, sample?: Spend): string {
  switch (level) {
    case 'kind': return KIND_LABEL[key as SpendKind] ?? key
    case 'category': return categoryLabel(key)
    case 'tag': return key === NO_TAG ? 'Sin etiqueta' : names.tag(key)
    case 'account': return key === NO_ACCOUNT ? 'Sin cuenta' : names.account(key)
    case 'concept': return sample?.concept.trim() || key
    case 'movement': return sample ? `${sample.concept} · ${format(sample.date, 'd MMM yy', { locale: es })}` : key
  }
}

export interface Group { key: string; label: string; total: number; count: number; byPeriod: number[]; sample: Spend }

/** Spends of each period grouped at `level`, biggest first. */
export function groupSpends(periods: { spends: Spend[] }[], level: Level, names: Names): Group[] {
  const map = new Map<string, Group>()
  periods.forEach((p, i) => {
    for (const s of p.spends) {
      for (const k of keysOf(s, level)) {
        const g = map.get(k) ?? { key: k, label: '', total: 0, count: 0, byPeriod: periods.map(() => 0), sample: s }
        g.total += s.amount
        g.count += 1
        g.byPeriod[i] += s.amount
        map.set(k, g)
      }
    }
  })
  return [...map.values()].map((g) => ({ ...g, label: labelOf(level, g.key, names, g.sample) })).sort((a, b) => b.total - a.total)
}

/** Index of the last period that already ended (-1 if none). */
export function lastClosedIndex(periods: { current: boolean; end: Date }[], today = new Date()): number {
  for (let i = periods.length - 1; i >= 0; i--) if (!periods[i].current && periods[i].end <= today) return i
  return -1
}
