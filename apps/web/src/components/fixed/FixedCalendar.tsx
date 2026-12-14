import { Modal } from '@/components/ui/Modal'
import { Avatar } from '@/components/ui/Avatar'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useLayoutEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import {
  AlertTriangle, Bell, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDashed, Clock, CornerUpRight,
  GripVertical, Home, Layers, Paperclip, Receipt, ShoppingBag, Zap, type LucideIcon,
} from 'lucide-react'
import { SERIES } from '@/components/dashboard/shared'
import {
  amountFor, cadenceFor, dayKey, dueDateFor, effectiveDue, fromDayKey, householdDebtDays, isAutoDebit, isPaused, monthEntries, monthKey, monthRange, moveSeriesDay, occurrencesInMonth, paymentKey, REMINDER_REPEATS, shiftMonth, formatCOP,
  type DueOverride, type HouseholdDebtRow, type MonthEntry, type VariableBudget, type VariableData,
} from '@/shared'
import { STATUS_META, entryDisplayDate, entryStatusKey, type StatusKey } from './status'
import { moveImpact, type Dated, type Impact } from './moveImpact'
import { MoveImpactModal, type MoveKind, type Scope, type Series } from './MoveImpactModal'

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
            title={`${row.household} · ${row.debt} · ${row.detail} (${b.concept})`}
            label={`${row.household} · ${row.debt}`}
            sub={`${formatCOP(row.amount)} · ${row.detail === 'fecha acordada' ? 'acordada' : 'día de pago'}`}
          />
        )
      }
      case 'reminder':
        return (
          <NoteChip
            key={item.key}
            icon={CalendarClock}
            title={`${item.b.concept} · ocasional · aproximado`}
            label={item.b.concept}
            sub={`~${formatCOP(item.b.amount)} · ocasional`}
          />
        )
      case 'note': {
        const { r } = item
        const movable = movableReminder(r)
        const drags = canDrag && !!movable
        return (
          <div
            key={item.key}
            className={clsx('flex items-stretch min-w-0 w-full rounded-md overflow-hidden', r.owner ? 'family-row' : 'border border-dashed border-slate-300/40 hover:border-slate-200/80', r.done && 'opacity-60', movable && drag?.item.key === movable.key && 'opacity-40')}
          >
            <button
              type="button"
              onClick={() => { if (!justDragged.current) r.onOpen() }}
              onPointerDown={drags ? (e) => startHold(e, movable!) : undefined}
              style={drags ? { touchAction: 'none' } : undefined}
              title={`${r.title} · recordatorio${r.owner ? ` de ${r.owner.name}` : ''} · ${r.done ? 'hecho' : 'pendiente'}${r.moved ? ' · movido' : ''}${drags ? ' · arrastra para mover' : ''}`}
              className={clsx('interactive-icon flex flex-1 items-center gap-1 min-w-0 px-1.5 py-1 text-left', drags && 'cursor-grab active:cursor-grabbing', FOCUS, 'focus-visible:ring-inset')}
            >
              {r.owner
                ? <span className="family-ring shrink-0 !p-[1.5px]"><Avatar name={r.owner.name} photoURL={r.owner.photo} size={12} className="!ring-0" /></span>
                : (r.done ? <Check size={11} className="shrink-0 text-brand-300" /> : <Bell size={11} className="shrink-0 text-slate-300" />)}
              <span className={clsx('truncate text-[11px] font-semibold text-slate-200', r.done && 'line-through')}>{r.title}</span>
              {r.moved && <CornerUpRight size={10} className="shrink-0 text-slate-300" aria-label="Movido" />}
            </button>
            {movable && (
              <button type="button" onClick={(e) => openMenu(e, movable)} title="Mover fecha" aria-label={`Mover ${r.title}`}
                className={clsx('px-1.5 border-l border-slate-300/20 text-slate-200 opacity-70 hover:opacity-100 hover:bg-white/10 transition', FOCUS, 'focus-visible:ring-inset')}>
                <ChevronDown size={12} />
              </button>
            )}
          </div>
        )
      }
      case 'shared':
        return <SharedChip key={item.key} entry={item.entry} owner={item.owner} onOpen={() => onSelectShared?.({ ...item.entry, owner: item.owner })} />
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
            amount={`−${formatCOP(item.x.amount)}${cash ? ' · efectivo' : ''}`}
            title={`${item.x.concept} · gasto ${additionalOne ? 'adicional' : 'ocasional'}${cash ? ' · en efectivo' : ''}${item.x.notes ? ` · ${item.x.notes}` : ''}${drags ? ' · arrastra para mover' : ''}`}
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
      {/* Month summary (kept light: the full progress lives elsewhere on the screen) */}
      {entries.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[11px] text-[#d3dde3]">
          <span className="font-pixel uppercase tracking-widest text-[9px] text-[#cfd9e0]">Resumen del mes</span>
          <span>Total <b className="font-mono font-semibold text-[#f3f5f6]">{formatCOP(monthTotal)}</b></span>
          <span>Pagado <b className="font-mono font-semibold text-brand-300">{formatCOP(monthPaid)}</b></span>
          <span className="text-[#cfd9e0]">{paidEntries.length}/{entries.length} gastos</span>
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
                    ? 'border-brand-400 bg-brand-500/25 text-white scale-[1.02] shadow-[0_0_24px_-4px_rgba(82,182,154,0.55)]'
                    : 'border-white/20 bg-white/[0.02] text-[#d3dde3] animate-pulse',
                )}
              >
                <Arrow size={16} className={hot ? 'text-brand-300' : 'text-[#cfd9e0]'} />
                <span className="truncate">{monthLabel(shiftMonth(month, dir), true)}</span>
              </div>
            )
          })}
        </div>
      )}

      <div className="bg-[#181c36] border border-white/10 notch-sm overflow-hidden">
        <div className="grid grid-cols-7 border-b border-white/10 bg-[#1f2445]">
          {WEEKDAYS.map((d, i) => (
            <div
              key={d}
              className={clsx(
                'py-2 text-center font-pixel text-[9px] sm:text-[10px] uppercase tracking-[0.18em]',
                i >= 5 ? 'text-brand-300/60' : 'text-[#cfd9e0]',
              )}
            >
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((day, i) => {
            const isToday = day === todayDay
            const weekend = i % 7 >= 5
            const over = drag && day !== null && drag.over?.kind === 'day' && drag.over.day === day
            const items = day !== null ? itemsOf(day) : []
            const folds = items.length > CELL_FOLD_AT
            const open = day !== null && expanded.has(day)
            const shown = folds && !open ? items.slice(0, CELL_FOLDED_VISIBLE) : items
            const total = dayTotal(items)
            const priced = items.filter((it) => it.kind === 'fixed' || it.kind === 'debt').length
            const isPicked = day !== null && day === pickedDay
            return (
              <div
                key={i}
                data-drop-day={day ?? undefined}
                className={clsx(
                  'relative flex flex-col gap-1 min-w-0 min-h-[64px] sm:min-h-[116px] p-1 sm:p-1.5 border-b border-r border-white/[0.06] transition-all duration-150',
                  day === null && 'bg-black/25',
                  day !== null && weekend && 'bg-white/[0.02]',
                  day !== null && drag && !over && 'bg-white/[0.025]',
                  isToday && 'bg-brand-500/[0.08] ring-1 ring-inset ring-brand-400/50 shadow-[inset_0_0_22px_-8px_rgba(82,182,154,0.55)]',
                  isPicked && !isToday && 'bg-white/[0.05] sm:bg-transparent',
                  over && 'z-10 bg-brand-500/25 ring-2 ring-inset ring-brand-400 shadow-[0_0_22px_-2px_rgba(82,182,154,0.6)]',
                )}
              >
                {day !== null && (
                  <>
                    {/* Day number (tap target on mobile) */}
                    <button
                      type="button"
                      onClick={() => setPicked(day)}
                      aria-label={`Ver detalle del día ${day}`}
                      className={clsx('sm:hidden flex flex-col items-center gap-1 w-full rounded-md py-0.5', FOCUS)}
                    >
                      <DayNumber day={day} isToday={isToday} weekend={weekend} />
                      <span className="flex flex-wrap justify-center gap-[3px] min-h-[8px]">
                        {items.slice(0, DOTS_MAX).map((it) => (
                          <span key={it.key} className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: itemDot(it) }} />
                        ))}
                        {items.length > DOTS_MAX && (
                          <span className="text-[8px] leading-[6px] font-mono text-[#d3dde3]">+{items.length - DOTS_MAX}</span>
                        )}
                      </span>
                    </button>

                    <div className="hidden sm:flex items-center justify-between">
                      <DayNumber day={day} isToday={isToday} weekend={weekend} />
                      {items.length > 0 && (
                        <span className="font-mono text-[9px] text-[#cfd9e0]">{items.length}</span>
                      )}
                    </div>

                    <div className="hidden sm:flex flex-col gap-1 min-w-0">
                      {shown.map((it) => renderItem(it, true))}
                      {folds && (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(day)}
                          aria-expanded={open}
                          aria-label={open ? `Ocultar gastos del día ${day}` : `Ver ${items.length - CELL_FOLDED_VISIBLE} gastos más del día ${day}`}
                          className={clsx(
                            'w-full rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-semibold text-[#c7ccd1]',
                            'hover:bg-white/10 hover:border-white/25 transition', FOCUS,
                          )}
                        >
                          {open ? 'Ver menos' : `+${items.length - CELL_FOLDED_VISIBLE} más`}
                        </button>
                      )}
                    </div>

                    {priced >= 2 && (
                      <div
                        title={`Total del día: ${formatCOP(total)}`}
                        className="hidden sm:flex mt-auto items-center justify-between gap-1 border-t border-white/10 pt-0.5 text-[9px] text-[#cfd9e0]"
                      >
                        <span className="font-pixel uppercase tracking-widest">Total</span>
                        <span className="font-mono font-semibold text-[#c7ccd1] truncate">{formatCOP(total)}</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Mobile: detail of the tapped day */}
      <div className="sm:hidden">
        {pickedDate ? (
          <div className="bg-[#181c36] border border-white/10 notch-sm p-3 space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xs font-semibold text-[#f0fae8] capitalize">{format(pickedDate, "EEEE d 'de' MMMM", { locale: es })}</p>
              {dayTotal(pickedItems) > 0 && (
                <span className="font-mono text-[11px] font-semibold text-[#c7ccd1]">{formatCOP(dayTotal(pickedItems))}</span>
              )}
            </div>
            {pickedItems.length > 0
              ? <div className="flex flex-col gap-1.5">{pickedItems.map((it) => renderItem(it, false))}</div>
              : <p className="text-[11px] text-[#cfd9e0]">Sin gastos este día.</p>}
            <p className="text-[10px] text-[#cfd9e0]">Para cambiar la fecha usa el botón <ChevronDown size={10} className="inline -mt-0.5" /> de cada pendiente.</p>
          </div>
        ) : (
          <p className="px-1 text-[11px] text-[#cfd9e0]">Toca un día para ver su detalle.</p>
        )}
      </div>

      {(noDay.length > 0 || noDayBudgets.length > 0) && (
        <div className="space-y-1.5">
          <p className="font-pixel uppercase tracking-widest text-[9px] text-[#cfd9e0]">Sin día de pago definido</p>
          <div className="flex flex-col gap-1.5 max-w-xs">
            {noDay.map((entry) => renderItem({ kind: 'fixed', key: `${entry.fe.id}|${entry.hostMonth}`, entry }, true))}
            {noDayBudgets.map((b) => renderItem({ kind: 'reminder', key: b.id, b }, true))}
          </div>
        </div>
      )}

      <Legend />

      {drag && (
        <div
          className="fixed z-50 pointer-events-none flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-brand-600 text-white text-[11px] font-semibold shadow-2xl border border-brand-300/50 rotate-[-2deg]"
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
      className={clsx(
        'inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full font-mono text-[11px] leading-none',
        isToday
          ? 'bg-brand-400 text-[#181c36] font-bold shadow-[0_0_10px_rgba(82,182,154,0.7)]'
          : weekend ? 'text-brand-300/70' : 'text-[#d3dde3]',
      )}
      aria-label={isToday ? `Hoy, día ${day}` : undefined}
    >
      {day}
    </span>
  )
}

/** A fixed expense: status bar + icon, concept, amount and small markers; arrow opens the move menu. */
function FixedChip({ entry, viewMonth, isDragging, canDrag, onOpen, onPointerDown, onSuppressMenu, onMenu }: {
  entry: MonthEntry<any>
  viewMonth: string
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
  const amount = formatCOP(entryAmount(entry))
  const moved = !!fe.dueOverrides?.[occMonth]
  const autoPending = !payment && isAutoDebit(fe, occMonth)
  const fromOther = !hasArrears && occMonth !== viewMonth

  return (
    <div
      className={clsx(
        'group relative flex items-stretch min-w-0 rounded-md border overflow-hidden transition-all duration-150',
        'hover:shadow-[0_2px_10px_-2px_rgba(0,0,0,0.6)]', meta.chip, meta.hover,
        isDragging && 'opacity-40',
      )}
    >
      <span className="w-[3px] shrink-0" style={{ backgroundColor: meta.dot }} aria-hidden />
      <button
        onClick={onOpen}
        onPointerDown={canDrag ? onPointerDown : undefined}
        onContextMenu={onSuppressMenu}
        style={canDrag ? { touchAction: 'none' } : undefined}
        title={`${fe.concept} · ${hasArrears ? 'total a pagar ' : ''}${amount} · ${hasArrears ? 'atrasado' : STATUS_META[status].label}${autoPending ? ' · automático' : ''}${moved ? ' · movido' : ''}${canDrag ? ' · arrastra para mover' : ''}`}
        className={clsx(
          'flex-1 min-w-0 text-left pl-1.5 pr-1 py-1 leading-tight transition hover:brightness-125',
          canDrag && 'cursor-grab active:cursor-grabbing', FOCUS, 'focus-visible:ring-inset',
        )}
      >
        <span className="flex items-center gap-1 min-w-0">
          <Icon size={11} strokeWidth={2.5} className="shrink-0" />
          <span className="truncate text-[11px] font-semibold">{fe.concept}</span>
        </span>
        <span className="flex items-center gap-1 min-w-0 mt-0.5">
          <span className="font-mono text-[11px] font-semibold tabular-nums truncate">{amount}</span>
          {autoPending && <Zap size={10} className="shrink-0 text-cyan-300" aria-label="Automático" />}
          {moved && <CornerUpRight size={10} className="shrink-0 opacity-80" aria-label="Movido" />}
          {(payment as any)?.attachmentId && <Paperclip size={10} className="shrink-0 text-brand-300" aria-label="Tiene comprobante: ábrelo para verlo" />}
        </span>
        {(hasArrears || fromOther) && (
          <span className="block truncate text-[10px] opacity-80">
            {hasArrears ? `+${arrears.length} atrasado${arrears.length > 1 ? 's' : ''}` : `de ${monthLabel(occMonth)}`}
          </span>
        )}
      </button>
      {onMenu && (
        <button
          onClick={onMenu}
          title="Mover fecha"
          aria-label={`Mover ${fe.concept}`}
          className={clsx('px-1.5 border-l border-current/20 opacity-70 hover:opacity-100 hover:bg-white/10 transition', FOCUS, 'focus-visible:ring-inset')}
        >
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  )
}

/** A registered spend: built and handled like a payment chip, in the colour and icon of its kind. */
function SpendChip({ icon: Icon, accent, concept, amount, title, isDragging, canDrag, onOpen, onPointerDown, onSuppressMenu, onMenu }: {
  icon: IconType
  accent: 'orange' | 'amber'
  concept: string
  amount: string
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
    ? { chip: 'border-orange-500/45 bg-orange-500/10 text-orange-300', hover: 'hover:border-orange-400/80', bar: 'bg-orange-500/70' }
    : { chip: 'border-amber-400/40 bg-amber-500/10 text-amber-200', hover: 'hover:border-amber-300/80', bar: 'bg-amber-400/60' }
  return (
    <div className={clsx('group relative flex items-stretch min-w-0 rounded-md border overflow-hidden transition-all duration-150 hover:shadow-[0_2px_10px_-2px_rgba(0,0,0,0.6)]', c.chip, c.hover, isDragging && 'opacity-40')}>
      <span className={clsx('w-[3px] shrink-0', c.bar)} aria-hidden />
      <button
        type="button"
        onClick={onOpen}
        onPointerDown={canDrag ? onPointerDown : undefined}
        onContextMenu={onSuppressMenu}
        style={canDrag ? { touchAction: 'none' } : undefined}
        title={title}
        className={clsx('flex-1 min-w-0 text-left pl-1.5 pr-1 py-1 leading-tight transition', onOpen ? 'hover:brightness-125' : 'cursor-default', canDrag && 'cursor-grab active:cursor-grabbing', FOCUS, 'focus-visible:ring-inset')}
      >
        <span className="flex items-center gap-1 min-w-0">
          <Icon size={11} strokeWidth={2.5} className="shrink-0" />
          <span className="truncate text-[11px] font-semibold">{concept}</span>
        </span>
        <span className="block truncate font-mono text-[11px] font-semibold tabular-nums mt-0.5">{amount}</span>
      </button>
      {onMenu && (
        <button type="button" onClick={onMenu} title="Mover fecha" aria-label={`Mover ${concept}`}
          className={clsx('px-1.5 border-l border-current/20 opacity-70 hover:opacity-100 hover:bg-white/10 transition', FOCUS, 'focus-visible:ring-inset')}>
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  )
}

/** A family member's shared fixed expense: the family gradient, their face and the state; read only (no drag, no move). */
function SharedChip({ entry, owner, onOpen }: { entry: MonthEntry<any>; owner: { name: string; photo: string | null }; onOpen: () => void }) {
  const key = entryKey(entry)
  const meta = STATUS_META[key]
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${entry.fe.concept} · de ${owner.name} · ${formatCOP(entryAmount(entry))} · ${meta.label}`}
      className={clsx('family-row interactive-icon flex items-stretch min-w-0 w-full rounded-md overflow-hidden text-left', FOCUS)}
    >
      <span className="w-[3px] shrink-0" style={{ backgroundColor: meta.dot }} aria-hidden />
      <span className="min-w-0 flex-1 pl-1.5 pr-1 py-1 leading-tight">
        <span className="flex items-center gap-1 min-w-0">
          <span className="family-ring shrink-0 !p-[1.5px]"><Avatar name={owner.name} photoURL={owner.photo} size={12} className="!ring-0" /></span>
          <span className="truncate text-[11px] font-semibold text-[#f0fae8]">{entry.fe.concept}</span>
        </span>
        <span className="flex items-center gap-1 min-w-0 mt-0.5">
          <span className="font-mono text-[11px] font-semibold tabular-nums truncate text-[#dcf1eb]">{formatCOP(entryAmount(entry))}</span>
          <span className="truncate text-[10px]" style={{ color: meta.dot }}>{meta.label}</span>
          {(entry.payment as any)?.attachmentId && <Paperclip size={10} className="shrink-0 text-brand-300" aria-label="Tiene comprobante: ábrelo para verlo" />}
        </span>
      </span>
    </button>
  )
}

/** Occasional reminders and household debts: estimates, so informative only (dashed, amber). */
function NoteChip({ icon: Icon, title, label, sub }: {
  icon: IconType
  title: string
  label: string
  sub: string
}) {
  return (
    <div title={title} className="flex items-stretch min-w-0 rounded-md border border-dashed border-amber-400/40 bg-transparent text-amber-200 overflow-hidden">
      <span className="w-[3px] shrink-0 bg-amber-400/60" aria-hidden />
      <div className="min-w-0 flex-1 pl-1.5 pr-1.5 py-1 leading-tight">
        <span className="flex items-center gap-1 min-w-0">
          <Icon size={11} className="shrink-0" />
          <span className="truncate text-[11px] font-semibold">{label}</span>
        </span>
        <span className="block font-mono text-[10px] opacity-85 truncate mt-0.5">{sub}</span>
      </div>
    </div>
  )
}

function Legend() {
  const states = ['paid', 'auto', 'due-soon', 'pending', 'overdue', 'arrears', 'upcoming'] as const
  const pill = 'inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5'
  return (
    <div className="space-y-2 text-[10px] text-[#d3dde3]">
      <div className="flex flex-wrap gap-1.5">
        {states.map((s) => (
          <span key={s} className={pill}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: STATUS_META[s].dot }} />
            {STATUS_META[s].label}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className={pill}><CornerUpRight size={10} /> Movido</span>
        <span className={pill}><Zap size={10} className="text-cyan-300" /> Débito automático</span>
        <span className={clsx(pill, 'border-dashed border-amber-400/40 text-amber-200')}><CalendarClock size={10} /> Ocasional (recordatorio)</span>
        <span className={clsx(pill, 'border-amber-400/40 bg-amber-500/10 text-amber-200')}><Receipt size={10} /> Gasto ocasional registrado</span>
        <span className={clsx(pill, 'border-orange-500/45 bg-orange-500/10 text-orange-300')}><ShoppingBag size={10} /> Gasto adicional</span>
        <span className={clsx(pill, 'border-dashed border-amber-400/40 text-amber-200')}><Home size={10} /> Deuda de grupo</span>
        <span className={clsx(pill, 'border-dashed border-slate-300/40 text-slate-200')}><Bell size={10} /> Recordatorio</span>
        <span className={clsx(pill, 'family-row text-[#dcf1eb]')}>Compartido por tu familia</span>
      </div>
      <p className="flex items-center gap-1.5 text-[#cfd9e0]">
        <GripVertical size={12} className="hidden sm:block" />
        <span className="hidden sm:inline">Arrastra un pago, gasto o recordatorio a otro día, o usa el botón</span>
        <span className="sm:hidden">Usa el botón</span>
        <ChevronDown size={11} className="inline" />
        <span>para cambiar su fecha.</span>
      </p>
    </div>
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

  const selectCls = 'w-full bg-[#1f2445] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-brand-400'

  const content = (
    <>
        <div>
          <p className="text-xs font-semibold text-[#f0fae8] truncate">{item.title}</p>
          <p className="text-[10px] text-[#cfd9e0]">{item.note}</p>
          {item.hint && <p className="mt-1 text-[10px] text-amber-200">{item.hint}</p>}
        </div>

        <div className="grid grid-cols-[1fr_72px] gap-2">
          <label className="space-y-1">
            <span className="text-[10px] text-[#cfd9e0]">Mes</span>
            <select className={selectCls} value={targetMonth} onChange={(e) => setTargetMonth(e.target.value)}>
              {monthOptions.map((mo) => (
                <option key={mo} value={mo}>{monthLabel(mo, true)}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-[#cfd9e0]">Día</span>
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
              className="flex-1 text-[11px] font-semibold px-2 py-1.5 rounded-lg bg-[#1f2445] border border-white/10 text-[#c7ccd1] hover:bg-white/10 transition disabled:opacity-50"
            >
              Restablecer
            </button>
          )}
          <button
            disabled={busy}
            onClick={() => run({ month: targetMonth, day: safeDay })}
            className="flex-1 text-[11px] font-semibold px-2 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white border border-brand-400/40 transition disabled:opacity-50"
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
        className="fixed z-50 p-3 space-y-3 bg-[#181c36] border border-white/15 rounded-xl shadow-2xl"
        style={{ top, left: state.left, width: MENU_WIDTH }}
      >
        {content}
      </div>
    </>
  )
}
