import { Modal } from '@/components/ui/Modal'
import { Avatar } from '@/components/ui/Avatar'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useLayoutEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import {
  AlertTriangle, Bell, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDashed, Clock, CornerUpRight,
  GitMerge, GripVertical, Home, Layers, Paperclip, Receipt, ShoppingBag, Zap, type LucideIcon,
} from 'lucide-react'
import { SERIES } from '@/components/dashboard/shared'
import {
  amountFor, cadenceFor, dayKey, dueDateFor, effectiveDue, fromDayKey, householdDebtDays, isAutoDebit, isPaused, monthEntries, monthKey, monthRange, moveSeriesDay, occurrencesInMonth, paymentKey, REMINDER_REPEATS, shiftMonth, formatCOP,
  type DueOverride, type HouseholdDebtRow, type MonthEntry, type VariableBudget, type VariableData,
} from '@/shared'
import { STATUS_META, entryDisplayDate, entryStatusKey, entryStatusLabel, type StatusKey } from './status'
import { moveImpact, type Dated, type Impact } from './moveImpact'
import { MoveImpactModal, type MoveKind, type Scope, type Series } from './MoveImpactModal'
import { shortCOP } from '@/components/money/PeriodCalendar'

interface Props {
  month: string
  expenses: any[]
  paymentIndex: Map<string, any>
  onSelect: (entry: MonthEntry<any>) => void
  /** target = null restores the expense's regular day for that occurrence. */
  onMove: (expense: any, occMonth: string, target: DueOverride | null, scope?: Scope) => Promise<void>
  /** Occasional expenses: their usual pay day as a reminder, and the real spends on their date. */
  variable?: VariableData
  /** Occasional spends paid in cash: they move no account, so `variable` leaves them out, but they did happen. */
  cashSpends?: VariableData['spends']
  /** Additional spends (outside every budget) of this calendar month, cash ones included. */
  additional?: AdditionalSpend[]
  /** A registered spend (additional or occasional) is opened to see its detail, or moved to another date. */
  onOpenSpend?: (id: string) => void
  onMoveSpend?: (id: string, date: Date) => Promise<void>
  /** Fixed expenses family members share with the user: drawn read only, with their face. */
  shared?: { owner: { uid: string; name: string; photo: string | null }; expenses: any[]; paymentIndex: Map<string, any> }[]
  onSelectShared?: (entry: MonthEntry<any> & { owner: { uid: string; name: string; photo: string | null } }) => void
  /** Reminders of the month (mine and shared ones): no money, a chip on their day. */
  reminders?: CalendarReminder[]
  /** Salary periods, to say when a move changes which salary covers something. */
  periods?: { start: Date; end: Date }[]
}

export interface CalendarReminder {
  key: string
  /** Day of the month shown. */
  day: number
  title: string
  done: boolean
  owner?: { name: string; photo: string | null }
  onOpen: () => void
  /** The date shown (`yyyy-MM-dd`) and whether it was moved there. */
  date: string
  moved: boolean
  /** Present when it can be moved; null puts a moved date back. */
  onMove?: (to: string | null, scope?: Scope) => Promise<void>
  /** Its dates from `start` to `end`, as they are or as they would be after moving to `to`. */
  datesIn?: (start: Date, end: Date, to?: string | null, scope?: Scope) => string[]
  /** Repeats every this many months; 0 = only once. */
  every: number
}

/** Anything on the calendar whose date can be changed. */
interface Movable {
  key: string
  title: string
  /** What the menu says is being moved, and a warning when only part of the chip moves. */
  note: string
  hint?: string
  /** Where it is drawn now; null without a day. */
  from: Date | null
  isMoved: boolean
  /** null restores its regular date. */
  move: (target: DueOverride | null, scope?: Scope) => Promise<void>
  /** What the change does, month by month; null when nothing moves. */
  impact: (target: DueOverride | null, scope?: Scope) => Impact | null
  /** Absent when it doesn't repeat. */
  series?: (target: DueOverride) => Series
  kind: MoveKind
  /** What saving it sets off right away, if anything. */
  warning?: (target: DueOverride | null) => string | undefined
}

interface MenuState {
  item: Movable
  anchorTop: number
  anchorBottom: number
  left: number
}

interface DragState {
  item: Movable
  x: number
  y: number
  over: DropTarget | null
}

type DropTarget = { kind: 'day'; day: number } | { kind: 'zone'; dir: -1 | 1 }

/** Everything that can sit on a calendar day. */
export interface AdditionalSpend { id: string; date: Date; amount: number; concept: string; notes?: string; cash: boolean; /** A transfer to a relative: linked to what they confirm, so it is only shown. */ locked?: boolean }

type DayItem =
  | { kind: 'additional'; key: string; x: AdditionalSpend }
  | { kind: 'fixed'; key: string; entry: MonthEntry<any> }
  | { kind: 'debt'; key: string; b: VariableBudget; row: HouseholdDebtRow }
  | { kind: 'reminder'; key: string; b: VariableData['budgets'][number] }
  | { kind: 'spend'; key: string; x: VariableData['spends'][number] }
  | { kind: 'shared'; key: string; entry: MonthEntry<any>; owner: { uid: string; name: string; photo: string | null } }
  | { kind: 'note'; key: string; r: CalendarReminder }

type IconType = LucideIcon

const DRAG_THRESHOLD_PX = 4
/** A cell shows every item up to this many; beyond it, it folds the rest behind "+N más". */
const CELL_FOLD_AT = 3
const CELL_FOLDED_VISIBLE = 2
const DOTS_MAX = 4

function dropTargetAt(x: number, y: number): DropTarget | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-day],[data-drop-zone]')
  if (!el) return null
  if (el.dataset.dropDay) return { kind: 'day', day: Number(el.dataset.dropDay) }
  return { kind: 'zone', dir: el.dataset.dropZone === 'prev' ? -1 : 1 }
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MENU_WIDTH = 248

const STATUS_ICON: Record<StatusKey, IconType> = {
  paid: Check,
  overdue: AlertTriangle,
  'due-soon': Clock,
  pending: CircleDashed,
  arrears: Layers,
  auto: Zap,
  crossed: GitMerge,
  upcoming: CircleDashed,
  na: CircleDashed,
}

const monthLabel = (m: string, withYear = false) => {
  const [y, mm] = m.split('-').map(Number)
  return format(new Date(y, mm - 1, 1), withYear ? 'MMMM yyyy' : 'MMM', { locale: es })
}

/** Colour key of an entry: arrears and auto-paid override the plain status. */
const entryKey = entryStatusKey

