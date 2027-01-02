import { useCallback, useEffect, useMemo, useState } from 'react'
import { FIXED_DATA_CHANGED } from '@/hooks/useAutoDebits'
import { useAuth } from '@/hooks/useAuth'
import { addExpense, addIncome, deleteExpense, deleteIncome, getAccounts, getExpenses, getIncomes, updateExpense, updateIncome, updateExpenseDate, updateUserProfile } from '@/lib/firestore'
import { useAuthStore } from '@/store/auth'
import { useHouseholdOwed } from '@/hooks/useHouseholdOwed'
import { useMyHouseholds } from '@/hooks/useMyHouseholds'
import {
  buildCalendarPeriods, buildSalaryPeriods, coveredPayDates, isScheduleUsable, latestPayDate, monthKey, nextPayDate, periodAt, periodModeOf, salaryCovers,
  type ExtraIncome, type PayDate, type PaySchedule, type VariableBudget, type VariableSpend,
} from '@/shared'

interface Salary {
  id: string
  date: Date
  /** Paid ahead of time: the pay day it stands for. */
  payDate?: Date
  amount: number
  accountId?: string
  attachmentId?: string
}

const NO_BUDGETS: VariableBudget[] = []

const asDate = (v: any): Date | undefined => (!v ? undefined : v instanceof Date ? v : typeof v.toDate === 'function' ? v.toDate() : new Date(v))

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const startOfDayMs = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }

