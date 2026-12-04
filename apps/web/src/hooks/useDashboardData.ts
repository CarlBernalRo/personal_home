import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { useSalary } from '@/hooks/useSalary'
import { useFixedData } from '@/hooks/useFixedData'
import { usePayProjection } from '@/hooks/usePayProjection'
import { useMyHouseholds } from '@/hooks/useMyHouseholds'
import { getHouseholdIds, getSavingsGoals } from '@/lib/firestore'
import { useHouseholdOwed } from '@/hooks/useHouseholdOwed'
import {
  balanceTimeline, categoryTotals, cumulativeByDay, entryKey, fixedSummary, isPaused, monthBounds, monthEntries, monthKey, monthRange, periodEntries, periodHistory, salaryLedgers,
  type BalancePoint, type CategoryTotal, type FixedSummary, type MonthEntry, type PeriodSummary,
} from '@/shared'

/** One thing inside a slice of "where the salary went". */
export interface SplitItem {
  key: string
  label: string
  amount: number
  date?: Date
  /** Category id: of the fixed expenses for `fixed`, of the personal ones for the rest. */
  category?: string
}

export interface HouseholdBalance {
  id: string
  name: string
  /** What the user still owes in it, and what they are still owed (each debt apart: both can be open at once). */
  owes: number
  owedToMe: number
}

