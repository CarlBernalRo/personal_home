import { Fragment, useEffect, useRef } from 'react'
import { format, startOfDay } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { ArrowLeftRight, Banknote, Bell, CalendarCheck, CalendarClock, Check, ChevronRight, Home, Receipt, Scale, ShoppingBag } from 'lucide-react'
import {
  FIXED_EXPENSE_CATEGORIES, amountFor, entryKey, householdDebtDays, isAutoDebit, isPaused, monthKey, monthRange, periodAt, salaryLedgers, formatCOP,
  type ExtraIncome, type HouseholdDebtRow, type MonthEntry, type PeriodLedger, type SalaryPeriod, type VariableBudget, type VariableData,
} from '@/shared'
import { STATUS_META, entryAccountId, entryDisplayDate, entryStatusKey, entryStatusLabel, paidOffDue } from '@/components/fixed/status'
import { HouseholdDebtCard } from '@/components/fixed/HouseholdDebtCard'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { AccountChip, type AccountLite } from '@/components/ui/AccountChip'
import { AppIcon } from '@/components/ui/AppIcon'
import { Avatar } from '@/components/ui/Avatar'
import { TagChip } from '@/components/ui/TagPicker'
import { useTags } from '@/hooks/useTags'
import { cashPaidAmount, tagsOf, type Tag } from '@/shared'
import { SERIES } from '@/components/dashboard/shared'

/** Every kind of money movement the personal view mixes. */
export type FlowKind = 'income' | 'fixed' | 'occasional' | 'additional' | 'household' | 'transfer' | 'adjustment' | 'reminder'

export const FLOW_KINDS: { id: FlowKind; label: string; single: string; color: string; icon: typeof Receipt }[] = [
  { id: 'income',     label: 'Ingresos',    single: 'Ingreso',    color: SERIES.income,     icon: Banknote },
  { id: 'fixed',      label: 'Fijos',       single: 'Fijo',       color: SERIES.fixed,      icon: CalendarCheck },
  { id: 'occasional', label: 'Ocasionales', single: 'Ocasional', color: SERIES.occasional, icon: CalendarClock },
  { id: 'additional', label: 'Adicionales', single: 'Adicional', color: SERIES.additional, icon: ShoppingBag },
  { id: 'household',  label: 'Cuentas compartidas',       single: 'Abono grupo',       color: SERIES.household,  icon: Home },
  { id: 'transfer',   label: 'Traslados',   single: 'Traslado',   color: '#84cc16',         icon: ArrowLeftRight },
  { id: 'adjustment', label: 'Descuadres',  single: 'Descuadre',  color: '#f472b6',         icon: Scale },
  { id: 'reminder',   label: 'Recordatorios', single: 'Recordatorio', color: '#cbd5e1',       icon: Bell },
]
export const flowKind = (id: FlowKind) => FLOW_KINDS.find((k) => k.id === id)!

/** A family member who shared a fixed expense with the user: their entries are shown read only, with their face. */
export interface SharedOwner { uid: string; name: string; photo: string | null }
/** A period entry of the timeline: the user's own fixed expense, or one a family member shared (`owner`). */
export type TimelineEntry = MonthEntry<any> & { owner?: SharedOwner }

/** One movement that is not a fixed expense: an income, a spend, a household abono or a transfer. */
export interface FlowItem {
  id: string
  kind: Exclude<FlowKind, 'fixed'>
  date: Date
  concept: string
  /** Second line: the category, the household, "Sueldo"… */
  sub?: string
  /** Positive when money came in, negative when it went out; a transfer is shown as moved (no sign). */
  amount: number
  accountId?: string
  /** For a transfer: the account the money went to. */
  toAccountId?: string
  attachmentId?: string
  notes?: string
  /** Older records that don't count in the balance (shown greyed, as history). */
  history?: boolean
  /** Registered without an account (paid or received in cash): listed, but it moves none of the tracked money. */
  cash?: boolean
  /** A family member's (a shared reminder): drawn with their face and the family border. */
  owner?: SharedOwner
  /** For a reminder: this date is already done. */
  done?: boolean
  /** The user's tags it carries (an occasional spend carries its occasional's). */
  tagIds?: string[]
  onEdit?: () => void
  onDelete?: () => void
}