/** The user's pay schedule (profile), their confirmed salaries (incomes) and what is derived from them. */
export function useSalary() {
  const { user, profile } = useAuth()
  const setProfile = useAuthStore((s) => s.setProfile)
  const schedule = ((profile as any)?.paySchedule ?? null) as PaySchedule | null
  const usable = isScheduleUsable(schedule)

  const [salaries, setSalaries] = useState<Salary[]>([])
  const [extras, setExtras]     = useState<ExtraIncome[]>([])
  const [spends, setSpends]   = useState<VariableSpend[]>([])
  // Every personal expense of the user (Gastos), counted ones and older history alike
  const [personal, setPersonal] = useState<any[]>([])
  const [loading, setLoading]   = useState(true)
  // The user's bank accounts: salary and extra income are deposited into one of them
  const [accounts, setAccounts] = useState<any[]>([])
  const [accountsLoaded, setAccountsLoaded] = useState(false)

  const reloadAccounts = useCallback(async () => {
    if (!user) return
    try { setAccounts((await getAccounts(user.uid)) as any[]) } catch { /* keep what we had */ }
    setAccountsLoaded(true)
  }, [user])

  // automatic debits saved elsewhere lowered some account
  useEffect(() => {
    window.addEventListener(FIXED_DATA_CHANGED, reloadAccounts)
    return () => window.removeEventListener(FIXED_DATA_CHANGED, reloadAccounts)
  }, [reloadAccounts])

  const load = useCallback(async () => {
    if (!user) return
    reloadAccounts()
    try {
      // both at once (they don't depend on each other). Spends registered against a variable budget live with the normal expenses
      const [incomes, expenses] = await Promise.all([getIncomes(user.uid), getExpenses(user.uid).catch(() => [])])
      setPersonal(expenses as any[])
      // Only spends against a budget or registered from Gastos count; older records stay history
      setSpends(
        (expenses as any[])
          .filter((e) => e.variableBudgetId || e.tracked)
          .map((e) => ({
            id: e.id,
            budgetId: e.variableBudgetId ?? '',
            date: e.date instanceof Date ? e.date : new Date(e.date),
            amount: e.amount,
            concept: e.description ?? '',
            notes: (e.notes as string | undefined) || undefined,
            attachmentId: e.attachmentId as string | undefined,
            accountId: (e.accountId as string | undefined) || undefined,
          })),
      )
      setSalaries(
        (incomes as any[])
          .filter((i) => i.kind === 'salary')
          .map((i) => ({ id: i.id, date: i.date instanceof Date ? i.date : new Date(i.date), payDate: asDate(i.payDate), amount: i.amount, accountId: i.accountId as string | undefined, attachmentId: i.attachmentId as string | undefined })),
      )
      // Any other income (older ones included) is money that came in on its date
      setExtras(
        (incomes as any[])
          .filter((i) => i.kind !== 'salary')
          .map((i) => ({
            id: i.id,
            date: i.date instanceof Date ? i.date : new Date(i.date),
            amount: i.amount,
            concept: i.concept ?? 'Ingreso',
            attachmentId: i.attachmentId as string | undefined,
            accountId: i.accountId as string | undefined,
          })),
      )
    } catch {
      setSalaries([])
      setExtras([])
      setSpends([])
      setPersonal([])
    } finally {
      setLoading(false)
    }
  }, [user, reloadAccounts])

  useEffect(() => { load() }, [load])

  const today = new Date()

  // Periods run from pay day to pay day, or by calendar month when the user chose so in their profile
  const periodMode = periodModeOf(schedule)
  const periods = useMemo(
    () => (!usable ? [] : periodMode === 'calendar' ? buildCalendarPeriods(salaries) : buildSalaryPeriods(salaries, schedule!)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [salaries, usable, schedule, periodMode],
  )
  // The pay schedule only predicts the span of a month that has no confirmed salary yet when periods follow pay days
  const boundsSchedule = periodMode === 'salary' && usable ? schedule : null

  const currentPeriod = periodAt(periods, today)

  // The most recent pay day that has arrived and hasn't been confirmed yet
  const latest = usable ? latestPayDate(schedule!, today) : null
  const pending: PayDate | null = latest && !salaries.some((s) => salaryCovers(s, latest.date)) ? latest : null
  /** The next pay day not paid yet: what a salary that arrives early stands for. */
  const upcoming: PayDate | null = usable ? nextPayDate(schedule!, today, coveredPayDates(salaries)) : null

  // Where income lands unless the user says otherwise: the account chosen in their profile, else the default one
  const defaultAccount = accounts.find((a) => a.isDefault)
  const depositAccountId: string =
    (schedule?.accountId && accounts.some((a) => a.id === schedule.accountId) ? schedule.accountId : undefined) ?? defaultAccount?.id ?? ''
  const validAccount = (id?: string) => (id && accounts.some((a) => a.id === id) ? id : undefined)
  /** Account to offer first when paying: the one the item is set to, else the profile's, else the last one used, else where the salary goes. */
  const pickAccount = (preferred?: string): string => {
    let last = ''
    try { last = localStorage.getItem(`pay-account-${user?.uid}`) ?? '' } catch { /* private mode */ }
    // item's own account, then the one chosen in the profile, then the last one used
    const profilePay = ((profile as any)?.payAccountId ?? '') as string
    return [preferred, profilePay, last, depositAccountId, accounts[0]?.id].find((id) => id && accounts.some((a) => a.id === id)) ?? ''
  }
  const rememberAccount = (id: string) => {
    if (!id) return
    try { localStorage.setItem(`pay-account-${user?.uid}`, id) } catch { /* private mode */ }
  }

  /** `arrived`: the day the money came in when it was paid ahead of its pay day (the period starts then). */
  async function confirm(payDate: PayDate, amount: number, accountId: string = depositAccountId, attachmentId?: string, arrived?: Date) {
    if (!user) return
    const account = validAccount(accountId)
    // only ahead of time changes anything: a salary confirmed on or after its pay day keeps the pay day as its date
    const early = !!arrived && !sameDay(arrived, payDate.date) && arrived.getTime() < payDate.date.getTime()
    await addIncome({
      userId:  user.uid,
      concept: 'Sueldo',
      amount,
      month:   monthKey(payDate.date),
      date:    early ? arrived! : payDate.date,
      ...(early ? { payDate: payDate.date } : {}),
      kind:    'salary',
      ...(account ? { accountId: account } : {}),
      ...(attachmentId ? { attachmentId } : {}),
    })
    await load()
  }

  async function addExtra(concept: string, amount: number, date: Date, accountId: string = depositAccountId, attachmentId?: string) {
    if (!user) return
    const account = validAccount(accountId)
    await addIncome({ userId: user.uid, concept, amount, month: monthKey(date), date, kind: 'extra', ...(account ? { accountId: account } : {}), ...(attachmentId ? { attachmentId } : {}) })
    await load()
  }

  /** Corrects an income (the salary too): the accounts it was and is in follow. */
  async function editIncome(id: string, next: { concept?: string; amount: number; date: Date; accountId: string; attachmentId?: string | null }) {
    await updateIncome(id, { ...next, accountId: validAccount(next.accountId) ?? null })
    await load()
  }

  async function removeExtra(id: string) {
    await deleteIncome(id)
    await load()
  }

  // ── Variable budgets (approximate recurring expenses), stored in the profile ──
  const budgets = ((profile as any)?.variableBudgets ?? NO_BUDGETS) as VariableBudget[]
  // A household-debt budget gets what is owed and the abonos paid straight from the households
  const linked = budgets.filter((b) => b.active && b.source === 'household-debt')
  const household = useHouseholdOwed(linked.length > 0)
  const householdList = useMyHouseholds(linked.length > 0)
  const householdNames = useMemo(() => Object.fromEntries(householdList.map((h) => [h.id, h.name])), [householdList])
  // Once the user has accounts, a movement registered without one (paid or received in cash, which the app does not
  // track) moves no money here: it doesn't lower the accounts, the period's balance or the projection. Records from
  // before the first account existed keep counting as they always did, so past periods don't change.
  const accountsSince = useMemo(() => {
    const times = accounts.map((a) => (a.createdAt ? new Date(a.createdAt instanceof Date ? a.createdAt : (a.createdAt as any).toDate?.() ?? a.createdAt).getTime() : NaN)).filter((t) => !isNaN(t))
    return accounts.length === 0 ? null : times.length ? startOfDayMs(Math.min(...times)) : 0
  }, [accounts])
  const movesMoney = useCallback(
    (date: Date, accountId?: string | null) => accountsSince === null || !!accountId || date.getTime() < accountsSince,
    [accountsSince],
  )
  const allSpends = useMemo(() => {
    const own = spends.filter((x) => movesMoney(x.date, x.accountId))
    if (linked.length === 0) return own
    // an abono belongs to the budget that follows its household (a specific one wins over "all")
    const abonoSpends = household.abonos.filter((a) => movesMoney(a.date, a.accountId)).flatMap((a): VariableSpend[] => {
      const owner = linked.find((b) => b.householdIds?.includes(a.householdId)) ?? linked.find((b) => !b.householdIds?.length)
      return owner ? [{ id: `abono|${a.id}`, budgetId: owner.id, date: a.date, amount: a.amount, concept: 'Abono en el grupo', accountId: a.accountId }] : []
    })
    return [...own, ...abonoSpends]
  }, [spends, household.abonos, linked, movesMoney])
  // incomes received in cash stay out of the money too
  const countedExtras = useMemo(() => extras.filter((x) => movesMoney(x.date, x.accountId)), [extras, movesMoney])
  const variable = useMemo(
    () => ({
      budgets,
      spends: allSpends,
      householdOwed: household.owed,
      householdOwedAt: household.owedAt,
      householdUndatedOwedAt: household.undatedOwedAt,
      householdLines: household.lines,
      householdReceivables: household.receivables,
      householdNames,
    }),
    [budgets, allSpends, household.owed, household.owedAt, household.undatedOwedAt, household.lines, household.receivables, householdNames],
  )

  async function saveBudgets(next: VariableBudget[]) {
    if (!user) return
    await updateUserProfile(user.uid, { variableBudgets: next })
    setProfile({ ...profile, variableBudgets: next } as any)
  }

  const addBudget = (b: Omit<VariableBudget, 'id' | 'active'>) =>
    saveBudgets([...budgets, { ...b, id: `vb_${Date.now().toString(36)}`, active: true }])

  const updateBudget = (id: string, patch: Partial<VariableBudget>) =>
    saveBudgets(budgets.map((b) => (b.id === id ? { ...b, ...patch } : b)))

  const removeBudget = (id: string) => saveBudgets(budgets.filter((b) => b.id !== id))
  const removeBudgets = (ids: string[]) => saveBudgets(budgets.filter((b) => !ids.includes(b.id)))
  // archived instead of deleted: inactive (so it estimates nothing) but kept, so its spends keep their budget and tags
  const archiveBudgets = (ids: string[]) => {
    const at = new Date().toISOString()
    return saveBudgets(budgets.map((b) => (ids.includes(b.id) ? { ...b, active: false, archivedAt: at } : b)))
  }
  const unarchiveBudget = (id: string) =>
    saveBudgets(budgets.map((b) => {
      if (b.id !== id) return b
      const { archivedAt: _gone, ...rest } = b
      return { ...rest, active: true }
    }))

  async function registerSpend(budget: VariableBudget, amount: number, date: Date, accountId = '', attachmentId?: string, notes = '') {
    if (!user) return
    const account = validAccount(accountId)
    await addExpense({
      ...(account ? { accountId: account } : {}),
      userId: user.uid,
      description: budget.concept,
      amount,
      category: budget.category,
      date,
      type: 'variable',
      isRecurring: false,
      variableBudgetId: budget.id,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(attachmentId ? { attachmentId } : {}),
    })
    await load()
  }

  /** A spend from the Gastos screen: not tied to a budget, but it counts toward the balance. */
  async function addPersonalExpense(data: { description: string; amount: number; category: string; date: Date; accountId?: string; attachmentId?: string; notes?: string; tagIds?: string[] }) {
    if (!user) return
    const account = validAccount(data.accountId)
    await addExpense({
      ...(account ? { accountId: account } : {}),
      userId: user.uid,
      description: data.description,
      amount: data.amount,
      category: data.category,
      date: data.date,
      type: 'variable',
      isRecurring: false,
      tracked: true,
      ...(data.notes?.trim() ? { notes: data.notes.trim() } : {}),
      ...(data.attachmentId ? { attachmentId: data.attachmentId } : {}),
      ...(data.tagIds?.length ? { tagIds: data.tagIds } : {}),
    })
    await load()
  }

  /** Edits a registered spend; its account's balance follows the change. */
  async function editPersonalExpense(
    id: string,
    data: { description: string; amount: number; category: string; date: Date; accountId?: string; notes?: string; tagIds?: string[] },
    prev: { amount: number; accountId?: string },
  ) {
    const account = validAccount(data.accountId)
    await updateExpense(id, { ...data, accountId: account }, prev)
    await load()
  }

  async function moveSpend(id: string, date: Date) {
    await updateExpenseDate(id, date)
    await load()
  }

  async function removeSpend(id: string) {
    await deleteExpense(id)
    await load()
  }

  return { upcoming, periodMode, boundsSchedule, accounts, accountsLoaded, reloadAccounts, depositAccountId, pickAccount, rememberAccount, schedule: usable ? schedule : null, salaries, extras: countedExtras, allExtras: extras, movesMoney, budgets, spends: allSpends, variable, addBudget, updateBudget, removeBudget, removeBudgets, archiveBudgets, unarchiveBudget, registerSpend, removeSpend, personal, addPersonalExpense, editPersonalExpense, moveSpend, addExtra, editIncome, removeExtra, periods, currentPeriod, pending, confirm, loading, reload: load }
}

export type SalaryState = ReturnType<typeof useSalary>