/** Everything the home dashboard shows, worked out once from the same sources Gastos, Fijos and Hogar use. */
export function useDashboardData() {
  const { user, profile } = useAuth()
  const salary = useSalary()
  const fixed = useFixedData()
  const outlook = usePayProjection(salary, fixed.expenses, fixed.paymentIndex)
  const householdList = useMyHouseholds(true)

  // ── Hogar: where the user stands in each household (the same report the household screen shows) ──
  const ids = getHouseholdIds(profile)
  const idsKey = ids.join(',')
  const owedData = useHouseholdOwed(true)
  const householdsLoading = owedData.loading
  const byHousehold = useMemo(
    () => new Map(owedData.standings.map((s) => [s.householdId, s])),
    [owedData.standings],
  )

  const households = useMemo<HouseholdBalance[]>(
    () => ids.filter((id) => byHousehold.has(id)).map((id) => ({
      id, name: householdList.find((h) => h.id === id)?.name ?? 'Grupo', owes: byHousehold.get(id)!.owes, owedToMe: byHousehold.get(id)!.owedToMe,
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [idsKey, householdList, byHousehold],
  )

  // ── Savings goals ──────────────────────────────────────────────────────────
  const [goals, setGoals] = useState<any[]>([])
  const [goalsLoading, setGoalsLoading] = useState(true)
  useEffect(() => {
    if (!user) return
    getSavingsGoals(user.uid).then((g) => setGoals(g as any[])).catch(() => setGoals([])).finally(() => setGoalsLoading(false))
  }, [user])

  // ── Derived: the current salary period ─────────────────────────────────────
  const derived = useMemo(() => {
    const today = new Date()
    const { periods, currentPeriod, extras, variable, personal } = salary
    const currentMonth = monthKey(today)
    const salaryMonth = currentPeriod ? monthKey(new Date(currentPeriod.end.getTime() - 86_400_000)) : currentMonth
    const bounds = monthBounds(salaryMonth, periods)

    const ledgers = salaryLedgers(periods, fixed.expenses, fixed.paymentIndex, today, extras, variable)
    const ledger = currentPeriod ? ledgers.get(currentPeriod.id) ?? null : null
    const history: PeriodSummary[] = periodHistory(periods, ledgers, today, 6)

    // Spends registered from Gastos that count toward the balance, inside the period
    const additional = personal
      .filter((e) => e.tracked && !e.variableBudgetId)
      .map((e) => ({ id: e.id as string, description: e.description as string, category: e.category as string, amount: e.amount as number, date: (e.date instanceof Date ? e.date : new Date(e.date)) as Date }))
      .filter((e) => e.date >= bounds.start && e.date < bounds.end)
      .sort((a, b) => b.date.getTime() - a.date.getTime())
    const categories: CategoryTotal[] = categoryTotals(additional)
    const spendCurve = cumulativeByDay(additional, bounds.start, bounds.end, today)

    const entries: MonthEntry<any>[] = periodEntries(fixed.expenses, salaryMonth, bounds, fixed.paymentIndex, today)
    const fixedStats: FixedSummary = fixedSummary(entries)

    const balanceCurve: BalancePoint[] = outlook ? balanceTimeline(outlook.cash, outlook.projection, today) : []

    const income = currentPeriod ? currentPeriod.amount + (ledger?.extraTotal ?? 0) : 0

    // What each slice of the salary split is made of: the same records the ledger adds up
    const split: Record<'fixed' | 'additional' | 'occasional' | 'reserved', SplitItem[]> = { fixed: [], additional: [], occasional: [], reserved: [] }
    if (currentPeriod && ledger) {
      const months = monthRange(monthKey(currentPeriod.start), monthKey(new Date(currentPeriod.end.getTime() - 86_400_000)))
      for (const e of months.flatMap((m) => monthEntries(fixed.expenses, m, fixed.paymentIndex, today))) {
        const amount = ledger.rows.get(entryKey(e))?.amount ?? 0
        if (amount > 0) split.fixed.push({ key: entryKey(e), label: e.fe.concept as string, amount, date: e.due ?? undefined, category: e.fe.category as string })
      }
      const budgetOf = new Map(salary.variable.budgets.map((b) => [b.id, b]))
      const categoryOf = new Map(personal.map((p) => [p.id as string, p.category as string]))
      for (const x of salary.variable.spends) {
        const day = new Date(x.date.getFullYear(), x.date.getMonth(), x.date.getDate())
        if (day < currentPeriod.start || day >= currentPeriod.end) continue
        const budget = x.budgetId ? budgetOf.get(x.budgetId) : undefined
        split[x.budgetId ? 'occasional' : 'additional'].push({
          key: x.id, label: x.concept || budget?.concept || 'Gasto', amount: x.amount, date: x.date, category: categoryOf.get(x.id) ?? budget?.category,
        })
      }
      split.reserved = ledger.reservedItems.map((r) => ({
        key: r.budgetId, label: budgetOf.get(r.budgetId)?.concept ?? 'Ocasional', amount: r.amount, category: budgetOf.get(r.budgetId)?.category,
      }))
      split.fixed.sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0))
      split.additional.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
      split.occasional.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
    }
    return { salaryMonth, bounds, ledger, history, additional, categories, spendCurve, entries, fixedStats, balanceCurve, income, split }
  }, [salary, fixed.expenses, fixed.paymentIndex, outlook])

  const owed = owedData.standings.reduce((s, h) => s + h.owes, 0)
  const owedToMe = owedData.standings.reduce((s, h) => s + h.owedToMe, 0)

  // Household debts are only taken out of what is left through an active occasional that follows that household
  const month = derived.salaryMonth
  const following = salary.variable.budgets.filter((b) => b.active && b.source === 'household-debt' && !isPaused(b, month))
  const notDiscounted = !derived.ledger ? 0 : owedData.lines
    .filter((l) => !following.some((b) => !b.householdIds?.length || b.householdIds.includes(l.householdId)))
    .reduce((sum, l) => sum + l.remaining, 0)

  return {
    salary,
    fixed,
    /** Money on hand and the projection to the next salary; null until a salary is confirmed. */
    outlook,
    households,
    householdTotals: { owed, owedToMe },
    /** What the user owes in households that the period's remaining money does not account for. */
    notDiscounted,
    /** Person by person and payment by payment, for the side panel. */
    shared: { lines: owedData.lines, receivables: owedData.receivables, payables: owedData.payables },
    goals,
    ...derived,
    loading: salary.loading || fixed.loading || householdsLoading || goalsLoading,
  }
}

export type DashboardData = ReturnType<typeof useDashboardData>