interface Props {
  /** The pay period shown: from `start` to `end` (exclusive). */
  bounds: { start: Date; end: Date }
  expenses: any[]
  paymentIndex: Map<string, any>
  /** The period's fixed expenses (the user's and the ones shared with them), already filtered. */
  entries: TimelineEntry[]
  /** The other movements, already filtered. */
  items: FlowItem[]
  /** Show the occasional reminders and household-debt cards (off while filtering by account or state). */
  showBudgets: boolean
  onSelect: (entry: TimelineEntry) => void
  /** Opens the detail of any other movement. */
  onOpenItem: (item: FlowItem) => void
  periods?: SalaryPeriod[]
  extras?: ExtraIncome[]
  variable?: VariableData
  /** Content for a first item above the days, e.g. the estimated occasional expenses. */
  top?: React.ReactNode
  /** A filter is on: the empty state offers to clear it and the "today" marker stays out. */
  filtering: boolean
  onClearFilter?: () => void
  accounts?: AccountLite[]
  /** Scroll the list to this day (start of day, ms); `n` changes on every request, so the same day can be asked twice. */
  focusDay?: { day: number; n: number } | null
  /** Told which day is at the top of the list as it scrolls (start of day, ms). */
  onVisibleDay?: (day: number) => void
}

/** The nearest ancestor set to scroll, even before it has anything to scroll. */
function paneOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if (o === 'auto' || o === 'scroll') return p
  }
  return null
}

const shortMonth = (m: string) => {
  const [y, mm] = m.split('-').map(Number)
  return format(new Date(y, mm - 1, 1), 'MMM', { locale: es })
}

/** Day key of the fixed expenses that have no date: they go last. */
const NO_DAY = Number.MAX_SAFE_INTEGER
const ORDER: FlowItem['kind'][] = ['reminder', 'income', 'occasional', 'additional', 'household', 'transfer', 'adjustment']

/**
 * The whole pay period in one vertical timeline, newest first: incomes, fixed expenses (with their payment
 * state and the balance left after each), occasional and additional spends, household abonos and transfers.
 */
/** The nearest ancestor that scrolls (the list's pane on a wide screen); none means the page itself scrolls (a phone). */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