const entryAmount = (entry: MonthEntry<any>): number =>
  entry.owed.length > 0 ? entry.total : (entry.payment?.paidAmount ?? amountFor(entry.fe, entry.hostMonth))

const AMBER_DOT = '#f59e0b'

const itemDot = (item: DayItem) => (item.kind === 'fixed' || item.kind === 'shared' ? STATUS_META[entryKey(item.entry)].dot : item.kind === 'additional' ? SERIES.additional : AMBER_DOT)

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400'

export function FixedCalendar({ month, expenses, paymentIndex, onSelect, onMove, variable, cashSpends = [], additional = [], onOpenSpend, onMoveSpend, shared = [], onSelectShared, reminders = [], periods = [] }: Props) {
  const today = new Date()
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [picked, setPicked] = useState<number | null>(null) // mobile: day whose detail is open
  const justDragged = useRef(false)
  // a move that reaches other months or salaries waits here to be confirmed
  const [pending, setPending] = useState<{ item: Movable; target: DueOverride | null; impact: Impact; scope: Scope } | null>(null)
  const [moving, setMoving] = useState(false)

  /** Every change of date goes through here. */
  async function request(item: Movable, target: DueOverride | null) {
    const impact = item.impact(target)
    if (impact) setPending({ item, target, impact, scope: 'one' })
    else await item.move(target)
  }

  async function confirmMove() {
    if (!pending) return
    setMoving(true)
    try {
      await pending.item.move(pending.target, pending.scope)
      setPending(null)
    } catch { /* the page already said it couldn't be saved */ } finally {
      setMoving(false)
    }
  }

  const [y, m] = month.split('-').map(Number)
  const daysInMonth = new Date(y, m, 0).getDate()
  const leading = (new Date(y, m - 1, 1).getDay() + 6) % 7 // Monday-first

  // One entry per expense on its date; unpaid earlier months are folded into the amount.
  // What is drawn: unpaid ones on their due date; paid ones on the day they were paid, which can be in a
  // neighbouring month's bill (a payment made on the 28th for the 1st), so those are looked up there too
  function layoutOf(exps: any[], idx: Map<string, any>) {
    const entries = monthEntries(exps, month, idx, today)
    const drawn = new Map<string, MonthEntry<any>>()
    for (const e of entries) if (e.owed.length > 0 || !e.due) drawn.set(`${e.fe.id}|${e.hostMonth}`, e)
    for (const m2 of [shiftMonth(month, -1), month, shiftMonth(month, 1)]) {
      for (const e of m2 === month ? entries : monthEntries(exps, m2, idx, today)) {
        if (e.owed.length > 0) continue
        const shownOn = entryDisplayDate(e)
        if (shownOn && monthKey(shownOn) === month) drawn.set(`${e.fe.id}|${e.hostMonth}`, e)
      }
    }
    const byDay = new Map<number, MonthEntry<any>[]>()
    const noDay: MonthEntry<any>[] = []
    for (const e of drawn.values()) {
      const shownOn = entryDisplayDate(e)
      if (!shownOn) { noDay.push(e); continue }
      // an unpaid bill that is due in this month stays here; a paid one only if it was paid in this month
      if (monthKey(shownOn) !== month) continue
      const d = shownOn.getDate()
      byDay.set(d, [...(byDay.get(d) ?? []), e])
    }
    return { byDay, noDay }
  }
  const { byDay, noDay } = layoutOf(expenses, paymentIndex)
  // the month's own entries (the summary only counts the user's)
  const entries = monthEntries(expenses, month, paymentIndex, today)
  // what family members share, laid out the same way
  const sharedByDay = new Map<number, { entry: MonthEntry<any>; owner: { uid: string; name: string; photo: string | null } }[]>()
  for (const g of shared) {
    for (const [d, list] of layoutOf(g.expenses, g.paymentIndex).byDay) {
      sharedByDay.set(d, [...(sharedByDay.get(d) ?? []), ...list.map((entry) => ({ entry, owner: g.owner }))])
    }
  }

  // Occasional expenses: a reminder on the usual day (when it has one) and what was actually spent
  const reminderByDay = new Map<number, VariableData['budgets']>()
  for (const b of variable?.budgets ?? []) {
    // household-debt expenses are drawn debt by debt below
    if (!b.active || !b.paymentDay || isPaused(b, month) || b.source === 'household-debt') continue
    const day = Math.min(b.paymentDay, daysInMonth)
    reminderByDay.set(day, [...(reminderByDay.get(day) ?? []), b])
  }
  // Household-debt expenses: a chip per debt, saying its household and name
  const linkedByDay = new Map<number, { b: VariableBudget; row: HouseholdDebtRow }[]>()
  for (const b of variable?.budgets ?? []) {
    if (!b.active || b.source !== 'household-debt' || isPaused(b, month)) continue
    for (const [day, rows] of householdDebtDays(b, variable, y, m - 1)) {
      linkedByDay.set(day, [...(linkedByDay.get(day) ?? []), ...rows.map((row) => ({ b, row }))])
    }
  }
  const spendByDay = new Map<number, VariableData['spends']>()
  const cashIds = new Set(cashSpends.map((x) => x.id))
  for (const x of [...(variable?.spends ?? []), ...cashSpends]) {
    if (!x.budgetId) continue // additional spends belong to their own zone
    if (monthKey(x.date) !== month) continue
    spendByDay.set(x.date.getDate(), [...(spendByDay.get(x.date.getDate()) ?? []), x])
  }

  // an occasional expense without a usual day has no cell of its own: it goes under the grid
  const noDayBudgets = (variable?.budgets ?? []).filter((b) => b.active && !b.paymentDay && !isPaused(b, month) && b.source !== 'household-debt')

  function itemsOf(day: number): DayItem[] {
    return [
      ...(byDay.get(day) ?? []).map((entry): DayItem => ({ kind: 'fixed', key: `${entry.fe.id}|${entry.hostMonth}`, entry })),
      ...(linkedByDay.get(day) ?? []).map(({ b, row }, i): DayItem => ({ kind: 'debt', key: `${b.id}|${row.householdId}|${row.debt}|${i}`, b, row })),
      ...(reminderByDay.get(day) ?? []).map((b): DayItem => ({ kind: 'reminder', key: b.id, b })),
      ...(spendByDay.get(day) ?? []).map((x): DayItem => ({ kind: 'spend', key: x.id, x })),
      ...additional.filter((x) => monthKey(x.date) === month && x.date.getDate() === day).map((x): DayItem => ({ kind: 'additional', key: x.id, x })),
      ...reminders.filter((r) => r.day === day).map((r): DayItem => ({ kind: 'note', key: r.key, r })),
      ...(sharedByDay.get(day) ?? []).map(({ entry, owner }): DayItem => ({ kind: 'shared', key: `sh|${entry.fe.id}|${entry.hostMonth}`, entry, owner })),
    ]
  }

  /** Money still to leave the account that day: fixed payments and household debts. */
  const dayTotal = (items: DayItem[]) =>
    items.reduce((sum, it) => sum + (it.kind === 'fixed' ? entryAmount(it.entry) : it.kind === 'debt' ? it.row.amount : 0), 0)

  /** What leaves your accounts that day: fixed payments, group debts and registered spends (not a relative's). */
  const dayOut = (items: DayItem[]) =>
    items.reduce((sum, it) => sum + (it.kind === 'fixed' ? entryAmount(it.entry) : it.kind === 'debt' ? it.row.amount : it.kind === 'spend' || it.kind === 'additional' ? it.x.amount : 0), 0)

  const cells: (number | null)[] = [
    ...Array(leading).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const isThisMonth = format(today, 'yyyy-MM') === month
  const todayDay = isThisMonth ? today.getDate() : -1

  // Discreet month summary
  const monthTotal = entries.reduce((s, e) => s + entryAmount(e), 0)
  const paidEntries = entries.filter((e) => e.payment && e.owed.length === 0)
  const monthPaid = paidEntries.reduce((s, e) => s + entryAmount(e), 0)

  const pickedDay = picked !== null && picked <= daysInMonth ? picked : isThisMonth ? today.getDate() : null

  /** A paid one can't move: it is drawn on the day it was paid, not on its due date. */
  function movableFixed(entry: MonthEntry<any>): Movable | null {
    if (entry.owed.length === 0) return null
    const { fe, hostMonth, payment } = entry
    // with this month already paid, what is left to move is the oldest pending one
    const occMonth = payment ? entry.owed[0].occMonth : hostMonth
    return {
      key: `${fe.id}|${hostMonth}`,
      title: fe.concept,
      note: `Pago de ${monthLabel(occMonth, true)} · mover a:`,
      hint: entry.owed.length > 1 ? `Solo cambia la cuota de ${monthLabel(occMonth, true)}. Si la pasas a otro mes, las demás pendientes se quedan en este.` : undefined,
      from: entry.due,
      isMoved: !!fe.dueOverrides?.[occMonth],
      move: (target, scope) => onMove(fe, occMonth, target, scope),
      kind: fixedKind(fe, occMonth, entry.arrears.length > 0),
      // the bank takes an automatic debit on its date: putting it on today or before registers it at once
      warning: (target) => {
        if (!target || !isAutoDebit(fe, occMonth) || dueDateFor(target.day, target.month)! > today) return undefined
        return 'Es débito automático y la fecha nueva ya llegó: al guardar queda pagado y se descuenta de su cuenta.'
      },
      // a scheduled payment happens once
      series: fe.oneTime ? undefined : (target) => ({
        detail: `Desde ${monthLabel(occMonth, true)} se paga los días ${target.day}.`,
        // the day of the month is what repeats: a change of month can only be for this one
        blocked: target.month === occMonth ? undefined : `Para cambiar todas, elige un día de ${monthLabel(occMonth, true)}: aquí la pasas a otro mes.`,
      }),
      impact: (target, scope) => {
        const overrides = { ...(fe.dueOverrides ?? {}) }
        if (target) overrides[occMonth] = target
        else delete overrides[occMonth]
        const after = scope === 'all' && target ? { ...fe, ...moveSeriesDay(fe, occMonth, target.day) } : { ...fe, dueOverrides: overrides }
        const origin = effectiveDue(fe, occMonth)
        const to = effectiveDue(after, occMonth)
        const from = entry.due ?? origin
        if (!from || !to) return null
        const datesIn = (m: string, changed: boolean): Dated[] => occurrencesInMonth([changed ? after : fe], m)
          .filter((o) => !isPaused(fe, o.occMonth) && !(fe.startMonth && o.occMonth < fe.startMonth))
          .map((o) => {
            const paid = paymentIndex.get(paymentKey(fe.id, o.occMonth))
            return { date: o.due, amount: paid?.paidAmount ?? amountFor(fe, o.occMonth), paid: !!paid }
          })
        return moveImpact({ from, to, origin: origin ?? undefined, datesIn, periods })
      },
    }
  }

  function fixedKind(fe: any, occMonth: string, late: boolean): MoveKind {
    const every = cadenceFor(fe, occMonth)
    return {
      type: fe.oneTime ? 'scheduled' : 'fixed',
      label: fe.oneTime ? 'Gasto programado · una sola vez' : every > 1 ? `Gasto fijo · cada ${every} meses` : 'Gasto fijo · cada mes',
      traits: [
        ...(isAutoDebit(fe, occMonth) ? ['auto' as const] : []),
        ...(fe.isVariable ? ['variable' as const] : []),
        ...(fe.household ? ['group' as const] : []),
        ...(late ? ['arrears' as const] : []),
      ],
    }
  }

  function movableReminder(r: CalendarReminder): Movable | null {
    const save = r.onMove
    if (!save) return null
    return {
      key: r.key,
      title: r.title,
      note: 'Recordatorio · mover a:',
      kind: {
        type: 'reminder',
        label: r.every ? `Recordatorio · ${(REMINDER_REPEATS.find((x) => x.value === r.every)?.label ?? 'se repite').toLowerCase()}` : 'Recordatorio · una sola vez',
        traits: [],
      },
      from: fromDayKey(r.date),
      isMoved: r.moved,
      move: (target, scope) => save(target ? dayKey(dueDateFor(target.day, target.month)!) : null, scope),
      series: r.every ? (target) => ({
        detail: `${REMINDER_REPEATS.find((x) => x.value === r.every)?.label ?? 'Se repite'} a partir del ${format(dueDateFor(target.day, target.month)!, "d 'de' MMMM", { locale: es })}.`,
      }) : undefined,
      impact: (target, scope) => {
        const to = target ? dueDateFor(target.day, target.month)! : null
        const read = r.datesIn
        if (!to || !read) return null
        const datesIn = (m: string, changed: boolean): Dated[] => {
          const [yy, mm] = m.split('-').map(Number)
          return read(new Date(yy, mm - 1, 1), new Date(yy, mm, 1), changed ? dayKey(to) : undefined, scope).map((k) => ({ date: fromDayKey(k) }))
        }
        return moveImpact({ from: fromDayKey(r.date), to, datesIn })
      },
    }
  }

  function movableSpend(x: { id: string; date: Date; amount: number; concept: string }, type: 'additional' | 'occasional', label: string, cash: boolean): Movable | null {
    if (!onMoveSpend) return null
    return {
      key: `spend|${x.id}`,
      title: x.concept,
      note: `Gasto ${type === 'additional' ? 'adicional' : 'ocasional'} · mover a:`,
      kind: { type, label, traits: cash ? ['cash'] : [] },
      from: x.date,
      isMoved: false,
      move: async (target) => {
        if (target) await onMoveSpend(x.id, new Date(dueDateFor(target.day, target.month)!.setHours(12)))
      },
      warning: (target) => (target && dueDateFor(target.day, target.month)! > today ? 'Es un gasto ya hecho y la fecha nueva todavía no llega.' : undefined),
      impact: (target) => {
        const to = target ? dueDateFor(target.day, target.month)! : null
        if (!to) return null
        const datesIn = (m: string, changed: boolean): Dated[] => {
          const date = changed ? to : x.date
          return monthKey(date) === m ? [{ date, amount: x.amount }] : []
        }
        return moveImpact({ from: x.date, to, datesIn, periods })
      },
    }
  }

  function openMenu(e: React.MouseEvent<HTMLButtonElement>, item: Movable) {
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({
      item,
      anchorTop: r.top,
      anchorBottom: r.bottom,
      left: Math.max(8, Math.min(r.left, window.innerWidth - MENU_WIDTH - 8)),
    })
  }

  // Press a chip and drag it onto another day (or a month zone) to reschedule it. A press without
  // movement stays a plain click.
  function startHold(e: React.PointerEvent, item: Movable) {
    if (e.button !== 0) return
    const startX = e.clientX
    const startY = e.clientY
    let active = false

    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      document.body.style.userSelect = ''
    }
    function onMove(ev: PointerEvent) {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return
        active = true
        document.body.style.userSelect = 'none'
      }
      ev.preventDefault()
      const over = dropTargetAt(ev.clientX, ev.clientY)
      setDrag({ item, x: ev.clientX, y: ev.clientY, over })
    }
    function onUp(ev: PointerEvent) {
      const wasActive = active
      stop()
      if (!wasActive) return
      justDragged.current = true // swallow the click that follows the release
      setTimeout(() => { justDragged.current = false }, 0)
      setDrag(null)
      drop(item, dropTargetAt(ev.clientX, ev.clientY))
    }
    function onCancel() {
      stop()
      setDrag(null)
    }

    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  function drop(item: Movable, target: DropTarget | null) {
    if (!target) return
    const next: DueOverride = target.kind === 'day'
      ? { month, day: target.day }
      // month zones keep the same day of the month, in the adjacent month
      : { month: shiftMonth(month, target.dir), day: item.from?.getDate() ?? 1 }
    if (item.from && target.kind === 'day' && item.from.getDate() === next.day && format(item.from, 'yyyy-MM') === month) return
    request(item, next).catch(() => {})
  }

  function renderItem(item: DayItem, canDrag: boolean) {
    switch (item.kind) {
      case 'fixed': {
        const movable = movableFixed(item.entry)
        return (
          <FixedChip
            key={item.key}
            entry={item.entry}
            viewMonth={month}
            dense={canDrag}
            isDragging={!!movable && drag?.item.key === movable.key}
            canDrag={canDrag && !!movable}
            onOpen={() => { if (!justDragged.current) onSelect(item.entry) }}
            onPointerDown={(e) => movable && startHold(e, movable)}
            onSuppressMenu={(e) => { if (drag) e.preventDefault() }}
            onMenu={movable ? (e) => openMenu(e, movable) : undefined}
          />
        )
      }
      case 'debt': {
        const { b, row } = item
        return (
          <NoteChip
            key={item.key}
            icon={Home}
            title={`${row.household} · ${row.debt} · ${formatCOP(row.amount)} · ${row.detail} (${b.concept})`}
            label={`${row.household} · ${row.debt}`}
            amount={row.amount}
            dense={canDrag}
          />
        )
      }
      case 'reminder':
        return (
          <NoteChip
            key={item.key}
            icon={CalendarClock}
            title={`${item.b.concept} · ~${formatCOP(item.b.amount)} · ocasional · aproximado`}
            label={item.b.concept}
            amount={item.b.amount}
            dense={canDrag}
          />
        )
      case 'note': {
        const { r } = item
        const movable = movableReminder(r)
        const drags = canDrag && !!movable
        return (
          <div
            key={item.key}
            className={clsx('flex items-stretch min-w-0 w-full rounded-md overflow-hidden', r.owner ? 'family-row' : 'border border-dashed border-line hover:border-acc/50', r.done && 'opacity-60', movable && drag?.item.key === movable.key && 'opacity-40')}
          >
            <button
              type="button"
              onClick={() => { if (!justDragged.current) r.onOpen() }}
              onPointerDown={drags ? (e) => startHold(e, movable!) : undefined}
              style={drags ? { touchAction: 'none' } : undefined}
              title={`${r.title} · recordatorio${r.owner ? ` de ${r.owner.name}` : ''} · ${r.done ? 'hecho' : 'pendiente'}${r.moved ? ' · movido' : ''}${drags ? ' · arrastra para mover' : ''}`}
              className={clsx('interactive-icon flex flex-1 items-center gap-1 min-w-0 px-1.5 py-[3px] text-left', drags && 'cursor-grab active:cursor-grabbing', FOCUS, 'focus-visible:ring-inset')}
            >
              {r.owner
                ? <span className="family-ring shrink-0 !p-[1.5px]"><Avatar name={r.owner.name} photoURL={r.owner.photo} size={12} className="!ring-0" /></span>
                : (r.done ? <Check size={10} className="shrink-0 text-pos" /> : <Bell size={10} className="shrink-0 text-t3" />)}
              <span className={clsx('truncate text-[11px] font-semibold text-t1', r.done && 'line-through text-t3')}>{r.title}</span>
              {r.moved && <CornerUpRight size={10} className="shrink-0 text-t3" aria-label="Movido" />}
            </button>
            {movable && (
              <button type="button" onClick={(e) => openMenu(e, movable)} title="Mover fecha" aria-label={`Mover ${r.title}`}
                className={clsx(moveBtn(canDrag), 'text-t2')}>
                <ChevronDown size={11} />
              </button>
            )}
          </div>
        )
      }
      case 'shared':
        return <SharedChip key={item.key} entry={item.entry} owner={item.owner} dense={canDrag} onOpen={() => onSelectShared?.({ ...item.entry, owner: item.owner })} />
      case 'additional':
      case 'spend': {
        const additionalOne = item.kind === 'additional'
        const cash = item.kind === 'additional' ? item.x.cash : cashIds.has(item.x.id)
        // an abono to a group comes from the household, and a transfer is tied to the relative: their date is fixed
        const abono = item.kind === 'spend' && item.x.id.startsWith('abono|')
        const fixedInPlace = item.kind === 'additional' ? !!item.x.locked : item.x.id.startsWith('abono|')
        const budget = item.kind === 'spend' ? variable?.budgets.find((b) => b.id === item.x.budgetId)?.concept : undefined
        const movable = fixedInPlace ? null : movableSpend(item.x, additionalOne ? 'additional' : 'occasional', additionalOne ? 'Gasto adicional · registrado' : `Gasto ocasional${budget ? ` · ${budget}` : ' registrado'}`, cash)
        const drags = canDrag && !!movable
        return (
          <SpendChip
            key={item.key}
            icon={additionalOne ? ShoppingBag : Receipt}
            accent={additionalOne ? 'orange' : 'amber'}
            concept={item.x.concept}
            amount={item.x.amount}
            cash={cash}
            dense={canDrag}
            title={`${item.x.concept} · −${formatCOP(item.x.amount)} · gasto ${additionalOne ? 'adicional' : 'ocasional'}${cash ? ' · en efectivo' : ''}${item.x.notes ? ` · ${item.x.notes}` : ''}${drags ? ' · arrastra para mover' : ''}`}
            isDragging={!!movable && drag?.item.key === movable.key}
            canDrag={drags}
            onOpen={abono || !onOpenSpend ? undefined : () => { if (!justDragged.current) onOpenSpend(item.x.id) }}
            onPointerDown={(e) => movable && startHold(e, movable)}
            onSuppressMenu={(e) => { if (drag) e.preventDefault() }}
            onMenu={movable ? (e) => openMenu(e, movable) : undefined}
          />
        )
      }
    }
  }

  function toggleExpanded(day: number) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (!next.delete(day)) next.add(day)
      return next
    })
  }

  const pickedItems = pickedDay !== null ? itemsOf(pickedDay) : []
  const pickedDate = pickedDay !== null ? new Date(y, m - 1, pickedDay) : null

  return (
    <div className="space-y-3">
      {/* The month at a glance: what the fixed expenses add up to, what is paid and what is left, with the progress */}
      {entries.length > 0 && (
        <div className="grid gap-3 rounded-2xl border border-line bg-s1 p-3 shadow-card sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-6 sm:px-4">
          <dl className="flex gap-5">
            <div><dt className="text-[11px] text-t3">Fijos del mes</dt><dd className="font-sans text-sm font-bold tabular-nums text-t1">{formatCOP(monthTotal)}</dd></div>
            <div><dt className="text-[11px] text-t3">Pagado</dt><dd className="font-sans text-sm font-bold tabular-nums text-pos">{formatCOP(monthPaid)}</dd></div>
            <div><dt className="text-[11px] text-t3">Falta</dt><dd className={clsx('font-sans text-sm font-bold tabular-nums', monthTotal - monthPaid > 0 ? 'text-warn' : 'text-t3')}>{formatCOP(Math.max(0, monthTotal - monthPaid))}</dd></div>
          </dl>
          <div>
            <div className="flex items-baseline justify-between text-[11px] text-t3">
              <span><b className="text-t1">{paidEntries.length} de {entries.length}</b> fijos pagados</span>
              <span className="tabular-nums">{monthTotal ? Math.round((monthPaid / monthTotal) * 100) : 0} %</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-s3">
              <span className="grow-x block h-full rounded-full bg-pos" style={{ width: `${monthTotal ? Math.min(100, (monthPaid / monthTotal) * 100) : 0}%` }} />
            </div>
          </div>
        </div>
      )}

      {drag && (
        <div className="grid grid-cols-2 gap-2">
          {([-1, 1] as const).map((dir) => {
            const hot = drag.over?.kind === 'zone' && drag.over.dir === dir
            const Arrow = dir === -1 ? ChevronLeft : ChevronRight
            return (
              <div
                key={dir}
                data-drop-zone={dir === -1 ? 'prev' : 'next'}
                className={clsx(
                  'flex items-center gap-2 py-3 px-3 text-xs font-semibold rounded-xl border-2 border-dashed transition-all duration-150 capitalize',
                  dir === -1 ? 'justify-start' : 'flex-row-reverse justify-start',
                  hot
                    ? 'border-acc bg-acc/15 text-acc-fg scale-[1.02] shadow-[0_0_24px_-6px_rgb(var(--acc)/0.6)]'
                    : 'border-line bg-s1 text-t2 animate-pulse',
                )}
              >
                <Arrow size={16} className={hot ? 'text-acc-fg' : 'text-t2'} />
                <span className="truncate">{monthLabel(shiftMonth(month, dir), true)}</span>
              </div>
            )
          })}
        </div>
      )}

      {/* the month, week by week: every day the same height (so the whole month fits), one line per payment and the
          week's total at the end, read like "Período" */}
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-t3 sm:grid-cols-[repeat(7,minmax(0,1fr))_4.75rem] sm:gap-1.5">
        {WEEKDAYS.map((d, i) => <span key={d} className={clsx(i >= 5 && 'text-hot-fg')}>{d}</span>)}
        <span className="max-sm:hidden">Semana</span>
      </div>
      <div className="flex flex-col gap-1 sm:gap-1.5">
        {Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7)).map((week, w) => {
          const weekOut = week.reduce<number>((sum, day) => sum + (day !== null ? dayOut(itemsOf(day)) : 0), 0)
          return (
            <div key={w} className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(7,minmax(0,1fr))_4.75rem] sm:gap-1.5">
              {week.map((day, di) => {
                const i = w * 7 + di
                if (day === null) return <span key={i} className="rounded-xl border border-dashed border-line/60 opacity-40" aria-hidden="true" />
                const isToday = day === todayDay
                const weekend = di >= 5
                const over = drag && drag.over?.kind === 'day' && drag.over.day === day
                const items = itemsOf(day)
                const folds = items.length > CELL_FOLD_AT
                const open = expanded.has(day)
                const shown = folds && !open ? items.slice(0, CELL_FOLDED_VISIBLE) : items
                const out = dayOut(items)
                const isPicked = day === pickedDay
                return (
                  <div
                    key={i}
                    data-drop-day={day}
                    className={clsx(
                      'relative flex min-w-0 flex-col gap-1 rounded-lg border p-1 transition sm:rounded-xl sm:p-1.5',
                      open ? 'sm:min-h-[96px]' : 'h-[58px] sm:h-[96px]',
                      isToday ? 'border-acc bg-acc/[0.07] shadow-[0_0_0_1px_rgb(var(--acc))]' : 'border-line',
                      !isToday && (weekend ? 'bg-s2/60' : 'bg-s1'),
                      drag && !over && 'opacity-90',
                      isPicked && !isToday && 'max-sm:ring-2 max-sm:ring-acc',
                      over && 'z-10 border-acc bg-acc/15 ring-2 ring-acc',
                    )}
                  >
                    {/* phone: the number, the dots and the day's amount; tapping it opens the day below */}
                    <button type="button" onClick={() => setPicked(day)} aria-label={`Ver detalle del día ${day}`}
                      className={clsx('flex h-full w-full flex-col items-start gap-0.5 rounded-md sm:hidden', FOCUS)}>
                      <DayNumber day={day} isToday={isToday} weekend={weekend} />
                      <span className="flex min-h-[6px] flex-wrap gap-[3px]">
                        {items.slice(0, DOTS_MAX).map((it) => <span key={it.key} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: itemDot(it) }} />)}
                        {items.length > DOTS_MAX && <span className="text-[8px] font-bold leading-[6px] text-t3">+{items.length - DOTS_MAX}</span>}
                      </span>
                      {out > 0 && <span className="mt-auto text-[10px] font-bold tabular-nums text-t1">{shortCOP(out)}</span>}
                    </button>

                    <div className="hidden items-center justify-between gap-1 sm:flex">
                      <DayNumber day={day} isToday={isToday} weekend={weekend} />
                      {out > 0 && <span className="truncate text-[11px] font-bold tabular-nums text-t2" title={`Sale ese día: ${formatCOP(out)}`}>−{shortCOP(out)}</span>}
                    </div>
                    <div className="hidden min-w-0 flex-col gap-[3px] sm:flex">
                      {shown.map((it) => renderItem(it, true))}
                      {folds && (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(day)}
                          aria-expanded={open}
                          aria-label={open ? `Ocultar gastos del día ${day}` : `Ver ${items.length - CELL_FOLDED_VISIBLE} gastos más del día ${day}`}
                          className={clsx('w-full rounded-md bg-s2 py-[2px] text-[10px] font-bold text-acc-fg transition hover:bg-acc/15', FOCUS)}
                        >
                          {open ? 'Ver menos' : `+${items.length - CELL_FOLDED_VISIBLE} más`}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
              <span className="flex flex-col items-end justify-center rounded-xl bg-s2 px-1.5 text-right max-sm:hidden">
                <span className="whitespace-nowrap font-sans text-[12px] font-bold tabular-nums text-t1">{weekOut ? `−${shortCOP(weekOut)}` : '—'}</span>
                <span className="text-[10px] text-t3">semana</span>
              </span>
            </div>
          )
        })}
      </div>

      {/* Mobile: detail of the tapped day */}
      <div className="sm:hidden">
        {pickedDate ? (
          <div className="space-y-2 rounded-2xl border border-line bg-s1 p-3 shadow-card">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-semibold text-t1 first-letter:uppercase">{format(pickedDate, "EEEE d 'de' MMMM", { locale: es })}</p>
              {dayTotal(pickedItems) > 0 && (
                <span className="text-[11px] font-bold tabular-nums text-t2">{formatCOP(dayTotal(pickedItems))}</span>
              )}
            </div>
            {pickedItems.length > 0
              ? <div className="flex flex-col gap-1.5">{pickedItems.map((it) => renderItem(it, false))}</div>
              : <p className="text-[11px] text-t2">Sin gastos este día.</p>}
            <p className="text-[10px] text-t2">Para cambiar la fecha usa el botón <ChevronDown size={10} className="inline -mt-0.5" /> de cada pendiente.</p>
          </div>
        ) : (
          <p className="px-1 text-[11px] text-t2">Toca un día para ver su detalle.</p>
        )}
      </div>

      {(noDay.length > 0 || noDayBudgets.length > 0) && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-t3">Sin día de pago definido</p>
          <div className="grid gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
            {noDay.map((entry) => renderItem({ kind: 'fixed', key: `${entry.fe.id}|${entry.hostMonth}`, entry }, true))}
            {noDayBudgets.map((b) => renderItem({ kind: 'reminder', key: b.id, b }, true))}
          </div>
        </div>
      )}

      <Legend />

      {drag && (
        <div
          className="fixed z-50 pointer-events-none flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-acc text-on text-[11px] font-semibold shadow-2xl rotate-[-2deg]"
          style={{ left: drag.x + 12, top: drag.y + 12 }}
        >
          <GripVertical size={12} className="opacity-70" />
          {drag.item.title}
        </div>
      )}

      {menu && (
        <MoveMenu
          key={menu.item.key}
          state={menu}
          viewMonth={month}
          onClose={() => setMenu(null)}
          onRequest={request}
        />
      )}

      {pending && (
        <MoveImpactModal
          key={`confirm|${pending.item.key}`}
          title={pending.item.title}
          kind={pending.item.kind}
          warning={pending.item.warning?.(pending.target)}
          impact={pending.impact}
          saving={moving}
          series={pending.target ? pending.item.series?.(pending.target) : undefined}
          scope={pending.scope}
          onScope={(scope) => setPending({ ...pending, scope, impact: pending.item.impact(pending.target, scope) ?? pending.impact })}
          onCancel={() => setPending(null)}
          onConfirm={confirmMove}
        />
      )}
    </div>
  )
}

