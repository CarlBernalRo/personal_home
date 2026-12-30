import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import {
  ArrowLeftRight, Banknote, Scale, Bell, CalendarDays, Heart, CalendarPlus, ChevronLeft, ChevronRight, LayoutGrid, List, Plus, RotateCcw, Settings, ShoppingBag, Wallet, X,
  CalendarClock,
  PlusCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Skeleton, SkeletonBlock, SkeletonCalendar, SkeletonDays, SkeletonList } from '@/components/ui/Skeleton'
import { SegmentedBar } from '@/components/ui/SegmentedBar'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { MobileBlockTitle, MobileSectionBar, useMobileSections } from '@/components/ui/MobileSections'
import { CurvedScrollContainer } from '@/components/ui/CurvedScrollContainer'
import { MultiSelect } from '@/components/ui/MultiSelect'
import { Disclosure } from '@/components/ui/Disclosure'
import { PeriodCalendar } from '@/components/money/PeriodCalendar'
import { useIsWide } from '@/hooks/useIsWide'
import { AppIcon } from '@/components/ui/AppIcon'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/hooks/useAuth'
import { useSalary } from '@/hooks/useSalary'
import { usePayProjection } from '@/hooks/usePayProjection'
import { useDefaultAccount } from '@/hooks/useDefaultAccount'
import { useHouseholdOwed } from '@/hooks/useHouseholdOwed'
import { useMyHouseholds } from '@/hooks/useMyHouseholds'
import { FIXED_DATA_CHANGED } from '@/hooks/useAutoDebits'
import { usePeriodStore } from '@/store/period'
import {
  deleteAccountAdjustment, getAccountAdjustments, getAccountTransfers, getAllFixedExpensePayments, getFixedExpenses, materializeAutoPayments, updateFixedExpense,
} from '@/lib/firestore'
import {
  ADJUSTMENT_CAUSES, PERSONAL_CATEGORIES, formatCOP, formatReminderTime, reminderDates, moveReminderDate, moveReminderSeries, moveSeriesDay, type Reminder, entryKey, indexPayments, isPaused, monthBounds, monthKey, periodEntries, planAutoPayments, settingsFor, shiftMonth, withAutoPayments,
  type DueOverride, type MonthEntry,
} from '@/shared'
import { SalaryPanel } from '@/components/salary/SalaryPanel'
import { VariableBudgetsCard } from '@/components/salary/VariableBudgetsCard'
import { FixedOutlook } from '@/components/fixed/FixedOutlook'
import { AutoManualCard } from '@/components/fixed/AutoManualCard'
import { PausedNotesCard } from '@/components/fixed/PausedNotesCard'
import { FixedConfigPanel } from '@/components/fixed/FixedConfigPanel'
import { FixedCalendar } from '@/components/fixed/FixedCalendar'
import { FixedPaymentModal } from '@/components/fixed/FixedPaymentModal'
import { Modal } from '@/components/ui/Modal'
import { ProgramExpenseModal } from '@/components/fixed/ProgramExpenseModal'
import { TransferModal } from '@/components/fixed/TransferModal'
import { AdjustmentModal } from '@/components/money/AdjustmentModal'
import { STATUS_META, PROGRESS_STATES, entryAccountId, entryStatusKey, statusGroup, type StatusKey } from '@/components/fixed/status'
import { buildExpenseRows } from '@/components/expenses/rows'
import { ExpenseFormModal, type EditableSpend } from '@/components/money/ExpenseFormModal'
import { IncomeFormModal } from '@/components/money/IncomeFormModal'
import { SpendDetailModal } from '@/components/money/SpendDetailModal'
import { MovementDetailModal } from '@/components/money/MovementDetailModal'
import { SharedFixedModal } from '@/components/money/SharedFixedModal'
import { ReminderDetailModal, ReminderFormModal } from '@/components/money/ReminderModals'
import { syncFixedHouseholdShares } from '@/lib/fixedHousehold'
import { saveReminderMove, subscribeReminders } from '@/lib/reminders'
import { Avatar } from '@/components/ui/Avatar'
import { useFamily } from '@/hooks/useFamily'
import { useDisplayName } from '@/hooks/useDisplayName'
import { FamilyTransferModal } from '@/components/money/FamilyTransferModal'
import { getSharedWithMe, withdrawFamilyTransfer } from '@/lib/family'
import { FLOW_KINDS, MoneyTimeline, flowKind, type FlowItem, type FlowKind, type TimelineEntry } from '@/components/money/MoneyTimeline'

type View = 'list' | 'calendar' | 'report' | 'config'

const asDate = (d: unknown) => (d instanceof Date ? d : new Date(d as any))
const categoryOf = (id?: string) => PERSONAL_CATEGORIES.find((c) => c.id === id)

/**
 * Mi dinero: everything about the personal money in one place, by pay period. Incomes, fixed expenses (pay them
 * from here), occasional and additional spends, household abonos and transfers in one timeline that can be
 * narrowed by kind, state, account and category; the salary, the period's summary and the fixed expenses' progress
 * on the left; the calendar and the fixed expenses' configuration one click away.
 */