export function MoneyTimeline({ bounds, expenses, paymentIndex, entries, items, showBudgets, onSelect, onOpenItem, periods = [], extras = [], variable, top, filtering, onClearFilter, accounts = [], focusDay, onVisibleDay }: Props) {
  const { tags } = useTags()
  const today = new Date()
  const inRange = (d: Date) => d.getTime() >= bounds.start.getTime() && d.getTime() < bounds.end.getTime()
  const key = (d: Date) => startOfDay(d).getTime()
  const monthsInRange = monthRange(monthKey(bounds.start), monthKey(new Date(bounds.end.getTime() - 86_400_000)))

  const fixedDays = new Map<number, TimelineEntry[]>()
  for (const e of entries) {
    const shownOn = entryDisplayDate(e)
    const k = shownOn ? key(shownOn) : NO_DAY
    fixedDays.set(k, [...(fixedDays.get(k) ?? []), e])
  }
  const flowDays = new Map<number, FlowItem[]>()
  for (const x of items) flowDays.set(key(x.date), [...(flowDays.get(key(x.date)) ?? []), x])

  // Chained, so each salary also carries what the previous period left over
  const ledgers: Map<string, PeriodLedger> = salaryLedgers(periods, expenses, paymentIndex, today, extras, variable)
  const balanceAfter = (e: MonthEntry<any>): number | null => {
    if (!e.due) return null
    const p = periodAt(periods, e.due)
    return p ? (ledgers.get(p.id)?.rows.get(entryKey(e))?.remaining ?? null) : null
  }

  // Occasional expenses with a usual pay day: a reminder on that day; household-debt ones: a card per day
  const reminderDays = new Map<number, VariableBudget[]>()
  const linkedDays = new Map<number, { b: VariableBudget; rows: HouseholdDebtRow[] }[]>()
  if (showBudgets) {
    for (const mk of monthsInRange) {
      const [y, m] = mk.split('-').map(Number)
      const daysInMonth = new Date(y, m, 0).getDate()
      for (const b of variable?.budgets ?? []) {
        if (!b.active || isPaused(b, mk)) continue
        if (b.source === 'household-debt') {
          for (const [day, rows] of householdDebtDays(b, variable, y, m - 1)) {
            const date = new Date(y, m - 1, day)
            if (!inRange(date)) continue
            linkedDays.set(key(date), [...(linkedDays.get(key(date)) ?? []), { b, rows }])
          }
        } else if (b.paymentDay) {
          const date = new Date(y, m - 1, Math.min(b.paymentDay, daysInMonth))
          if (inRange(date)) reminderDays.set(key(date), [...(reminderDays.get(key(date)) ?? []), b])
        }
      }
    }
  }

  const days = [...new Set([...fixedDays.keys(), ...flowDays.keys(), ...reminderDays.keys(), ...linkedDays.keys()])].sort((a, b) => a - b)
  const dated = days.filter((d) => d !== NO_DAY).reverse()
  const daysShown = days.includes(NO_DAY) ? [...dated, NO_DAY] : dated

  const shown = (i: MonthEntry<any>) => (i.owed.length > 0 ? i.total : (i.payment?.paidAmount ?? amountFor(i.fe, i.hostMonth)))
  const todayKey = key(today)
  const showToday = inRange(today) && !filtering
  const markerBefore = showToday ? (daysShown.find((d) => d !== NO_DAY && d <= todayKey) ?? null) : null
  const markerAtEnd = showToday && markerBefore === null

  // opening the list (or coming back to a range that holds today) lands on today: the marker goes near the top of the
  // pane, with what is coming right under it. Only once per range, so it never fights someone who is scrolling.
  const todayRef = useRef<HTMLLIElement>(null)
  const landed = useRef<string | null>(null)
  const rangeKey = `${bounds.start.getTime()}-${bounds.end.getTime()}`
  // started on the first render where today is drawn (the list may still be loading on the first ones), stopped only
  // when the list goes away
  const job = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!showToday || landed.current === rangeKey) return
    // opened to show a day picked in the calendar: that day wins over today
    if (focusDay) { landed.current = rangeKey; return }
    const el = todayRef.current
    if (!el) return
    job.current?.()
    landed.current = rangeKey
    job.current = (() => {
    // the list is still filling in above today for a moment (accounts, shared expenses, reminders): wait until it holds
    // still, then glide down to today, so the person sees there is more above. If they touch the scroll first, leave it.
    const list = el.closest('ol')?.parentElement ?? el.parentElement!
    let quiet = 0
    let settled = false
    // our own glide instead of scrollIntoView's smooth mode (the browser drops that one when anything around it
    // reflows): it aims at today again on every frame, so it always ends with today on top
    let frame = 0
    const glide = () => {
      settled = true
      stop()
      // the marker moves to another day as the list fills in, and React then draws it as a new element: always use
      // the one on screen now, never the one there was when this started
      const cur = () => todayRef.current
      if (!cur()?.isConnected) return
      const pane = scrollParent(cur()!)
      const targetOf = () => {
        const el = cur()
        if (!el?.isConnected) return pane ? pane.scrollTop : window.scrollY
        const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0
        const top = pane ? pane.getBoundingClientRect().top : 0
        const now = pane ? pane.scrollTop : window.scrollY
        const max = pane ? pane.scrollHeight - pane.clientHeight : document.documentElement.scrollHeight - window.innerHeight
        return Math.max(0, Math.min(max, now + el.getBoundingClientRect().top - top - margin))
      }
      const from = pane ? pane.scrollTop : window.scrollY
      const start = performance.now()
      const duration = 700
      const step = (t: number) => {
        const k = Math.min(1, (t - start) / duration)
        const ease = 1 - Math.pow(1 - k, 3)
        const y = from + (targetOf() - from) * ease
        if (pane) pane.scrollTop = y
        else window.scrollTo(0, y)
        if (k < 1) frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
    }
    const ro = new ResizeObserver(() => { window.clearTimeout(quiet); quiet = window.setTimeout(glide, 350) })
    ro.observe(list)
    const max = window.setTimeout(glide, 1500)
    function stop() {
      ro.disconnect(); window.clearTimeout(quiet); window.clearTimeout(max)
      window.removeEventListener('wheel', cancel); window.removeEventListener('touchstart', cancel); window.removeEventListener('keydown', cancel); window.removeEventListener('pointerdown', cancel)
    }
    function cancel() { settled = true; stop() }
    window.addEventListener('wheel', cancel, { passive: true })
    window.addEventListener('touchstart', cancel, { passive: true })
    window.addEventListener('keydown', cancel)
    window.addEventListener('pointerdown', cancel)
    // torn down before it moved (React's development double mount, or a filter hiding today): try again next time
    return () => { stop(); cancelAnimationFrame(frame); if (!settled) landed.current = null }
    })()
  })
  useEffect(() => () => { job.current?.(); job.current = null }, [])

  // the calendar asked for a day: bring it (or the closest day that has movements) to the top and light it up
  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const ol = listRef.current
    if (!focusDay || !ol) return
    // a picked day wins over the glide to today, even if that glide already started (a day linked from Inicio)
    job.current?.(); job.current = null; landed.current = rangeKey
    const rows = [...ol.querySelectorAll<HTMLElement>('li[data-day]')]
    if (rows.length === 0) return
    const target = rows.reduce((best, r) => (Math.abs(Number(r.dataset.day) - focusDay.day) < Math.abs(Number(best.dataset.day) - focusDay.day) ? r : best))
    const pane = paneOf(ol)
    const margin = 16 // room for the highlight around the day
    const aim = (behavior: ScrollBehavior) => {
      if (!target.isConnected) return
      if (pane) pane.scrollTo({ top: pane.scrollTop + target.getBoundingClientRect().top - pane.getBoundingClientRect().top - margin, behavior })
      else target.scrollIntoView({ behavior, block: 'start' })
    }
    aim('smooth')
    // the list may still be filling in around it: aim once more when it has settled, so the day ends on top
    const again = window.setTimeout(() => aim('smooth'), 900)
    target.classList.add('day-flash')
    const t = window.setTimeout(() => target.classList.remove('day-flash'), 1800)
    return () => { window.clearTimeout(t); window.clearTimeout(again) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusDay])

  // tell the calendar which day is on top while the list scrolls
  useEffect(() => {
    const ol = listRef.current
    if (!onVisibleDay || !ol) return
    const pane = paneOf(ol)
    if (!pane) return
    let frame = 0
    const read = () => {
      frame = 0
      const top = pane.getBoundingClientRect().top + 12
      const row = [...ol.querySelectorAll<HTMLElement>('li[data-day]')].find((r) => r.getBoundingClientRect().bottom > top)
      if (row) onVisibleDay(Number(row.dataset.day))
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read) }
    pane.addEventListener('scroll', onScroll, { passive: true })
    const first = window.setTimeout(read, 400)
    return () => { pane.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); window.clearTimeout(first) }
  }, [onVisibleDay, items.length, entries.length])

  // nothing to list (a filter with no results, or an empty period). It comes AFTER every hook above: an early return
  // before them makes React see fewer hooks than in the previous render and takes the whole screen down.
  if (entries.length === 0 && items.length === 0) {
    return (
      <div className="notch bg-s1 border border-white/10 text-center py-12 px-6">
        <p className="text-sm font-bold text-t1">
          {filtering ? 'No hay movimientos que coincidan con los filtros en este período' : 'No hay movimientos en este período'}
        </p>
        <p className="text-xs text-t2 mt-1">{filtering ? 'Prueba quitando algún filtro.' : 'Usa "Registrar" para anotar un gasto, un ingreso o programar un pago.'}</p>
        {filtering && onClearFilter && (
          <button type="button" onClick={onClearFilter} className="mt-3 text-xs font-semibold text-brand-300 hover:text-brand-200 transition">Quitar los filtros</button>
        )}
      </div>
    )
  }

  const marker = (
    <li ref={todayRef} className="relative flex scroll-mt-24 items-center gap-3 py-1 lg:scroll-mt-2">
      <span className="whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold text-on" style={{ background: 'var(--grad-hero)' }}>
        Hoy · {format(today, "d 'de' MMMM", { locale: es })}
      </span>
      <span className="h-0.5 flex-1 rounded-full opacity-70" style={{ background: 'var(--grad-hero)' }} aria-hidden="true" />
    </li>
  )

  return (
    <div className="p-1 sm:p-2">
      <ol ref={listRef} className="stagger relative space-y-5">

        {top && !filtering && (
          <li className="relative">
            {top}
          </li>
        )}

        {daysShown.map((day) => {
          const fixed = fixedDays.get(day) ?? []
          const flows = [...(flowDays.get(day) ?? [])].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
          const date = day === NO_DAY ? null : new Date(day)
          // the node takes the most urgent fixed state of the day, else the colour of its biggest movement
          const lead = [...flows].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]
          const nodeColor = fixed.length > 0 ? STATUS_META[worst(fixed.map(entryStatusKey))].dot : lead ? flowKind(lead.kind).color : '#f59e0b'
          const net = flows.filter((f) => f.kind !== 'transfer' && f.kind !== 'reminder' && !f.history && !f.cash).reduce((s, f) => s + f.amount, 0)
            - fixed.filter((e) => !e.owner && e.owed.length === 0).reduce((s, e) => s + (e.payment ? cashPaidAmount(e.payment) : 0), 0)
          const moved = flows.filter((f) => f.kind !== 'reminder').length + fixed.filter((e) => !e.owner && e.owed.length === 0).length
          return (
            <Fragment key={day}>
              {markerBefore === day && marker}
              <li data-day={day === NO_DAY ? undefined : day} className="relative grid scroll-mt-36 lg:scroll-mt-2 grid-cols-[3.5rem_1fr] gap-3 rounded-2xl transition-[box-shadow,background-color] duration-500 sm:grid-cols-[4.25rem_1fr] sm:gap-4">
                {/* the day as a tile: today in the brand gradient, days to come dashed, the top band in the colour of its most urgent item */}
                {(() => {
                  const isToday = !!date && date.toDateString() === today.toDateString()
                  const ahead = !!date && date > today && !isToday
                  return (
                    <div
                      className={clsx('sticky top-2 flex h-fit flex-col items-center overflow-hidden rounded-2xl pb-2 text-center',
                        isToday ? 'text-on shadow-card' : ahead ? 'border-2 border-dashed border-line text-t2' : 'border border-line bg-s1 text-t1',
                        fixed.some((e) => ['arrears', 'overdue'].includes(entryStatusKey(e))) && 'sched-alert')}
                      style={{ ...(isToday ? { background: 'var(--grad-hero)' } : {}), '--alert': 'rgba(244,63,94,0.6)' } as React.CSSProperties}
                    >
                      <span className="h-1.5 w-full" style={{ backgroundColor: isToday ? 'transparent' : nodeColor }} aria-hidden="true" />
                      <span className="mt-1 text-[11px] font-semibold first-letter:uppercase">{date ? format(date, 'EEE', { locale: es }).replace('.', '') : 'Sin'}</span>
                      <span className="font-display text-xl font-bold leading-none">{date ? date.getDate() : '·'}</span>
                      <span className="text-[11px] font-semibold">{date ? format(date, 'MMM', { locale: es }).replace('.', '') : 'día'}</span>
                    </div>
                  )
                })()}

                <div className="min-w-0">
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <p className="text-xs font-semibold text-t2 first-letter:uppercase">
                    {date ? format(date, "EEEE d 'de' MMMM", { locale: es }) : 'Sin día de pago definido'}
                  </p>
                  {moved > 0 && (
                    <p className="whitespace-nowrap text-xs text-t3">
                      {moved} {moved === 1 ? 'movimiento' : 'movimientos'} · <span className={clsx('font-display font-bold', net >= 0 ? 'text-pos' : 'text-t1')}>{net >= 0 ? '+' : '−'}{formatCOP(Math.abs(net))}</span>
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  {(linkedDays.get(day) ?? []).map(({ b, rows }) => (
                    <HouseholdDebtCard
                      key={b.id}
                      title={b.concept}
                      rows={rows.map((r, i) => ({ key: `${r.householdId}|${r.debt}|${i}`, householdId: r.householdId, household: r.household, debt: r.debt, detail: r.detail, amount: r.amount }))}
                    />
                  ))}
                  {(reminderDays.get(day) ?? []).map((b) => (
                    <div key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-dashed border-amber-400/30 text-amber-200/80">
                      <span className="inline-flex items-center gap-1.5 text-sm truncate"><CalendarClock size={13} className="flex-shrink-0" aria-hidden="true" /> {b.concept} <span className="text-[11px]">· ocasional estimado</span></span>
                      <span className="text-sm font-mono">~{formatCOP(b.amount)}</span>
                    </div>
                  ))}

                  {flows.filter((f) => f.kind === 'reminder').map((f) => <FlowRow key={f.id} item={f} accounts={accounts} onOpen={() => onOpenItem(f)} tags={tags} />)}
                  {flows.filter((f) => f.kind === 'income').map((f) => <FlowRow key={f.id} item={f} accounts={accounts} onOpen={() => onOpenItem(f)} tags={tags} />)}

                  {fixed.map((entry) => {
                    const { fe, payment, arrears } = entry
                    const cat = FIXED_EXPENSE_CATEGORIES.find((c) => c.id === fe.category)
                    const paidOn = payment && entry.owed.length === 0
                      ? format(payment.paymentDate instanceof Date ? payment.paymentDate : new Date(payment.paymentDate ?? 0), 'd MMM', { locale: es })
                      : null
                    const hasArrears = arrears.length > 0
                    const owner = entry.owner
                    // a family member's expense: theirs to manage, so no balance, account or receipt of the user's here
                    const balance = owner ? null : balanceAfter(entry)
                    const sk = entryStatusKey(entry)
                    return (
                      <button
                        key={`${fe.id}|${entry.hostMonth}`}
                        onClick={() => onSelect(entry)}
                        className={clsx(
                          'w-full flex items-center justify-between gap-3 text-left px-3 py-3 rounded-2xl border lift',
                          // a family member's expense stands apart in white (its state still shows in the chip); mine keep the state colour
                          owner
                            ? 'interactive-icon family-row'
                            : clsx(hasArrears ? 'bg-red-500/[0.08]' : 'bg-s1', STATUS_META[sk].border, STATUS_META[sk].hover),
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          {owner
                            ? <span title={`Gasto de ${owner.name}`} className="family-ring flex-shrink-0"><Avatar name={owner.name} photoURL={owner.photo} size={20} className="!ring-0" /></span>
                            : <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl" style={{ color: SERIES.fixed, backgroundColor: `color-mix(in srgb, ${SERIES.fixed} 16%, transparent)` }} aria-hidden="true"><AppIcon name={cat?.icon} size={18} /></span>}
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-t1 break-words sm:truncate">
                              {fe.concept}
                              {owner && <span className="family-tag ml-1.5 align-middle text-[11px] font-bold rounded px-1.5 py-0.5">de {owner.name}</span>}
                            </span>
                            {!owner && <TagRow tags={tagsOf(fe.tagIds, tags)} />}
                            {paidOn && <span className="block text-[10px] font-mono text-brand-400">{payment?.auto ? 'debitado' : (payment as any)?.crossed ? 'cruzado' : 'pagado'} el {paidOn}{(payment as any)?.crossed ? ((payment as any).crossed.amount >= payment!.paidAmount ? ' · sin mover plata' : ` · ${formatCOP(payment!.paidAmount - (payment as any).crossed.amount)} de tu cuenta`) : ''}{paidOffDue(entry) && entry.due ? ` · vencía el ${format(entry.due, 'd MMM', { locale: es })}` : ''}</span>}
                            {!owner && <AccountChip account={accounts.find((a) => a.id === entryAccountId(entry))} planned={!payment} />}
                            {hasArrears && (
                              <span className="block text-[10px] font-mono text-red-300 capitalize">
                                {entry.owed.map((l) => `${shortMonth(l.occMonth)} ${formatCOP(l.amount)}`).join(' + ')}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="flex flex-shrink-0 items-center gap-2">
                          {(payment as any)?.attachmentId && <AttachmentButton compact attachmentId={(payment as any).attachmentId} />}
                          <span className="flex flex-col items-end gap-1 text-right leading-tight">
                            {hasArrears && <span className="text-[11px] text-red-300">Total a pagar</span>}
                            <span className={clsx('whitespace-nowrap font-sans text-base font-bold tabular-nums', hasArrears ? 'text-red-200' : 'text-t1')}>
                              −{formatCOP(shown(entry))}
                            </span>
                            <span className={clsx('whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold', STATUS_META[sk].chip)}>
                              <span className="max-sm:hidden">{fe.oneTime ? 'Programado' : 'Fijo'} · {labelOf(entry).toLowerCase()}</span>
                              {/* a phone keeps the title room: only the state */}
                              <span className="sm:hidden">{entryStatusLabel(entry)}</span>
                            </span>
                            {balance !== null && (
                              <span className={clsx('max-lg:hidden text-[11px] font-mono', balance < 0 ? 'text-red-300' : 'text-t3')}>
                                queda {formatCOP(balance)}
                              </span>
                            )}
                          </span>
                          <ChevronRight size={16} className={clsx('hidden sm:block flex-shrink-0', owner ? 'text-acc-fg' : 'text-t3')} aria-hidden="true" />
                        </span>
                      </button>
                    )
                  })}

                  {flows.filter((f) => f.kind !== 'income' && f.kind !== 'reminder').map((f) => <FlowRow key={f.id} item={f} accounts={accounts} onOpen={() => onOpenItem(f)} tags={tags} />)}
                </div>

                </div>
              </li>
            </Fragment>
          )
        })}

        {markerAtEnd && marker}
      </ol>
    </div>
  )
}

/** One movement that isn't a fixed expense, coloured by its kind, with its own edit/delete when it has them. */
/** The tags of a row, as small chips under its name. */
function TagRow({ tags }: { tags: Tag[] }) {
  if (tags.length === 0) return null
  return <span className="mt-0.5 mb-0.5 flex flex-wrap gap-1">{tags.map((t) => <TagChip key={t.id} tag={t} />)}</span>
}

function FlowRow({ item, accounts, onOpen, tags }: { item: FlowItem; accounts: AccountLite[]; onOpen: () => void; tags: Tag[] }) {
  const kind = flowKind(item.kind)
  const Icon = kind.icon
  const color = item.history ? '#6b7280' : kind.color
  const acc = accounts.find((a) => a.id === item.accountId)
  const to = item.toAccountId ? accounts.find((a) => a.id === item.toAccountId) : undefined
  const isTransfer = item.kind === 'transfer'
  const isReminder = item.kind === 'reminder'
  const owner = item.owner
  return (
    // a div acting as a button: the receipt button inside can't live in a real <button>
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      aria-label={`Ver el detalle de ${item.concept}`}
      // same hover as a fixed expense's row: the border lights up and the icons glow (`interactive-icon`)
      className={clsx(
        'interactive-icon w-full cursor-pointer flex items-center justify-between gap-3 text-left px-3 py-3 rounded-2xl lift focus-visible:outline focus-visible:outline-2 focus-visible:outline-acc',
        owner ? 'family-row' : 'border border-line bg-s1 hover:[border-color:var(--row-border-hover)]',
        isReminder && !owner && 'border-dashed',
        isReminder && item.done && 'opacity-70',
      )}
      style={owner ? undefined : ({ '--row-border': color + '66', '--row-border-hover': color + 'cc' } as React.CSSProperties)}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        {owner
          ? <span title={`De ${owner.name}`} className="family-ring flex-shrink-0"><Avatar name={owner.name} photoURL={owner.photo} size={20} className="!ring-0" /></span>
          : <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl" style={{ color, backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)` }} aria-hidden="true"><Icon size={18} /></span>}
        <span className="min-w-0">
          <span className={clsx('block text-sm font-semibold text-t1 break-words sm:truncate', isReminder && item.done && 'line-through decoration-white/40')}>
            {item.concept}
            {owner && <span className="family-tag ml-1.5 align-middle text-[11px] font-bold rounded px-1.5 py-0.5 no-underline inline-block">de {owner.name}</span>}
          </span>
          {item.sub && <span className="block text-[10px] font-mono text-t2 sm:truncate">{item.sub}</span>}
          {!item.owner && <TagRow tags={tagsOf(item.tagIds, tags)} />}
          {item.notes && <span className="block break-words text-[11px] italic text-t2">{item.notes}</span>}
          {isTransfer
            ? <span className="block text-[10px] font-mono text-t2">{acc?.name ?? 'Cuenta'} → {to?.name ?? 'Cuenta'}</span>
            : acc ? <AccountChip account={acc} /> : item.cash ? <span className="block text-[10px] font-mono text-t2">Efectivo · sin cuenta, no descuenta de tus cuentas</span> : null}
        </span>
      </span>
      <span className="flex flex-shrink-0 items-center gap-2">
        {item.attachmentId && <span onClick={(e) => e.stopPropagation()}><AttachmentButton compact attachmentId={item.attachmentId} /></span>}
        <span className="flex flex-col items-end gap-1 text-right">
          {isReminder ? (
            <span className={clsx('whitespace-nowrap text-xs font-semibold inline-flex items-center gap-1', item.done ? 'text-pos' : 'text-t2')}>
              {item.done ? <><Check size={12} aria-hidden="true" /> Hecho</> : 'Pendiente'}
            </span>
          ) : (
            <span className={clsx('whitespace-nowrap font-sans text-base font-bold tabular-nums', isTransfer || item.cash ? 'text-t3' : item.amount >= 0 ? 'text-pos' : 'text-t1')} title={item.cash ? 'En efectivo: no se suma ni se resta de tus cuentas' : undefined}>
              {isTransfer ? '' : item.amount >= 0 ? '+' : '−'}{formatCOP(Math.abs(item.amount))}
            </span>
          )}
          <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ color, backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)` }}>
            {item.history ? 'Anterior · no cuenta' : kind.single}
          </span>
        </span>
        <ChevronRight size={16} className="hidden sm:block flex-shrink-0 text-t3" aria-hidden="true" />
      </span>
    </div>
  )
}

const labelOf = (e: MonthEntry<any>): string => {
  const k = entryStatusKey(e)
  const pending = k !== 'paid' && k !== 'auto' && k !== 'crossed'
  return entryStatusLabel(e) + (pending && isAutoDebit(e.fe, e.hostMonth) ? ' · automático' : '')
}

const SEVERITY = ['arrears', 'overdue', 'due-soon', 'pending', 'upcoming', 'auto', 'crossed', 'paid'] as const
export function worst(statuses: string[]) {
  return SEVERITY.find((s) => statuses.includes(s)) ?? 'upcoming'
}