function DayNumber({ day, isToday, weekend }: { day: number; isToday: boolean; weekend: boolean }) {
  return (
    <span
      className={clsx('rounded-full font-display text-[12px] font-bold leading-none sm:text-[13px]', isToday ? 'px-1.5 py-1 text-on' : clsx('py-0.5', weekend ? 'text-hot-fg' : 'text-t1'))}
      style={isToday ? { background: 'var(--grad-hero)' } : undefined}
      aria-label={isToday ? `Hoy, día ${day}` : undefined}
    >
      {day}
    </span>
  )
}

/** The move-date arrow of a line: only on hover in the month grid (it would eat the name), always in the day's list. */
const moveBtn = (dense: boolean) => clsx(
  'shrink-0 items-center px-1 opacity-70 transition hover:bg-white/10 hover:opacity-100', FOCUS, 'focus-visible:ring-inset',
  dense ? 'hidden group-hover:flex group-focus-within:flex' : 'flex border-l border-current/20 px-1.5',
)

/** A fixed expense in one line: its state's colour, icon, name and amount (short in the grid). Arrow: move its date. */
function FixedChip({ entry, viewMonth, dense, isDragging, canDrag, onOpen, onPointerDown, onSuppressMenu, onMenu }: {
  entry: MonthEntry<any>
  viewMonth: string
  /** In the month grid: short amount, the arrow only on hover. */
  dense: boolean
  isDragging: boolean
  canDrag: boolean
  onOpen: () => void
  onPointerDown: (e: React.PointerEvent) => void
  onSuppressMenu: (e: React.MouseEvent) => void
  /** Absent when its date can't be changed (already paid). */
  onMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void
}) {
  const { fe, hostMonth: occMonth, status, payment, arrears } = entry
  const hasArrears = arrears.length > 0
  const key = entryKey(entry)
  const meta = STATUS_META[key]
  const Icon = STATUS_ICON[key]
  const value = entryAmount(entry)
  const moved = !!fe.dueOverrides?.[occMonth]
  const autoPending = !payment && isAutoDebit(fe, occMonth)
  const fromOther = !hasArrears && occMonth !== viewMonth
  return (
    <div className={clsx('group relative flex min-w-0 items-stretch overflow-hidden rounded-md border transition', meta.chip, meta.hover, isDragging && 'opacity-40')}>
      <span className="w-[3px] shrink-0" style={{ backgroundColor: meta.dot }} aria-hidden />
      <button
        type="button"
        onClick={onOpen}
        onPointerDown={canDrag ? onPointerDown : undefined}
        onContextMenu={onSuppressMenu}
        style={canDrag ? { touchAction: 'none' } : undefined}
        title={`${fe.concept} · ${hasArrears ? 'total a pagar ' : ''}${formatCOP(value)} · ${hasArrears ? `atrasado (+${arrears.length})` : key === 'crossed' ? entryStatusLabel(entry) : STATUS_META[status].label}${fromOther ? ` · de ${monthLabel(occMonth)}` : ''}${autoPending ? ' · automático' : ''}${moved ? ' · movido' : ''}${(payment as any)?.attachmentId ? ' · con comprobante' : ''}${canDrag ? ' · arrastra para mover' : ''}`}
        className={clsx('flex min-w-0 flex-1 items-center gap-1 py-[3px] pl-1.5 pr-1 text-left leading-tight transition hover:brightness-110', canDrag && 'cursor-grab active:cursor-grabbing', FOCUS, 'focus-visible:ring-inset')}
      >
        <Icon size={10} strokeWidth={2.5} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{fe.concept}</span>
        {(autoPending || moved || hasArrears) && !dense && (
          <span className="flex shrink-0 items-center gap-0.5 opacity-80">
            {autoPending && <Zap size={10} aria-label="Automático" />}
            {moved && <CornerUpRight size={10} aria-label="Movido" />}
            {hasArrears && <span className="text-[10px] font-bold">+{arrears.length}</span>}
          </span>
        )}
        {!dense && <span className="shrink-0 text-[10px] font-bold tabular-nums">{formatCOP(value)}</span>}
      </button>
      {onMenu && <button type="button" onClick={onMenu} title="Mover fecha" aria-label={`Mover ${fe.concept}`} className={moveBtn(dense)}><ChevronDown size={11} /></button>}
    </div>
  )
}