export default function MoneyPage() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const ask = useConfirm()
  const salary = useSalary()
  const household = useHouseholdOwed(true)
  const householdList = useMyHouseholds(true)
  const [params, setParams] = useSearchParams()
  // on phones one section at a time; arriving with a filter in the URL (an account, a kind) goes straight to the movements
  const sections = useMobileSections<'resumen' | 'movimientos'>(params.get('tipo') || params.get('cuenta') ? 'movimientos' : 'resumen')
  const { family } = useFamily()
  const myDisplay = useDisplayName()
  // what family members share with me, and the fixed expenses I am split with in a household (I may pay those): they
  // join my timeline with their owner's face
  const [shared, setShared] = useState<{ expenses: any[]; payments: any[] }>({ expenses: [], payments: [] })
  const [sharedTick, setSharedTick] = useState(0)
  const familyKey = (family ? JSON.stringify([family.id, [...family.members].sort(), family.shares]) : '') + sharedTick
  useEffect(() => {
    if (!user) return
    getSharedWithMe(user.uid).then(setShared).catch(() => setShared({ expenses: [], payments: [] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, familyKey])
  const [sharedSel, setSharedSel] = useState<TimelineEntry | null>(null)
  // reminders: mine and the ones family members share with me (live)
  const [reminders, setReminders] = useState<Reminder[]>([])
  useEffect(() => { if (user) return subscribeReminders(user.uid, setReminders) }, [user])
  const [reminderForm, setReminderForm] = useState<{ editing: Reminder | null } | null>(null)
  const [reminderSel, setReminderSel] = useState<{ reminder: Reminder; date: string } | null>(null)

  // ── Fixed expenses and their payments ───────────────────────────────────────
  const [expenses, setExpenses] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [loadingFixed, setLoadingFixed] = useState(true)
  async function loadFixed() {
    if (!user) return
    try {
      const [fx, pay] = await Promise.all([getFixedExpenses(user.uid), getAllFixedExpensePayments(user.uid), salary.reloadAccounts()])
      setExpenses(fx as any[])
      setPayments(pay as any[])
    } catch {
      showToast('Error al cargar los gastos fijos', 'error')
    } finally {
      setLoadingFixed(false)
    }
  }
  useEffect(() => { loadFixed() }, [user]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    window.addEventListener(FIXED_DATA_CHANGED, loadFixed)
    return () => window.removeEventListener(FIXED_DATA_CHANGED, loadFixed)
  }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  const paymentIndex = useMemo(() => indexPayments(withAutoPayments(expenses, payments, new Date())), [expenses, payments])
  const outlook = usePayProjection(salary, expenses, paymentIndex)
  useDefaultAccount(salary, outlook ? outlook.computedCash : null)

  // Automatic debits become real payments that lower their account, once the account exists
  const storing = useRef(new Set<string>())
  useEffect(() => {
    if (!user || loadingFixed || !salary.accountsLoaded || salary.accounts.length === 0) return
    const items = planAutoPayments(expenses, payments, salary.accounts, new Date(), user.uid)
      .filter((p) => !storing.current.has(p.docId))
      .map((p) => {
        const shared = (expenses.find((e) => e.id === p.fixedExpenseId)?.sharedWith ?? []) as string[]
        return { id: p.docId, data: { fixedExpenseId: p.fixedExpenseId, userId: p.userId, concept: p.concept, paidAmount: p.paidAmount, accountId: p.accountId, month: p.month, paymentDate: p.paymentDate, notes: '', ...(shared.length ? { sharedWith: shared } : {}) } }
      })
    if (items.length === 0) return
    items.forEach((i) => storing.current.add(i.id))
    materializeAutoPayments(items.map((i) => i.data)).then(() => loadFixed()).catch(() => items.forEach((i) => storing.current.delete(i.id)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, loadingFixed, expenses, payments, salary.accounts, salary.accountsLoaded])

  // ── Transfers between accounts ──────────────────────────────────────────────
  const [transfers, setTransfers] = useState<any[]>([])
  const loadTransfers = () => { if (user) getAccountTransfers(user.uid).then((t) => setTransfers(t as any[])).catch(() => setTransfers([])) }
  const [adjustments, setAdjustments] = useState<any[]>([])
  const loadAdjustments = () => { if (user) getAccountAdjustments(user.uid).then((a) => setAdjustments(a as any[])).catch(() => setAdjustments([])) }
  const [adjustOpen, setAdjustOpen] = useState(false)
  useEffect(loadTransfers, [user]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(loadAdjustments, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Period ──────────────────────────────────────────────────────────────────
  const today = new Date()
  const currentMonth = monthKey(today)
  const salaryMonth = salary.currentPeriod ? monthKey(new Date(salary.currentPeriod.end.getTime() - 86_400_000)) : currentMonth
  const pickedMonth = usePeriodStore((s) => s.month)
  const setMonth = usePeriodStore((s) => s.setMonth)
  const month = pickedMonth ?? salaryMonth
  const bounds = useMemo(() => monthBounds(month, salary.periods, salary.boundsSchedule), [month, salary.periods, salary.boundsSchedule])
  const inBounds = (d: Date) => d.getTime() >= bounds.start.getTime() && d.getTime() < bounds.end.getTime()
  const [my, mm] = month.split('-').map(Number)
  const monthLabel = format(new Date(my, mm - 1, 1), 'MMMM yyyy', { locale: es })

  // ── View and filters (the URL can open a view or a filter: the old screens and Finanzas link here) ──
  const view: View = params.get('vista') === 'config' ? 'config' : params.get('vista') === 'calendario' ? 'calendar' : params.get('vista') === 'reporte' ? 'report' : 'list'
  const setView = (v: View) => {
    const next = new URLSearchParams(params)
    if (v === 'list') next.delete('vista'); else next.set('vista', v === 'config' ? 'config' : v === 'report' ? 'reporte' : 'calendario')
    setParams(next, { replace: true })
  }
  const wide = useIsWide()
  const [calMode, setCalMode] = useState<'period' | 'month'>('period')
  // the list side has two tabs: the days, and the occasionals (no date nor fixed amount: registered when they happen)
  const [listTab, setListTab] = useState<'days' | 'occasional'>('days')
  const [occSeen, setOccSeen] = useState(false)
  // the occasionals have no date nor a fixed amount: they get a tab of their own next to the calendar (current period only)
  const occCount = (salary.variable?.budgets ?? []).filter((b) => b.active && !isPaused(b, month)).length
  const occTab = month === salaryMonth && occCount > 0
  const mode = calMode
  const tabNow = listTab === 'occasional' && occTab ? 'occasional' : 'days'
  const [focusDay, setFocusDay] = useState<{ day: number; n: number } | null>(null)
  const [visibleDay, setVisibleDay] = useState<number | null>(null)
  // a day picked in the calendar stays marked while the list glides to it (and if the list can't bring it to the top)
  const pickedAt = useRef(0)
  const onVisibleDay = useCallback((day: number) => { if (Date.now() - pickedAt.current > 1500) setVisibleDay(day) }, [])
  const navigate = useNavigate()
  useEffect(() => { if (view === 'report') navigate('/reportes?vista=armar', { replace: true }) }, [view, navigate])
  const [kinds, setKinds] = useState<FlowKind[]>(() => {
    const t = params.get('tipo') as FlowKind | null
    return t && FLOW_KINDS.some((k) => k.id === t) ? [t] : []
  })
  const [statusFilter, setStatusFilter] = useState<StatusKey[]>([])
  const wantStatus = (k: StatusKey) => statusFilter.length === 0 || statusFilter.includes(k)
  const toggleStatus = (k: StatusKey) => setStatusFilter((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))
  const [accountFilter, setAccountFilter] = useState<string[]>(() => (params.get('cuenta') ? [params.get('cuenta')!] : []))
  const [categories, setCategories] = useState<string[]>([])
  // whose movements: 'me' and/or family members (empty = everybody)
  const [people, setPeople] = useState<string[]>([])
  const wantPerson = (who: string) => people.length === 0 || people.includes(who)
  const toggleCategory = (c: string) => setCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
  const clearFilters = () => { setKinds([]); setStatusFilter([]); setAccountFilter([]); setCategories([]); setPeople([]) }
  // the state of the fixed expenses belongs to the period it was picked in
  useEffect(() => { setStatusFilter([]) }, [month])
  // a filter that came in the URL is applied once; the URL is then cleaned so a reload starts fresh
  useEffect(() => {
    if (!params.get('tipo') && !params.get('cuenta')) return
    const next = new URLSearchParams(params)
    next.delete('tipo'); next.delete('cuenta')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Dialogs ─────────────────────────────────────────────────────────────────
  const [payEntry, setPayEntry] = useState<MonthEntry<any> | null>(null)
  const [detail, setDetail] = useState<FlowItem | null>(null)
  const [programming, setProgramming] = useState<{ editing: any | null } | null>(null)
  const [spendForm, setSpendForm] = useState<{ editing: EditableSpend | null } | null>(null)
  const [incomeOpen, setIncomeOpen] = useState(false)
  const [spendDetail, setSpendDetail] = useState<string | null>(null)
  // Registrar → "Pagar un fijo" / "Ocasional": first pick which one
  const [chooser, setChooser] = useState<'pagar' | 'ocasional' | null>(null)
  const [openBudget, setOpenBudget] = useState<{ id: string; n: number } | null>(null)
  // the "+" of the phone bar opens a form here (?nuevo=…), once
  const wanted = params.get('nuevo')
  useEffect(() => {
    if (!wanted) return
    if (wanted === 'gasto') setSpendForm({ editing: null })
    else if (wanted === 'ingreso') setIncomeOpen(true)
    else if (wanted === 'programar') setProgramming({ editing: null })
    else if (wanted === 'recordatorio') setReminderForm({ editing: null })
    else if (wanted === 'traslado') setTransferOpen(true)
    else if (wanted === 'familia') setFamilyTransferOpen(true)
    else if (wanted === 'descuadre') setAdjustOpen(true)
    else if (wanted === 'pagar') { setMonth(null); setChooser('pagar') }
    else if (wanted === 'ocasional') { setMonth(null); setChooser('ocasional') }
    const next = new URLSearchParams(params)
    next.delete('nuevo')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])
  const [transferOpen, setTransferOpen] = useState(false)
  const [familyTransferOpen, setFamilyTransferOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  // ── The period's fixed expenses ─────────────────────────────────────────────
  const rows = useMemo(
    () => periodEntries(expenses, month, bounds, paymentIndex, today),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, paymentIndex, month, bounds],
  )
  const shownAmount = (r: MonthEntry<any>) => (r.owed.length > 0 ? r.total : (r.payment?.paidAmount ?? 0))
  const paidCount = rows.filter((r) => r.owed.length === 0).length
  const fixedPaid = rows.reduce((s, r) => s + (r.owed.length === 0 ? (r.payment?.paidAmount ?? 0) : 0), 0)
  const fixedOwed = rows.reduce((s, r) => s + (r.owed.length > 0 ? r.total : 0), 0)
  const progressParts = useMemo(() => {
    const parts = PROGRESS_STATES.map((key) => ({
      key,
      label: key === 'paid' ? 'Pagados' : key === 'auto' ? 'Pagados automáticos' : key === 'overdue' ? 'Vencidos' : key === 'due-soon' ? 'Por vencer' : key === 'pending' ? 'Pendientes' : 'Próximos',
      color: STATUS_META[key].dot,
      value: 0,
      count: 0,
    }))
    for (const r of rows) {
      const part = parts.find((p) => p.key === statusGroup(entryStatusKey(r)))
      if (!part) continue
      part.value += shownAmount(r)
      part.count += 1
    }
    return parts.filter((p) => p.count > 0 || p.key === 'paid' || p.key === 'overdue')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])
  const progressTotal = progressParts.reduce((s, p) => s + p.value, 0)

  // ── Everything else that moved in the period ────────────────────────────────
  async function undoAdjustment(id: string, difference: number) {
    const what = difference === 0 ? 'Solo se quita el registro: el saldo no cambia.' : `La cuenta vuelve a ${difference < 0 ? 'sumar' : 'restar'} ${formatCOP(Math.abs(difference))}, como estaba antes de cuadrarla.`
    if (!(await ask(`¿Deshacer este descuadre? ${what}`, { title: 'Deshacer descuadre' }))) return
    try { await deleteAccountAdjustment(id); loadAdjustments(); salary.reloadAccounts(); showToast('Descuadre deshecho', 'delete') } catch { showToast('No se pudo deshacer el descuadre', 'error') }
  }
  async function deleteIncome(id: string, concept: string) {
    if (!(await ask(`¿Eliminar el ingreso "${concept}"? La cuenta a la que llegó deja de contarlo.`, { title: 'Eliminar ingreso' }))) return
    try { await salary.removeExtra(id); showToast('Ingreso eliminado', 'delete') } catch { showToast('No se pudo eliminar el ingreso', 'error') }
  }
  async function deleteSpend(id: string, occasional: boolean, transfer?: { toName?: string; pendingId?: string }) {
    const text = transfer
      ? `¿Eliminar la transferencia a ${transfer.toName ?? 'tu familiar'}? La cuenta recupera el dinero, y si aún no la había confirmado, deja de aparecerle.`
      : `¿Eliminar este gasto ${occasional ? 'ocasional' : 'adicional'}? La cuenta recupera el dinero.`
    if (!(await ask(text, { title: transfer ? 'Eliminar transferencia' : 'Eliminar gasto' }))) return
    try {
      await salary.removeSpend(id)
      if (transfer?.pendingId) await withdrawFamilyTransfer(transfer.pendingId)
      showToast(transfer ? 'Transferencia eliminada' : 'Gasto eliminado', 'delete')
    } catch { showToast('No se pudo eliminar el gasto', 'error') }
  }

  type Item = FlowItem & { category?: string }
  const allItems = useMemo<Item[]>(() => {
    const out: Item[] = []
    for (const s of salary.salaries) {
      if (!inBounds(s.date)) continue
      out.push({ id: `in|${s.id}`, kind: 'income', date: s.date, concept: 'Sueldo', sub: 'Sueldo', amount: s.amount, accountId: s.accountId, attachmentId: s.attachmentId, onDelete: () => deleteIncome(s.id, 'Sueldo') })
    }
    for (const x of salary.allExtras) {
      if (!inBounds(x.date)) continue
      out.push({ id: `in|${x.id}`, kind: 'income', date: x.date, concept: x.concept, sub: 'Ingreso adicional', amount: x.amount, accountId: x.accountId, attachmentId: x.attachmentId, cash: !salary.movesMoney(x.date, x.accountId), onDelete: () => deleteIncome(x.id, x.concept) })
    }
    const budgetName = (id: string) => salary.budgets.find((b) => b.id === id)?.concept
    for (const e of salary.personal) {
      if (!e.variableBudgetId) continue
      const date = asDate(e.date)
      if (!inBounds(date)) continue
      const spend: EditableSpend = { id: e.id, description: e.description ?? '', amount: e.amount, category: e.category, date, accountId: e.accountId, notes: e.notes, occasional: true }
      out.push({
        id: `oc|${e.id}`, kind: 'occasional', date, concept: e.description ?? 'Gasto ocasional', category: e.category,
        sub: budgetName(e.variableBudgetId) ? `Ocasional · ${budgetName(e.variableBudgetId)}` : 'Gasto ocasional',
        tagIds: salary.budgets.find((b) => b.id === e.variableBudgetId)?.tagIds,
        amount: -e.amount, accountId: e.accountId, attachmentId: e.attachmentId, notes: e.notes || undefined, cash: !salary.movesMoney(date, e.accountId),
        onEdit: () => setSpendForm({ editing: spend }), onDelete: () => deleteSpend(e.id, true),
      })
    }
    const transferOf = new Map(salary.personal.filter((e) => e.familyTransfer).map((e) => [e.id as string, e.familyTransfer as { to: string; toName?: string; pendingId?: string }]))
    for (const r of buildExpenseRows(salary.personal, bounds)) {
      const ft = transferOf.get(r.id)
      const spend: EditableSpend = { id: r.id, description: r.description, amount: r.amount, category: r.category, date: r.date, accountId: r.accountId, notes: r.notes, tagIds: r.tagIds }
      out.push({
        id: `ad|${r.id}`, kind: 'additional', date: r.date, concept: r.description, category: r.category,
        sub: ft ? `Transferencia a ${ft.toName ?? 'un familiar'} · familia` : categoryOf(r.category)?.label ?? 'Gasto adicional', amount: -r.amount, accountId: r.accountId, attachmentId: r.attachmentId, notes: r.notes,
        history: !r.counted, tagIds: r.tagIds, cash: r.counted && !salary.movesMoney(r.date, r.accountId), onEdit: ft ? undefined : () => setSpendForm({ editing: spend }), onDelete: () => deleteSpend(r.id, false, ft),
      })
    }
    for (const a of household.abonos) {
      if (!inBounds(a.date)) continue
      out.push({ id: `hh|${a.id}`, kind: 'household', date: a.date, concept: 'Abono en el grupo', sub: householdList.find((h) => h.id === a.householdId)?.name ?? 'Grupo', amount: -a.amount, accountId: a.accountId, attachmentId: a.attachmentId, cash: !salary.movesMoney(a.date, a.accountId) })
    }
    for (const t of transfers) {
      const date = asDate(t.date)
      if (!inBounds(date)) continue
      out.push({ id: `tr|${t.id}`, kind: 'transfer', date, concept: t.note || 'Traslado entre cuentas', sub: 'Traslado entre cuentas', amount: t.amount, accountId: t.fromId, toAccountId: t.toId })
    }
    for (const j of adjustments) {
      const date = asDate(j.date)
      if (!inBounds(date)) continue
      const cause = ADJUSTMENT_CAUSES.find((c) => c.id === j.cause)?.label ?? 'Descuadre'
      out.push({
        id: `aj|${j.id}`, kind: 'adjustment', date, concept: 'Descuadre', sub: `${cause} · banco ${formatCOP(j.bankBalance)}, app ${formatCOP(j.appBalance)}`,
        amount: j.difference, accountId: j.accountId, notes: j.note || undefined,
        onDelete: () => undoAdjustment(j.id, j.difference),
      })
    }
    // each date of a reminder that falls in the period (a shared one carries its owner's face)
    for (const r of reminders) {
      const owner = user && r.userId !== user.uid ? { uid: r.userId, name: r.ownerName || 'Familiar', photo: r.ownerPhoto } : undefined
      for (const k of reminderDates(r, bounds.start, bounds.end)) {
        const [yy, mo, dd] = k.split('-').map(Number)
        out.push({
          id: `rem|${r.id}|${k}`, kind: 'reminder', date: new Date(yy, mo - 1, dd, 12), concept: r.title, amount: 0, owner,
          sub: `${r.time ? `${formatReminderTime(r.time)} · ` : ''}${r.every ? 'Recordatorio que se repite' : 'Recordatorio'}`, notes: r.notes, done: !!r.done[k],
        })
      }
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminders, salary.salaries, salary.allExtras, salary.movesMoney, salary.personal, salary.budgets, household.abonos, householdList, transfers, adjustments, bounds])

  const cashSpends = useMemo(
    () => salary.personal.flatMap((e) => {
      const date = asDate(e.date)
      if (!e.variableBudgetId || salary.movesMoney(date, e.accountId)) return []
      return [{ id: e.id as string, budgetId: e.variableBudgetId as string, date, amount: e.amount as number, concept: (e.description as string) || 'Gasto ocasional', notes: (e.notes as string) || undefined }]
    }),
    [salary.personal, salary.movesMoney],
  )

  // the calendar tab is a calendar month, whatever the pay period
  const calendarAdditional = useMemo(
    () => buildExpenseRows(salary.personal, { start: new Date(my, mm - 1, 1), end: new Date(my, mm, 1) })
      .map((r) => ({ id: r.id, date: r.date, amount: r.amount, concept: r.description || 'Gasto adicional', notes: r.notes, cash: r.counted && !salary.movesMoney(r.date, r.accountId), locked: salary.personal.some((e) => e.id === r.id && e.familyTransfer) })),
    [salary.personal, salary.movesMoney, my, mm],
  )

  // ── Filters applied ─────────────────────────────────────────────────────────
  const byAccount = (id?: string, to?: string) => accountFilter.length === 0 || (!!id && accountFilter.includes(id)) || (!!to && accountFilter.includes(to))
  const wantKind = (k: FlowKind) => kinds.length === 0 || kinds.includes(k)
  // family members, plus whoever splits a fixed expense with me in a household
  const others = user ? [...new Set([
    ...(family?.members ?? []),
    ...shared.expenses.filter((e) => (e.payableBy ?? []).includes(user.uid)).map((e) => e.userId as string),
  ])].filter((u) => u !== user.uid) : []
  const personOf = (u: string) => ({
    uid: u,
    name: family?.memberNames[u] ?? householdList.map((h) => h.memberNames[u]).find(Boolean) ?? 'Integrante del grupo',
    photo: family?.memberPhotos[u] ?? null,
  })
  /** A shared fixed expense opens the payment flow when I am one of the people it is split with and it is owed. */
  const openShared = (e: TimelineEntry) => (user && e.owed.length > 0 && (e.fe.payableBy ?? []).includes(user.uid) ? setPayEntry(e) : setSharedSel(e))
  const sharedEntries = useMemo<TimelineEntry[]>(() => {
    const now = new Date()
    return others.flatMap((u) => {
      const exp = shared.expenses.filter((e) => e.userId === u && e.active !== false)
      if (exp.length === 0) return []
      const idx = indexPayments(withAutoPayments(exp, shared.payments.filter((p) => p.userId === u), now))
      const owner = personOf(u)
      return periodEntries(exp, month, bounds, idx, now).map((e) => ({ ...e, owner }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, familyKey, month, bounds])
  // the same, grouped by person, for the calendar (it lays each month out by itself); the "Personas" filter applies
  const sharedGroups = useMemo(() => {
    const now = new Date()
    return others.filter((u) => wantPerson(u)).flatMap((u) => {
      const exp = shared.expenses.filter((e) => e.userId === u && e.active !== false)
      if (exp.length === 0) return []
      const owner = personOf(u)
      return [{ owner, expenses: exp, paymentIndex: indexPayments(withAutoPayments(exp, shared.payments.filter((p) => p.userId === u), now)) }]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, familyKey, people])
  // the calendar month's reminders (the calendar shows calendar months, not pay periods)
  const calendarReminders = useMemo(() => {
    const [cy, cm] = month.split('-').map(Number)
    const start = new Date(cy, cm - 1, 1)
    const end = new Date(cy, cm, 1)
    return reminders.flatMap((r) => {
      const theirs = !!user && r.userId !== user.uid
      if (!wantPerson(theirs ? r.userId : 'me')) return []
      return reminderDates(r, start, end).map((k) => ({
        key: `rem|${r.id}|${k}`, day: Number(k.slice(8)), title: r.time ? `${formatReminderTime(r.time)} · ${r.title}` : r.title, done: !!r.done[k],
        owner: theirs ? { name: r.ownerName || 'Familiar', photo: r.ownerPhoto } : undefined,
        date: k,
        moved: Object.values(r.moved ?? {}).includes(k),
        // only its owner can move it, and a date already done stays where it was done
        every: r.every,
        onMove: theirs || r.done[k] ? undefined : (to: string | null, scope?: 'one' | 'all') => handleReminderMove(r, k, to, scope),
        datesIn: (s: Date, e: Date, to?: string | null, scope?: 'one' | 'all') => reminderDates(to === undefined ? r : { ...r, ...(scope === 'all' && to ? moveReminderSeries(r, k, to) : moveReminderDate(r, k, to)) }, s, e),
        onOpen: () => setReminderSel({ reminder: r, date: k }),
      }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminders, month, people, user])
  const entries: TimelineEntry[] = [...rows
    .filter(() => wantPerson('me'))
    .filter(() => wantKind('fixed') && categories.length === 0)
    .filter((r) => wantStatus(statusGroup(entryStatusKey(r))))
    .filter((r) => byAccount(entryAccountId(r))),
    // a family member's: only the kind and state filters apply (accounts and categories are mine)
    ...sharedEntries
      .filter((e) => wantPerson(e.owner!.uid) && wantKind('fixed') && categories.length === 0 && accountFilter.length === 0)
      .filter((e) => wantStatus(statusGroup(entryStatusKey(e)))),
  ]
  const items = allItems
    .filter((i) => wantPerson(i.owner?.uid ?? 'me'))
    .filter(() => statusFilter.length === 0)
    .filter((i) => wantKind(i.kind))
    .filter((i) => i.kind === 'reminder' ? accountFilter.length === 0 : byAccount(i.accountId, i.toAccountId))
    .filter((i) => categories.length === 0 || (!!i.category && categories.includes(i.category)))
  const filtering = kinds.length > 0 || statusFilter.length > 0 || accountFilter.length > 0 || categories.length > 0 || people.length > 0
  const showBudgets = statusFilter.length === 0 && accountFilter.length === 0 && categories.length === 0 && wantKind('occasional') && wantPerson('me')

  // what the bank already debited by itself in the current salary period (it is no longer "to pay")
  const paidAuto = (() => {
    const from = (salary.currentPeriod?.start ?? bounds.start).getTime()
    const to = (salary.currentPeriod?.end ?? bounds.end).getTime()
    const list = payments.filter((p) => p.auto && new Date(p.paymentDate).getTime() >= from && new Date(p.paymentDate).getTime() < to)
    return { total: list.reduce((t, p) => t + (p.paidAmount || 0), 0), count: list.length }
  })()

  // ── Period summary ──────────────────────────────────────────────────────────
  const sumOf = (k: FlowKind) => allItems.filter((i) => i.kind === k && !i.history && !i.cash).reduce((s, i) => s + Math.abs(i.amount), 0)
  // registered without an account (cash): listed, but they don't move the money of the period
  const cashOut = allItems.filter((i) => i.cash && i.amount < 0).reduce((s, i) => s - i.amount, 0)
  const cashIn = allItems.filter((i) => i.cash && i.amount > 0).reduce((s, i) => s + i.amount, 0)
  const incomeTotal = sumOf('income')
  const occasionalTotal = sumOf('occasional')
  const additionalTotal = sumOf('additional')
  const householdTotal = sumOf('household')
  const outTotal = fixedPaid + occasionalTotal + additionalTotal + householdTotal
  const net = incomeTotal - outTotal
  const countOf = (k: FlowKind) => (k === 'fixed' ? rows.length : allItems.filter((i) => i.kind === k).length)

  // spends by category (additional and occasional that count)
  const catSummary = PERSONAL_CATEGORIES.map((c) => ({
    ...c,
    total: allItems.filter((i) => (i.kind === 'additional' || i.kind === 'occasional') && !i.history && !i.cash && i.category === c.id).reduce((s, i) => s - i.amount, 0),
  })).filter((c) => c.total > 0).sort((a, b) => b.total - a.total)
  const catBase = catSummary.reduce((s, c) => s + c.total, 0)
  // the categories the period's spends use (and any picked one), for the category filter
  const categoryOptions = PERSONAL_CATEGORIES
    .map((c) => ({ value: c.id, label: c.label, color: c.color, count: allItems.filter((i) => i.category === c.id).length }))
    .filter((c) => c.count > 0 || categories.includes(c.value))

  // ── Calendar: moving a fixed expense's date ────────────────────────────────
  async function handleReminderMove(r: Reminder, from: string, to: string | null, scope?: 'one' | 'all') {
    const change = scope === 'all' && to ? moveReminderSeries(r, from, to) : moveReminderDate(r, from, to)
    if (!change) {
      if (to && to !== from) showToast('Ese recordatorio ya cae ese día', 'error')
      return
    }
    try {
      await saveReminderMove(r.id, change)
      showToast(to ? 'Fecha movida' : 'Fecha restablecida', 'edit')
    } catch (err) {
      showToast('Error al mover la fecha', 'error')
      throw err
    }
  }

  async function handleMove(fe: any, occMonth: string, target: DueOverride | null, scope?: 'one' | 'all') {
    if (scope === 'all' && target) {
      try {
        await updateFixedExpense(fe.id, moveSeriesDay(fe, occMonth, target.day))
        await loadFixed()
        if (user) syncFixedHouseholdShares(user.uid).catch(() => {})
        showToast(`Desde ${occMonth} se paga los días ${target.day}`, 'edit')
      } catch (err) {
        showToast('Error al mover las fechas', 'error')
        throw err
      }
      return
    }
    const overrides: Record<string, DueOverride> = { ...(fe.dueOverrides ?? {}) }
    const unchanged = target && target.month === occMonth && target.day === settingsFor(fe, occMonth).paymentDay
    if (target && !unchanged) overrides[occMonth] = target
    else delete overrides[occMonth]
    try {
      await updateFixedExpense(fe.id, { dueOverrides: overrides })
      await loadFixed()
      showToast(target && !unchanged ? 'Fecha movida' : 'Fecha restablecida', 'edit')
    } catch (err) {
      showToast('Error al mover la fecha', 'error')
      throw err
    }
  }

  // a registered spend picked in the calendar: its detail first, like a payment; found by id so a removed one closes
  const detailSpend = spendDetail ? salary.personal.find((x) => x.id === spendDetail) ?? null : null
  function editSpend() {
    const e = detailSpend
    if (!e) return
    const id = e.id as string
    setSpendDetail(null)
    setSpendForm({ editing: { id, description: e.description ?? '', amount: e.amount, category: e.category, date: asDate(e.date), accountId: e.accountId, notes: e.notes, tagIds: e.tagIds, occasional: !!e.variableBudgetId } })
  }

  async function handleSpendMove(id: string, date: Date) {
    try {
      await salary.moveSpend(id, date)
      showToast('Fecha movida', 'edit')
    } catch (err) {
      showToast('Error al mover la fecha', 'error')
      throw err
    }
  }

  const loading = loadingFixed || salary.loading || !salary.accountsLoaded || household.loading
  // a notice's "Pagar" opens that very payment (?pagar=expenseId|month); if it is no longer owed, the list of what is
  const payParam = params.get('pagar')
  useEffect(() => {
    if (!payParam || loading) return
    const [id, m] = payParam.split('|')
    const hit = rows.find((r) => r.fe.id === id && r.hostMonth === m && r.owed.length > 0)
    if (hit) setPayEntry(hit)
    else setChooser('pagar')
    const next = new URLSearchParams(params)
    next.delete('pagar')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payParam, loading])
  const framed = 'app-pane rounded-3xl border border-white/[0.14] glass-panel'
  const scrollProps = {
    contentClassName: 'max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6',
    borderRadius: 24,
    offset: 7,
    variant: 'plain' as const,
    themeColor: 'brand' as const,
  }

  const summaryRows: { kind: FlowKind; label: string; value: number; sign: '+' | '−'; hint?: string }[] = [
    { kind: 'income', label: 'Ingresos', value: incomeTotal, sign: '+' },
    { kind: 'fixed', label: 'Fijos pagados', value: fixedPaid, sign: '−', hint: fixedOwed > 0 ? `faltan ${formatCOP(fixedOwed)}` : undefined },
    { kind: 'occasional', label: 'Ocasionales', value: occasionalTotal, sign: '−' },
    { kind: 'additional', label: 'Adicionales', value: additionalTotal, sign: '−' },
    { kind: 'household', label: 'Abonos al grupo', value: householdTotal, sign: '−' },
  ]

  const registerOptions = [
    { label: 'Gasto adicional', hint: 'Almuerzo, compras, salidas…', icon: ShoppingBag, color: flowKind('additional').color, onClick: () => setSpendForm({ editing: null }) },
    { label: 'Ingreso', hint: 'Bono, venta, trabajo extra…', icon: Banknote, color: flowKind('income').color, onClick: () => setIncomeOpen(true) },
    { label: 'Programar un pago', hint: 'Un pago único en una fecha', icon: CalendarPlus, color: flowKind('fixed').color, onClick: () => setProgramming({ editing: null }) },
    { label: 'Recordatorio', hint: 'Algo que hacer en una fecha, sin dinero', icon: Bell, color: '#cbd5e1', onClick: () => setReminderForm({ editing: null }) },
    ...(family && family.members.length > 1 ? [{ label: 'Transferir a un familiar', hint: 'Le llega para confirmarla como ingreso', icon: Heart, color: '#fb7185', onClick: () => setFamilyTransferOpen(true) }] : []),
    ...(salary.accounts.length > 0 ? [{ label: 'Descuadre', hint: 'Cuadrar una cuenta con lo que dice el banco', icon: Scale, color: flowKind('adjustment').color, onClick: () => setAdjustOpen(true) }] : []),
    ...(salary.accounts.length > 1 ? [{ label: 'Traslado entre cuentas', hint: 'Mover dinero de una cuenta a otra', icon: ArrowLeftRight, color: flowKind('transfer').color, onClick: () => setTransferOpen(true) }] : []),
  ]

  const registerItems = (
    <>
      {registerOptions.map((o) => (
        <button
          key={o.label}
          role="menuitem"
          type="button"
          onClick={() => { setMenuOpen(false); o.onClick() }}
          className="w-full flex items-start gap-3 rounded-lg px-2.5 py-2.5 lg:py-2 text-left hover:bg-white/5 transition"
        >
          <o.icon size={18} className="mt-0.5 flex-shrink-0" style={{ color: o.color }} aria-hidden="true" />
          <span>
            <span className="block text-sm font-semibold text-t1">{o.label}</span>
            <span className="block text-[11px] text-t2">{o.hint}</span>
          </span>
        </button>
      ))}
      <p className="px-2.5 pt-1.5 pb-1 text-[10px] text-t2 border-t border-white/[0.06] mt-1">El sueldo se confirma desde su tarjeta, y un gasto ocasional desde "Gastos ocasionales del período".</p>
    </>
  )

  return (
    <div className="flex flex-col gap-4 fade-in text-t1 lg:h-full lg:min-h-0">
      <MobileSectionBar
        label="Secciones de Mi dinero"
        anchor={sections.anchor}
        active={sections.active}
        onOpen={sections.open}
        sections={[
          { id: 'resumen', label: 'Resumen', Icon: LayoutGrid },
          { id: 'movimientos', label: 'Movimientos', Icon: List },
        ]}
      />

      {/* Title, period and view on one line: the period is the subject of everything below */}
      <header className={clsx('flex flex-col gap-3 flex-shrink-0 lg:flex-row lg:items-end lg:justify-between', sections.only('movimientos'))}>
        <div className="max-lg:hidden">
          <h1 className="font-display text-2xl font-bold text-t1">Mi dinero</h1>
          <p className="mt-1 text-sm text-t2">Lo que entró y salió en el período: a la izquierda día por día, a la derecha en el calendario.</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 flex-shrink-0 sm:flex-nowrap lg:justify-end">
          <div className="flex gap-1 p-1 basis-full justify-center sm:basis-auto sm:justify-self-start bg-s1 border border-line rounded-full text-xs lg:hidden" role="group" aria-label="Vista">
            {([['list', 'Lista', List], ['calendar', 'Calendario', CalendarDays]] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                aria-pressed={view === id}
                className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-full font-semibold transition', view === id ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}
              >
                <Icon size={13} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>

          {view !== 'config' ? (
            <div className="flex items-center justify-center gap-1.5">
              <button onClick={() => setMonth(shiftMonth(month, -1))} className="p-2 rounded-lg bg-s2 border border-white/10 hover:bg-white/10 transition" aria-label="Período anterior">
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[150px] text-center">
                <span className="block text-sm font-semibold capitalize">{monthLabel}</span>
                {bounds.period && (
                  <span className="block text-[10px] text-t2">
                    {format(bounds.start, 'd MMM', { locale: es })} al {format(new Date(bounds.end.getTime() - 86_400_000), 'd MMM', { locale: es })}
                  </span>
                )}
                {month !== salaryMonth && (
                  <button type="button" onClick={() => setMonth(null)} className="mt-1 inline-flex items-center gap-1 rounded-full border border-brand-400/40 bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-200 hover:bg-brand-500/20 transition">
                    <RotateCcw size={10} aria-hidden="true" /> Volver a hoy
                  </button>
                )}
              </span>
              <button onClick={() => setMonth(shiftMonth(month, 1))} className="p-2 rounded-lg bg-s2 border border-white/10 hover:bg-white/10 transition" aria-label="Período siguiente">
                <ChevronRight size={16} />
              </button>
            </div>
          ) : <span className="hidden sm:block" />}

          <div className="flex items-center gap-2 sm:justify-self-end">
            <button
              type="button"
              onClick={() => setView(view === 'config' ? 'list' : 'config')}
              title="Configurar gastos fijos, programados y ocasionales"
              aria-label="Configurar gastos fijos, programados y ocasionales"
              aria-pressed={view === 'config'}
              className={clsx('p-2 rounded-lg border transition', view === 'config' ? 'bg-brand-500/20 border-brand-400/60 text-brand-200' : 'bg-s2 border-white/10 text-t3 hover:bg-white/10 hover:text-white')}
            >
              <Settings size={16} />
            </button>
          </div>
        </div>

      </header>

      {!loading && <div className={clsx('flex-shrink-0 empty:hidden', sections.only('resumen'))}><SalaryPanel variant="pending" salary={salary} expenses={expenses} paymentIndex={paymentIndex} /></div>}
      {/* The period in one band: each kind is a tile that filters the list; the net closes the band */}
      <section aria-label="El período en números" className={clsx('flex-shrink-0', sections.only('resumen'))}>
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex h-[88px] flex-col justify-between rounded-2xl border border-line bg-s1 px-4 pb-3 pt-4 shadow-card">
                <Skeleton className="h-3 w-20" /><Skeleton className="h-5 w-24" />
              </div>
            ))}
            <div className="col-span-2 h-[88px] rounded-2xl opacity-60 max-sm:order-first sm:col-span-1" style={{ background: 'var(--grad-hero)' }} />
          </div>
        ) : (
          <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {summaryRows.map((r) => {
              const k = flowKind(r.kind)
              const on = kinds.length === 1 && kinds[0] === r.kind
              return (
                <li key={r.kind}>
                  <button
                    type="button"
                    onClick={() => { setKinds(on ? [] : [r.kind]); if (!on) sections.open('movimientos') }}
                    aria-pressed={on}
                    title={on ? 'Ver todos los movimientos' : `Ver solo ${r.label.toLowerCase()}`}
                    className={clsx('lift relative flex h-full w-full flex-col justify-between gap-2 overflow-hidden rounded-2xl border bg-s1 px-4 pb-3 pt-4 text-left shadow-card', on ? 'border-acc ring-2 ring-acc/40' : 'border-line hover:border-acc/50')}
                  >
                    <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: k.color }} aria-hidden="true" />
                    <span className="flex items-center gap-2 text-xs font-semibold text-t2">
                      <k.icon size={14} style={{ color: k.color }} aria-hidden="true" /> {r.label}
                    </span>
                    <span>
                      <span className={clsx('block font-display text-lg font-bold tabular-nums', r.sign === '+' ? 'text-pos' : 'text-t1')}>{r.sign}{formatCOP(r.value)}</span>
                      {r.hint && <span className="block text-[11px] font-semibold text-warn">{r.hint}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
            <li className="col-span-2 max-sm:order-first sm:col-span-1">
              <div className="flex h-full flex-col justify-between gap-2 rounded-2xl px-4 pb-3 pt-4 text-on shadow-card" style={{ background: 'var(--grad-hero)' }}>
                <span className="text-xs font-semibold text-on/85">Neto del período</span>
                <span>
                  <span className="block font-display text-2xl font-bold tabular-nums">{net < 0 ? '−' : '+'}<AnimatedNumber value={Math.abs(net)} format={formatCOP} sensitive={false} fromZero duration={900} /></span>
                  <span className="block text-[11px] text-on/80">Entró menos salió de tus cuentas</span>
                </span>
              </div>
            </li>
          </ul>
        )}
        {!loading && (cashOut > 0 || cashIn > 0) && (
          <p className="mt-2 text-[11px] text-t2">
            En efectivo (sin cuenta): {cashOut > 0 && <>salieron <span className="font-mono font-semibold text-t1">{formatCOP(cashOut)}</span></>}
            {cashOut > 0 && cashIn > 0 && ' · '}
            {cashIn > 0 && <>entraron <span className="font-mono font-semibold text-t1">{formatCOP(cashIn)}</span></>}. No se suman al neto.
          </p>
        )}
      </section>


      {view === 'config' ? (
        <div className={clsx('flex flex-col lg:flex-1 lg:min-h-0', framed, sections.only('movimientos'))}>
          <CurvedScrollContainer className="lg:flex-1 lg:min-h-0" {...scrollProps} corners="both">
            {loading ? <SkeletonList count={5} /> : (
              <div className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2 empty:hidden">
                  {outlook && <AutoManualCard projection={outlook.projection} paidAuto={paidAuto} />}
                  <PausedNotesCard expenses={expenses} onManage={() => setView('config')} />
                </div>
                {user && <FixedConfigPanel userId={user.uid} expenses={expenses} paymentIndex={paymentIndex} salary={salary} onChanged={loadFixed} onProgram={(fe) => setProgramming({ editing: fe ?? null })} />}
              </div>
            )}
          </CurvedScrollContainer>
        </div>
      ) : (
      <section aria-label="Movimientos del período" className={clsx('flex flex-col gap-3 lg:flex-1 lg:min-h-0', sections.only('movimientos'))}>
        {/* the filters act on both halves */}
        <div className="flex-shrink-0">
          {loading ? (
            <div className="flex flex-wrap gap-2" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9 w-24" />)}
            </div>
          ) : (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros">
                {family && user && others.length > 0 && (
                  <MultiSelect
                    label="Personas"
                    allLabel="Todos"
                    value={people}
                    onChange={setPeople}
                    options={[
                      { value: 'me', label: myDisplay || 'Yo', icon: <Avatar name={myDisplay || 'Yo'} photoURL={user.photoURL ?? null} size={16} /> },
                      ...others.map((u) => ({ value: u, label: family.memberNames[u] ?? 'Familiar', icon: <Avatar name={family.memberNames[u] ?? '?'} photoURL={family.memberPhotos[u] ?? null} size={16} />, count: sharedEntries.filter((e) => e.owner?.uid === u).length })),
                    ]}
                  />
                )}
                <MultiSelect
                  label="Tipo"
                  allLabel="Todos"
                  value={kinds}
                  onChange={(v) => setKinds(v as FlowKind[])}
                  options={FLOW_KINDS.map(({ id, label, color, icon: Icon }) => ({ value: id, label, icon: <Icon size={13} style={{ color }} aria-hidden="true" />, count: countOf(id) }))}
                />
                {salary.accounts.length > 0 && (
                  <MultiSelect
                    label="Cuentas"
                    allLabel="Todas"
                    value={accountFilter}
                    onChange={setAccountFilter}
                    options={salary.accounts.map((a: any) => ({ value: a.id as string, label: a.name as string, color: (a.color as string) ?? '#52b69a' }))}
                  />
                )}
                {categoryOptions.length > 0 && (
                  <MultiSelect label="Categoría" allLabel="Todas" value={categories} onChange={setCategories} options={categoryOptions} />
                )}
                <MultiSelect
                  label="Estado"
                  allLabel="Todos"
                  value={statusFilter}
                  onChange={(v) => setStatusFilter(v as StatusKey[])}
                  options={progressParts.map((p) => ({ value: p.key, label: p.label, color: p.color, count: p.count }))}
                />
                {filtering && (
                  <button type="button" onClick={clearFilters} className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-brand-300 hover:text-brand-200 transition">
                    <X size={11} aria-hidden="true" /> Quitar filtros
                  </button>
                )}
              </div>
          )}
        </div>

        {/* one period, two ways to read it: day by day on the left, the whole month at a glance on the right */}
        <div className="grid gap-4 lg:flex-1 lg:min-h-0 lg:grid-cols-2">
          {(wide || view === 'list') && (
            <div className={clsx('min-w-0 flex flex-col lg:min-h-0', framed)}>
              <div className={clsx('flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3', !occTab && 'max-lg:hidden')}>
                <div role="tablist" aria-label="Movimientos" className="flex items-center gap-2">
                  <button type="button" role="tab" aria-selected={tabNow === 'days'} onClick={() => setListTab('days')}
                    className={clsx('rounded-full px-3.5 py-1.5 font-display text-sm font-bold transition', tabNow === 'days' ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}>
                    Día por día
                  </button>
                  {occTab && (
                    // dashed amber like the occasionals themselves, with a "+": this is where they get registered
                    <button type="button" role="tab" aria-selected={tabNow === 'occasional'} onClick={() => { setListTab('occasional'); setOccSeen(true) }}
                      title="Gastos sin fecha ni valor fijo: regístralos aquí cuando pasen"
                      className={clsx('relative inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 font-display text-sm font-bold transition',
                        tabNow === 'occasional' ? 'border-solid border-warn bg-warn/20 text-warn shadow-[0_0_16px_-4px_rgb(var(--warn)/0.7)]' : 'border-dashed border-warn/70 bg-warn/10 text-warn hover:bg-warn/20')}>
                      <PlusCircle size={15} aria-hidden="true" /> Ocasionales
                      <span className={clsx('rounded-full px-1.5 font-sans text-[10px]', tabNow === 'occasional' ? 'bg-warn/30' : 'bg-warn/20')}>{occCount}</span>
                      {!occSeen && tabNow !== 'occasional' && (
                        <span className="absolute -right-1 -top-1 flex h-3 w-3" aria-hidden="true">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warn opacity-70" />
                          <span className="relative inline-flex h-3 w-3 rounded-full bg-warn" />
                        </span>
                      )}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-t3">{tabNow === 'days' ? 'Lo más reciente arriba' : 'Sin fecha ni valor fijo'}</p>
              </div>
              <CurvedScrollContainer className="lg:flex-1 lg:min-h-0" {...scrollProps} corners="both">
                {loading ? <SkeletonDays count={3} /> : tabNow === 'occasional' ? (
                  <div key="occ" className="swap-in space-y-3">
                    <p className="flex items-center gap-2 rounded-xl border border-dashed border-warn/50 bg-warn/10 px-3 py-2 text-xs text-t1">
                      <PlusCircle size={15} className="flex-shrink-0 text-warn" aria-hidden="true" />
                      Cuando pagues uno de estos, tócale <b className="text-warn">Registrar</b>: entra a la lista con su fecha y descuenta de lo reservado.
                    </p>
                    <VariableBudgetsCard salary={salary} titled={false} openBudget={openBudget} />
                  </div>
                ) : (
              <MoneyTimeline
                bounds={bounds}
                expenses={expenses}
                paymentIndex={paymentIndex}
                entries={entries}
                items={items}
                showBudgets={showBudgets}
                onSelect={(e) => (e.owner ? openShared(e) : setPayEntry(e))}
                onOpenItem={(f) => {
                  if (f.kind !== 'reminder') { setDetail(f); return }
                  const [, id, k] = f.id.split('|')
                  const r = reminders.find((x) => x.id === id)
                  if (r) setReminderSel({ reminder: r, date: k })
                }}
                periods={salary.periods}
                extras={salary.extras}
                variable={salary.variable}
                filtering={filtering}
                onClearFilter={clearFilters}
                accounts={salary.accounts}
                focusDay={focusDay}
                onVisibleDay={wide ? onVisibleDay : undefined}
              />
                )}
              </CurvedScrollContainer>
            </div>
          )}

          {(wide || view === 'calendar') && (
            <div className={clsx('min-w-0 flex flex-col lg:min-h-0', framed)}>
              {(
                <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-t1">{mode === 'period' ? 'El período en el calendario' : 'El mes completo'}</h2>
                    <p className="text-[11px] text-t3">{mode === 'period' ? 'Toca un día para verlo en la lista' : 'Arrastra un pago para cambiarle la fecha'}</p>
                  </div>
                  <div className="flex gap-1 rounded-full border border-line bg-s1 p-1 text-[11px]" role="group" aria-label="Calendario">
                    {([['period', 'Período'], ['month', 'Mes completo']] as const).map(([id, label]) => (
                      <button key={id} type="button" onClick={() => setCalMode(id)} aria-pressed={mode === id}
                        className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 font-semibold transition', mode === id ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <CurvedScrollContainer className="lg:flex-1 lg:min-h-0" {...scrollProps} corners="both">
                {loading ? <SkeletonCalendar /> : mode === 'period' ? (
                  <div key="period" className="swap-in"><PeriodCalendar
                    bounds={bounds}
                    entries={entries}
                    items={items}
                    activeDay={visibleDay}
                    onPickDay={(day) => { setListTab('days'); pickedAt.current = Date.now(); setVisibleDay(day); setFocusDay((f) => ({ day, n: (f?.n ?? 0) + 1 })); if (!wide) setView('list') }}
                  /></div>
                ) : (
                  <div key="month" className="swap-in"><FixedCalendar month={month} expenses={wantPerson('me') ? expenses : []} paymentIndex={paymentIndex} onSelect={setPayEntry} onMove={handleMove} variable={wantPerson('me') ? salary.variable : undefined} cashSpends={wantPerson('me') ? cashSpends : undefined} additional={wantPerson('me') ? calendarAdditional : undefined} onOpenSpend={setSpendDetail} onMoveSpend={handleSpendMove} shared={sharedGroups} onSelectShared={openShared} reminders={calendarReminders} periods={salary.periods} /></div>
                )}
              </CurvedScrollContainer>
            </div>
          )}
        </div>
      </section>
      )}

      <Modal open={!!chooser} onClose={() => setChooser(null)} title={chooser === 'pagar' ? '¿Qué gasto fijo vas a pagar?' : '¿Qué gasto ocasional vas a registrar?'}>
        {(() => {
          if (chooser === 'pagar') {
            const owed = rows.filter((r) => r.owed.length > 0).sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity))
            if (owed.length === 0) return <p className="py-4 text-center text-sm text-t2">No te queda ningún gasto fijo por pagar en este período.</p>
            return (
              <ul className="space-y-2">
                {owed.map((r) => {
                  const sk = entryStatusKey(r)
                  return (
                    <li key={entryKey(r)}>
                      <button type="button" onClick={() => { setChooser(null); setPayEntry(r) }}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-s1 px-3 py-2.5 text-left transition hover:border-acc/60 hover:bg-s2">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-t1">{r.fe.concept}</span>
                          <span className="block text-[11px] text-t2">{r.due ? `vence el ${format(r.due, "d 'de' MMMM", { locale: es })}` : 'sin fecha'}</span>
                        </span>
                        <span className="flex flex-shrink-0 flex-col items-end gap-1">
                          <span className="font-display text-sm font-bold tabular-nums text-t1">{formatCOP(r.total)}</span>
                          <span className={clsx('rounded-full border px-2 py-0.5 text-[10px] font-bold', STATUS_META[sk].chip)}>{STATUS_META[sk].label}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )
          }
          if (chooser === 'ocasional') {
            const list = (salary.variable?.budgets ?? []).filter((b) => b.active && !isPaused(b, month) && b.source !== 'household-debt')
            if (list.length === 0) return <p className="py-4 text-center text-sm text-t2">No tienes gastos ocasionales para registrar. Créalos desde la configuración (el engranaje).</p>
            return (
              <ul className="space-y-2">
                {list.map((b) => (
                  <li key={b.id}>
                    <button type="button" onClick={() => { setChooser(null); setView('list'); setListTab('occasional'); setOpenBudget((o) => ({ id: b.id, n: (o?.n ?? 0) + 1 })) }}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-warn/60 bg-warn/10 px-3 py-2.5 text-left transition hover:bg-warn/20">
                      <span className="truncate text-sm font-semibold text-t1">{b.concept}</span>
                      <span className="flex-shrink-0 font-mono text-xs text-t2">reservado {formatCOP(b.amount)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
          return null
        })()}
      </Modal>
      <ReminderFormModal open={!!reminderForm} onClose={() => setReminderForm(null)} editing={reminderForm?.editing ?? null} family={family} />
      <ReminderDetailModal item={reminderSel} onClose={() => setReminderSel(null)} onEdit={(r) => setReminderForm({ editing: r })} family={family} />
      <SharedFixedModal entry={sharedSel} onClose={() => setSharedSel(null)} />
      <MovementDetailModal item={detail} onClose={() => setDetail(null)} accounts={salary.accounts} />
      <FixedPaymentModal
        entry={payEntry}
        onClose={() => setPayEntry(null)}
        expenses={expenses}
        paymentIndex={paymentIndex}
        salary={salary}
        onChanged={async () => { await loadFixed(); setSharedTick((t) => t + 1) }}
        onEditScheduled={(fe) => setProgramming({ editing: fe })}
      />
      <ProgramExpenseModal
        open={!!programming}
        onClose={() => setProgramming(null)}
        userId={user?.uid ?? ''}
        editing={programming?.editing ?? null}
        accounts={salary.accounts}
        defaultAccount={salary.pickAccount()}
        paid={!!programming?.editing && [...paymentIndex.keys()].some((k) => k.startsWith(`${programming.editing.id}|`))}
        onSaved={loadFixed}
      />
      <ExpenseFormModal open={!!spendForm} onClose={() => setSpendForm(null)} editing={spendForm?.editing ?? null} salary={salary} />
      <SpendDetailModal spend={detailSpend} salary={salary} onClose={() => setSpendDetail(null)} onEdit={editSpend}
        onDelete={() => detailSpend && deleteSpend(detailSpend.id, !!detailSpend.variableBudgetId, detailSpend.familyTransfer)} />
      <IncomeFormModal open={incomeOpen} onClose={() => setIncomeOpen(false)} salary={salary} />
      {family && <FamilyTransferModal open={familyTransferOpen} onClose={() => setFamilyTransferOpen(false)} family={family} salary={salary} />}
      <AdjustmentModal open={adjustOpen} onClose={() => setAdjustOpen(false)} userId={user?.uid ?? ''} accounts={salary.accounts} onDone={() => { loadAdjustments(); salary.reloadAccounts() }} />
      <TransferModal open={transferOpen} onClose={() => setTransferOpen(false)} userId={user?.uid ?? ''} accounts={salary.accounts} onDone={() => { loadTransfers(); salary.reloadAccounts() }} />
    </div>
  )
}