/** A registered spend, in one line like a payment, in the colour and icon of its kind. */
function SpendChip({ icon: Icon, accent, concept, amount, cash, dense, title, isDragging, canDrag, onOpen, onPointerDown, onSuppressMenu, onMenu }: {
  icon: IconType
  accent: 'orange' | 'amber'
  concept: string
  amount: number
  cash: boolean
  dense: boolean
  title: string
  isDragging: boolean
  canDrag: boolean
  /** Absent when it can't be corrected from here. */
  onOpen?: () => void
  onPointerDown: (e: React.PointerEvent) => void
  onSuppressMenu: (e: React.MouseEvent) => void
  onMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void
}) {
  const c = accent === 'orange'
    ? { chip: 'border-hot/40 bg-hot/10 text-hot-fg', bar: 'rgb(var(--hot))' }
    : { chip: 'border-warn/40 bg-warn/10 text-warn', bar: 'rgb(var(--warn))' }
  return (
    <div className={clsx('group relative flex min-w-0 items-stretch overflow-hidden rounded-md border transition', c.chip, isDragging && 'opacity-40')}>
      <span className="w-[3px] shrink-0" style={{ backgroundColor: c.bar }} aria-hidden />
      <button
        type="button"
        onClick={onOpen}
        onPointerDown={canDrag ? onPointerDown : undefined}
        onContextMenu={onSuppressMenu}
        style={canDrag ? { touchAction: 'none' } : undefined}
        title={title}
        className={clsx('flex min-w-0 flex-1 items-center gap-1 py-[3px] pl-1.5 pr-1 text-left leading-tight transition', onOpen ? 'hover:brightness-110' : 'cursor-default', canDrag && 'cursor-grab active:cursor-grabbing', FOCUS, 'focus-visible:ring-inset')}
      >
        <Icon size={10} strokeWidth={2.5} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{concept}</span>
        {!dense && <span className="shrink-0 text-[10px] font-bold tabular-nums">−{formatCOP(amount)}{cash ? ' · efectivo' : ''}</span>}
      </button>
      {onMenu && <button type="button" onClick={onMenu} title="Mover fecha" aria-label={`Mover ${concept}`} className={moveBtn(dense)}><ChevronDown size={11} /></button>}
    </div>
  )
}

/** A family member's shared fixed expense: the family look, their face and the amount; read only (no drag, no move). */
function SharedChip({ entry, owner, dense, onOpen }: { entry: MonthEntry<any>; owner: { name: string; photo: string | null }; dense: boolean; onOpen: () => void }) {
  const meta = STATUS_META[entryKey(entry)]
  const value = entryAmount(entry)
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${entry.fe.concept} · de ${owner.name} · ${formatCOP(value)} · ${meta.label}`}
      className={clsx('family-row interactive-icon flex w-full min-w-0 items-stretch overflow-hidden rounded-md text-left', FOCUS)}
    >
      <span className="w-[3px] shrink-0" style={{ backgroundColor: meta.dot }} aria-hidden />
      <span className="flex min-w-0 flex-1 items-center gap-1 py-[3px] pl-1.5 pr-1 leading-tight">
        <span className="family-ring shrink-0 !p-[1.5px]"><Avatar name={owner.name} photoURL={owner.photo} size={11} className="!ring-0" /></span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-t1">{entry.fe.concept}</span>
        {!dense && <span className="shrink-0 text-[10px] font-bold tabular-nums text-t1">{formatCOP(value)}</span>}
      </span>
    </button>
  )
}

/** Occasional estimates and group debts: informative only (dashed amber), in one line. */
function NoteChip({ icon: Icon, title, label, amount, dense }: {
  icon: IconType
  title: string
  label: string
  amount: number
  dense: boolean
}) {
  return (
    <div title={title} className="flex min-w-0 items-stretch overflow-hidden rounded-md border border-dashed border-warn/50 text-warn">
      <span className="flex min-w-0 flex-1 items-center gap-1 px-1.5 py-[3px] leading-tight">
        <Icon size={10} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{label}</span>
        {!dense && <span className="shrink-0 text-[10px] font-bold tabular-nums opacity-90">~{formatCOP(amount)}</span>}
      </span>
    </div>
  )
}

function Legend() {
  const states = ['paid', 'auto', 'crossed', 'due-soon', 'pending', 'overdue', 'arrears', 'upcoming'] as const
  const pill = 'inline-flex items-center gap-1.5 rounded-full border border-line bg-s1 px-2 py-0.5'
  return (
    <details className="group text-[11px] text-t2">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-t3 hover:text-t1">
        <ChevronRight size={13} className="transition group-open:rotate-90" aria-hidden="true" />
        Qué significa cada color · <span className="font-normal">arrastra un pago a otro día para cambiarle la fecha</span>
      </summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {states.map((s) => (
            <span key={s} className={pill}><span className="h-2 w-2 rounded-full" style={{ backgroundColor: STATUS_META[s].dot }} />{STATUS_META[s].label}</span>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={pill}><CornerUpRight size={10} /> Movido</span>
          <span className={pill}><Zap size={10} /> Débito automático</span>
          <span className={clsx(pill, 'border-dashed border-warn/50 text-warn')}><CalendarClock size={10} /> Ocasional (aproximado)</span>
          <span className={clsx(pill, 'border-warn/40 bg-warn/10 text-warn')}><Receipt size={10} /> Gasto ocasional</span>
          <span className={clsx(pill, 'border-hot/40 bg-hot/10 text-hot-fg')}><ShoppingBag size={10} /> Gasto adicional</span>
          <span className={clsx(pill, 'border-dashed border-warn/50 text-warn')}><Home size={10} /> Deuda de grupo</span>
          <span className={clsx(pill, 'family-row text-t1')}>Compartido por tu familia</span>
        </div>
        <p className="flex items-center gap-1.5">
          <GripVertical size={12} className="hidden sm:block" />
          <span className="hidden sm:inline">Arrastra un pago o gasto a otro día, o pasa el mouse y usa</span>
          <span className="sm:hidden">En el detalle del día usa</span>
          <ChevronDown size={11} className="inline" />
          <span>para cambiar su fecha.</span>
        </p>
      </div>
    </details>
  )
}

function MoveMenu({ state, viewMonth, onClose, onRequest }: {
  state: MenuState
  viewMonth: string
  onClose: () => void
  onRequest: (item: Movable, target: DueOverride | null) => Promise<void>
}) {
  const { item } = state
  // it proposes where the chip is now, so changing only the day moves what is being looked at
  const [targetMonth, setTargetMonth] = useState(item.from ? format(item.from, 'yyyy-MM') : viewMonth)
  const [day, setDay] = useState(item.from?.getDate() ?? 1)
  const [busy, setBusy] = useState(false)
  const isMobile = useIsMobile()

  const monthOptions = monthRange(shiftMonth(viewMonth, -2), shiftMonth(viewMonth, 6))
  if (!monthOptions.includes(targetMonth)) monthOptions.push(targetMonth)
  const [ty, tm] = targetMonth.split('-').map(Number)
  const daysInTarget = new Date(ty, tm, 0).getDate()
  const safeDay = Math.min(day, daysInTarget)
  const isMoved = item.isMoved

  // below the chip, or above it when it would fall off the screen
  const panel = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(state.anchorBottom + 4)
  useLayoutEffect(() => {
    const height = panel.current?.offsetHeight
    if (!height) return
    const below = state.anchorBottom + 4
    setTop(below + height <= window.innerHeight - 8 ? below : Math.max(8, state.anchorTop - height - 4))
  }, [state])

  async function run(target: DueOverride | null) {
    setBusy(true)
    try {
      await onRequest(item, target)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const selectCls = 'w-full bg-s2 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-brand-400'

  const content = (
    <>
        <div>
          <p className="text-xs font-semibold text-t1 truncate">{item.title}</p>
          <p className="text-[10px] text-t2">{item.note}</p>
          {item.hint && <p className="mt-1 text-[10px] text-amber-200">{item.hint}</p>}
        </div>

        <div className="grid grid-cols-[1fr_72px] gap-2">
          <label className="space-y-1">
            <span className="text-[10px] text-t2">Mes</span>
            <select className={selectCls} value={targetMonth} onChange={(e) => setTargetMonth(e.target.value)}>
              {monthOptions.map((mo) => (
                <option key={mo} value={mo}>{monthLabel(mo, true)}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-t2">Día</span>
            <select className={selectCls} value={safeDay} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: daysInTarget }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex gap-2">
          {isMoved && (
            <button
              disabled={busy}
              onClick={() => run(null)}
              className="flex-1 text-[11px] font-semibold px-2 py-1.5 rounded-lg bg-s2 border border-white/10 text-t3 hover:bg-white/10 transition disabled:opacity-50"
            >
              Restablecer
            </button>
          )}
          <button
            disabled={busy}
            onClick={() => run({ month: targetMonth, day: safeDay })}
            className="flex-1 text-[11px] font-semibold px-2 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-on border border-brand-400/40 transition disabled:opacity-50"
          >
            {busy ? 'Moviendo…' : 'Mover'}
          </button>
        </div>
    </>
  )

  // Phones: a bottom sheet like every other dialog; wide screens keep the small popover beside the day
  if (isMobile) {
    return (
      <Modal open onClose={onClose} title="Mover fecha">
        <div className="space-y-3">{content}</div>
      </Modal>
    )
  }

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        className="fixed z-50 p-3 space-y-3 bg-s1 border border-white/15 rounded-xl shadow-2xl"
        style={{ top, left: state.left, width: MENU_WIDTH }}
      >
        {content}
      </div>
    </>
  )
}
