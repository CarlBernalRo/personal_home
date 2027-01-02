import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ArrowLeftRight, ArrowRight, ArrowUpRight, Check, ChevronDown, Coins, GitMerge, Network, Pencil, Receipt, ShoppingBag, Sparkles, Trash2 } from 'lucide-react'
import { clsx } from 'clsx'
import { Avatar } from '@/components/ui/Avatar'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { formatCOP } from '@/shared'
import type { HouseholdReport } from './report'
import { householdPaths, linesAfter, type Line, type Path } from './paths'
import { householdMovements, type Movement, openDebtGroups, type OpenGroup } from './movements'
import { STATUS_META, statusOf, type Rec } from './ledger'

interface Props {
  report: HouseholdReport
  /** The household worked out netted: what crossing all its accounts would leave. */
  netReport: HouseholdReport | null
  expenses: Rec[]
  debts: Rec[]
  crossings: Rec[]
  members: string[]
  me: string
  isGuest: (uid: string) => boolean
  nameOf: (uid?: string | null) => string
  photoOf: (uid: string) => string | null
  colorOf: (uid: string) => string
  /** Runs a path once confirmed (crossing is done here; paying opens the payment form already filled in). */
  onRun: (path: Path) => Promise<void> | void
  /** Manage a movement from its own card (each one is shown only when it applies to it and to the viewer). */
  onEditExpense?: (expenseId: string) => void
  onDeleteExpense?: (expenseId: string, concept: string) => void
  onDeletePayment?: (m: Movement) => void
  /** Correct the date and notes of a payment the viewer registered. */
  onEditPayment?: (m: Movement) => void
  onConfirmReceipt?: (m: Movement) => void
  /** Deletes a loan or a debt registered by hand (those that come from a shared expense go with it). */
  onDeleteDebt?: (d: Rec) => void
  /** Correct a debt registered by hand (a loan installment). */
  onEditDebt?: (d: Rec) => void
  accountName?: (id: string) => string | null
}

const KIND = {
  expense: { icon: ShoppingBag, color: '#f59e0b', label: 'Gasto compartido' },
  debt: { icon: Receipt, color: '#f59e0b', label: 'Deuda' },
  payment: { icon: Coins, color: '#52b69a', label: 'Pago' },
  cross: { icon: GitMerge, color: '#38bdf8', label: 'Cruce' },
} as const

const PATH_ICON = { 'cross-pair': GitMerge, 'pay': Coins, 'cross-household': Network, 'plan-pay': Coins } as const

/**
 * Movimientos: the household's main tab. On top, the paths ("caminos") to settle from where things stand — pick one,
 * see how the accounts would be left, confirm — and below, the book of every movement with where each pair stood after
 * it, so anyone can follow how the debts got where they are.
 */
export function HouseholdMovements({ report, netReport, expenses, debts, crossings, members, me, isGuest, nameOf, photoOf, colorOf, onRun, onEditExpense, onDeleteExpense, onEditPayment, onDeletePayment, onConfirmReceipt, onDeleteDebt, onEditDebt, accountName }: Props) {
  // everyone by their own name (the viewer too): "Tú" read badly in sentences like "Ale le debe a Tú"; the amber / blue colours already say which side is the viewer's
  const name = (uid: string) => nameOf(uid)
  const paths = useMemo(() => householdPaths({ report, netReport, me, isGuest, nameOf: (u) => nameOf(u), members }), [report, netReport, me, isGuest, nameOf, members])
  const mine = paths.filter((p) => p.mine)
  const others = paths.filter((p) => !p.mine)
  const [showOthers, setShowOthers] = useState(false)
  const [picked, setPicked] = useState<Path | null>(null)
  const [running, setRunning] = useState(false)

  const book = useMemo(() => householdMovements({ expenses, debts, crossings, members, nameOf }), [expenses, debts, crossings, members, nameOf])
  const people = useMemo(() => [...new Set(book.flatMap((m) => m.after.flatMap((s) => [s.a, s.b])))].filter((u) => u !== me), [book, me])
  const [who, setWho] = useState<string | null>(null)
  // two ways to read the same book: what is still owed (and why), or everything in order
  const [view, setView] = useState<'pendiente' | 'cronologia'>('pendiente')
  const [type, setType] = useState<'all' | 'expense' | 'payment' | 'cross'>('all')
  const byType = (m: Movement) => type === 'all' || (type === 'expense' ? m.kind === 'expense' || m.kind === 'debt' : m.kind === type)
  const shown = book.filter((m) => byType(m) && (!who || m.after.some((s) => s.a === who || s.b === who)))
  const groups = useMemo(() => openDebtGroups({ expenses, debts, members }), [expenses, debts, members])

  // what the viewer owes and is owed right now, in one line each
  const myOwes = report.plan.filter((p) => p.from === me)
  const myOwed = report.plan.filter((p) => p.to === me)

  async function confirm() {
    if (!picked) return
    setRunning(true)
    try { await onRun(picked); setPicked(null) } finally { setRunning(false) }
  }

  const lineRow = (l: Line, tone: 'out' | 'in' | 'plain' = 'plain') => (
    <li key={`${l.from}>${l.to}`} className="flex items-center gap-2 text-xs">
      <Avatar name={nameOf(l.from)} photoURL={photoOf(l.from)} color={colorOf(l.from)} size={18} className="!ring-white/15 flex-shrink-0" />
      <span className="truncate text-t1">{name(l.from)}</span>
      <ArrowRight size={11} className="flex-shrink-0 text-t2" aria-label="le debe a" />
      <Avatar name={nameOf(l.to)} photoURL={photoOf(l.to)} color={colorOf(l.to)} size={18} className="!ring-white/15 flex-shrink-0" />
      <span className="min-w-0 flex-1 truncate text-t1">{name(l.to)}</span>
      <span className={clsx('flex-shrink-0 font-mono font-bold', tone === 'out' ? 'text-amber-300' : tone === 'in' ? 'text-sky-300' : 'text-t1')}>{formatCOP(l.amount)}</span>
    </li>
  )

  const pathCard = (p: Path) => {
    const Icon = PATH_ICON[p.kind]
    return (
      <button
        key={p.id}
        type="button"
        onClick={() => setPicked(p)}
        className="w-full rounded-xl border border-white/10 bg-s2 p-3 text-left transition hover:border-brand-400/50 hover:bg-brand-500/[0.06]"
      >
        <div className="flex items-start gap-2.5">
          <span className={clsx('mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border', p.kind === 'cross-pair' || p.kind === 'cross-household' ? 'border-sky-400/30 bg-sky-500/10 text-sky-300' : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300')}>
            <Icon size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-t1">{p.title}</span>
              <span className="flex-shrink-0 font-mono text-xs font-bold text-brand-300">{formatCOP(p.amount)}</span>
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-t2">{p.description}</span>
          </span>
        </div>
      </button>
    )
  }

  const SPLIT_MODE: Record<string, string> = { equal: 'en partes iguales', percentage: 'por porcentaje', fixed: 'con montos fijos' }
  const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)
  const face = (uid: string, size = 18) => <Avatar name={nameOf(uid)} photoURL={photoOf(uid)} color={colorOf(uid)} size={size} className="!ring-0 flex-shrink-0" />

  // the expense that is unfolded: only one at a time (opening another folds this one), the rest show where the accounts were left
  const [openId, setOpenId] = useState<string | null>(null)
  const toggleOpen = (id: string) => setOpenId((prev) => (prev === id ? null : id))

  /**
   * Where each pair was left after a movement: one chip per direction still owed — face → face and the amount (amber when
   * the viewer owes, sky blue when they are owed, grey between others) — or a green "a mano" when nothing is left.
   */
  const afterChips = (m: Movement) => m.after.flatMap((s) => {
    const dirs = [
      s.aOwes > 0 ? { from: s.a, to: s.b, amount: s.aOwes } : null,
      s.bOwes > 0 ? { from: s.b, to: s.a, amount: s.bOwes } : null,
    ].filter(Boolean) as { from: string; to: string; amount: number }[]
    if (dirs.length === 0) {
      return [(
        <span key={`${s.a}|${s.b}|ok`} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 py-0.5 pl-1 pr-2.5 text-[11px] font-semibold text-emerald-300">
          <span className="flex -space-x-1.5">
            <Avatar name={nameOf(s.a)} photoURL={photoOf(s.a)} color={colorOf(s.a)} size={18} className="!ring-s2 !ring-2" />
            <Avatar name={nameOf(s.b)} photoURL={photoOf(s.b)} color={colorOf(s.b)} size={18} className="!ring-s2 !ring-2" />
          </span>
          <Check size={12} aria-hidden="true" /> {name(s.a)} y {name(s.b)} a mano
        </span>
      )]
    }
    return dirs.map((d) => {
      const tone = d.from === me ? 'border-amber-400/30 bg-amber-500/[0.08] text-amber-200' : d.to === me ? 'border-sky-400/30 bg-sky-500/[0.08] text-sky-200' : 'border-white/10 bg-white/[0.04] text-t1'
      return (
        <span key={`${d.from}>${d.to}`} title={`${name(d.from)} le debe a ${name(d.to)} ${formatCOP(d.amount)}`} className={clsx('inline-flex max-w-full items-center gap-1.5 rounded-full border py-0.5 pl-1 pr-2.5 text-[11px]', tone)}>
          {face(d.from)}
          <span className="hidden min-w-0 truncate font-semibold sm:inline">{name(d.from)}</span>
          <ArrowRight size={11} className="flex-shrink-0 opacity-60" aria-label="le debe a" />
          {face(d.to)}
          <span className="hidden min-w-0 truncate font-semibold sm:inline">{name(d.to)}</span>
          <span className="flex-shrink-0 font-mono font-bold tabular-nums">{formatCOP(d.amount)}</span>
        </span>
      )
    })
  })

  /** One branch of the tree: a numbered node on the trunk, its title, and what hangs from it. */
  const branch = (n: number, title: ReactNode, body: ReactNode) => (
    <div className="relative">
      <span className="absolute -left-[26px] top-0 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-brand-400/50 bg-s2 font-mono text-[9px] font-bold text-brand-300" aria-hidden="true">{n}</span>
      <p className="mb-1.5 text-[11px] font-bold text-t2">{title}</p>
      {body}
    </div>
  )

  const hasDetail = (m: Movement) => (m.split ?? []).some((x) => x.share > 0 || x.paid > 0) || m.lines.length > 0

  // ── the "lo pendiente" reading: who owes whom, and which purchase each part comes from ──
  const groupCard = (g: OpenGroup) => {
    const tone = g.from === me ? 'border-amber-400/25 bg-amber-500/[0.05]' : g.to === me ? 'border-sky-400/25 bg-sky-500/[0.05]' : 'border-white/10 bg-white/[0.03]'
    const amt = g.from === me ? 'text-amber-300' : g.to === me ? 'text-sky-300' : 'text-t1'
    return (
      <div key={`${g.from}>${g.to}`} className={clsx('rounded-xl border p-3', tone)}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-semibold text-t1">
            {face(g.from, 22)} <span>{name(g.from)}</span>
            <span className="font-normal text-t2">le debe a</span>
            {face(g.to, 22)} <span>{name(g.to)}</span>
          </div>
          <span className={clsx('flex-shrink-0 font-mono text-base font-bold tabular-nums', amt)}>{formatCOP(g.total)}</span>
        </div>
        <p className="mt-0.5 text-[10px] text-t2">{g.items.length === 1 ? 'Viene de 1 compra o deuda' : `Suma de ${g.items.length} compras o deudas`}</p>
        <ul className="mt-2 divide-y divide-white/[0.06] rounded-lg border border-white/[0.06] bg-s2">
          {g.items.map((it) => {
            const meta = STATUS_META[statusOf({ kind: 'deuda', debt: it.debt } as any)]
            return (
              <li key={it.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-t1">{it.title}</p>
                  <p className="mt-1"><span className={clsx('inline-flex whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-bold', meta.chip)}>{meta.label}</span></p>
                  <p className="text-[10px] text-t2">
                    {it.origin === 'expense' ? `Gasto compartido del ${format(it.date, "d 'de' MMM yyyy", { locale: es })} que pagó ${name(g.to)}` : `Deuda registrada el ${format(it.date, "d 'de' MMM yyyy", { locale: es })}`}
                    {it.original > it.owed && ` · de ${formatCOP(it.original)} ya se abonó o cruzó ${formatCOP(it.original - it.owed)}`}
                  </p>
                </div>
                <span className="flex flex-shrink-0 items-center gap-2">
                  <span className="font-mono text-sm font-bold tabular-nums text-t1">{formatCOP(it.owed)}</span>
                  <button type="button" onClick={() => jumpTo(it.movementId)} className="whitespace-nowrap rounded-md border border-white/10 px-2 py-1 text-[10px] font-semibold text-t2 transition hover:border-brand-400/50 hover:text-white">
                    Ver en la cronología
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }
  // nothing open: say what the group's book holds and where it was left, instead of a bare "all clear"
  const settledView = () => {
    const last = book.reduce<Movement | null>((a, m) => (!a || m.date > a.date ? m : a), null)
    const count = (k: (m: Movement) => boolean) => book.filter(k).length
    const spent = count((m) => m.kind === 'expense' || m.kind === 'debt')
    const paid = count((m) => m.kind === 'payment')
    const crossed = count((m) => m.kind === 'cross')
    const lastKind = !last ? '' : last.kind === 'payment' ? 'el pago' : last.kind === 'cross' ? 'el cruce' : last.kind === 'debt' ? 'la deuda' : 'el gasto'
    const parts = [spent && `${spent} ${spent === 1 ? 'gasto o deuda' : 'gastos y deudas'}`, paid && `${paid} ${paid === 1 ? 'pago' : 'pagos'}`, crossed && `${crossed} ${crossed === 1 ? 'cruce' : 'cruces'}`].filter(Boolean)
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-pos/30 bg-pos/[0.07] p-4 sm:flex-row sm:items-center sm:p-5">
        <span className="pop-in flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-pos/15 text-pos" aria-hidden="true">
          <Check size={24} strokeWidth={2.5} className="check-draw" data-static />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-display text-sm font-bold text-t1">Todo saldado, nada pendiente</p>
          {last ? (
            <p className="text-sm leading-snug text-t2">
              Las cuentas quedaron en cero con {lastKind} <b className="text-t1">{last.title.replace(/^(Pago|Cruce|Deuda|Gasto):\s*/i, "")}</b> del {format(last.date, "d 'de' MMMM yyyy", { locale: es })}.
              {parts.length > 0 && <> En total llevan {parts.join(', ').replace(/, ([^,]*)$/, ' y $1')}.</>}
            </p>
          ) : (
            <p className="text-sm leading-snug text-t2">Todavía no hay movimientos en este grupo.</p>
          )}
          <p className="text-xs leading-snug text-t3">Cuando alguien registre un gasto compartido, aquí verás quién le debe a quién y de qué compra viene.</p>
        </div>
        {book.length > 0 && (
          <button type="button" onClick={() => setView('cronologia')} className="flex-shrink-0 self-start rounded-full border border-line bg-s1 px-4 py-2 text-sm font-semibold text-t1 transition hover:bg-s2 sm:self-center">
            Ver la cronología
          </button>
        )}
      </div>
    )
  }

  const pendingView = () => {
    const owe = groups.filter((g) => g.from === me)
    const owed = groups.filter((g) => g.to === me)
    const rest = groups.filter((g) => g.from !== me && g.to !== me)
    if (groups.length === 0) return settledView()
    const block = (title: string, hint: string, list: OpenGroup[], tone: string) => list.length > 0 && (
      <div className="stagger space-y-2">
        <p className={clsx('text-[11px] font-bold', tone)}>{title}</p>
        <p className="text-[11px] leading-snug text-t2">{hint}</p>
        {list.map(groupCard)}
      </div>
    )
    return (
      <div className="space-y-4">
        {block('Lo que debes', 'Cada deuda con la compra de la que viene. Con "Ver en la cronología" ves cómo se llegó a ella.', owe, 'text-amber-300/80')}
        {block('Lo que te deben', 'Lo que otros te deben y de qué compra viene.', owed, 'text-sky-300/80')}
        {block('Entre otros del grupo', 'Deudas entre los demás integrantes.', rest, 'text-t2')}
        {owe.length === 0 && owed.length === 0 && <p className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 text-xs text-emerald-500">Tú estás al día: no debes ni te deben nada.</p>}
      </div>
    )
  }

  // ── references between a crossing and the debts it crossed ──
  const [flash, setFlash] = useState<string | null>(null)
  /** Scrolls to a movement of the book and lights it up for a moment (the filter is cleared if it hides it). */
  const jumpTo = (id: string) => {
    const go = () => {
      const el = document.getElementById(`mov-${id}`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setFlash(id)
      window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1800)
    }
    if (view === 'cronologia' && shown.some((x) => x.id === id)) go()
    else { setView('cronologia'); setWho(null); setType('all'); window.setTimeout(go, 160) }
  }
  /** For each movement that was crossed: the crossings that touched it. */
  const crossedBy = useMemo(() => {
    const out = new Map<string, { id: string; amount: number; other: string }[]>()
    for (const c of book) {
      if (c.kind !== 'cross' || !c.refs) continue
      c.refs.forEach((r, i) => out.set(r.target, [...(out.get(r.target) ?? []), { id: c.id, amount: c.amount, other: c.refs![1 - i].concept }]))
    }
    return out
  }, [book])
  /** A span that acts as a button (these sit inside the card, which is a button itself). */
  const tap = (fn: () => void) => ({
    role: 'button' as const,
    tabIndex: 0,
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); fn() },
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fn() } },
  })

  /**
   * A crossing. Folded it is as short as the rest: only where the accounts were left ("Después"); unfolded, the two
   * debts it set against each other, each one a link to its movement.
   */
  const crossBody = (m: Movement) => {
    const open = openId === m.id
    const toggle = (
      <span {...tap(() => toggleOpen(m.id))} aria-expanded={open} className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 transition hover:bg-white/5 hover:text-sky-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
        {open ? 'Ocultar cruce' : 'Ver qué se cruzó'} <ChevronDown size={12} className={clsx('transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </span>
    )
    if (!open) {
      return (
        <div className="mt-2 hidden justify-end border-t border-white/[0.06] pt-2 sm:flex">{toggle}</div>
      )
    }
    const refCard = (r: NonNullable<Movement['refs']>[number]) => (
      <span key={r.target} {...tap(() => jumpTo(r.target))} className="flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg border border-sky-400/25 bg-sky-500/[0.06] px-2.5 py-2 text-left transition hover:border-sky-400/60 hover:bg-sky-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400" title="Ir a este movimiento">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold text-t1">{r.concept}</span>
          <ArrowUpRight size={12} className="flex-shrink-0 text-sky-300" aria-hidden="true" />
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-t3">
          {face(r.from, 16)}<span className="font-semibold text-t1">{name(r.from)}</span>
          <ArrowRight size={10} className="opacity-60" aria-label="le debía a" />
          {face(r.to, 16)}<span className="font-semibold text-t1">{name(r.to)}</span>
        </span>
        <span className="text-[10px] text-t2">{format(r.date, 'd MMM yyyy', { locale: es })} · debía <span className="font-mono font-semibold text-t1">{formatCOP(r.debtAmount)}</span></span>
      </span>
    )
    return (
      <div className="mt-2.5 space-y-2.5 border-t border-white/[0.06] pt-2.5 pl-[26px]">
        <p className="text-[11px] text-t2">Cada uno descuenta <span className="font-mono font-semibold text-sky-300">{formatCOP(m.amount)}</span> de lo que le debía al otro.</p>
        {m.refs && m.refs.length === 2 && (
          <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr]">
            {refCard(m.refs[0])}
            <span className="flex items-center justify-center text-sky-300" aria-hidden="true"><ArrowLeftRight size={16} className="rotate-90 sm:rotate-0" /></span>
            {refCard(m.refs[1])}
          </div>
        )}
        <div className="hidden justify-end sm:flex">{toggle}</div>
      </div>
    )
  }

  /** On a debt or expense that was crossed: a chip for each crossing, linking back to it. */
  const crossChips = (m: Movement) => {
    const list = crossedBy.get(m.id)
    if (!list || list.length === 0) return null
    return (
      <div className="mt-1.5 flex flex-wrap gap-1.5 pl-[26px]">
        {list.map((c) => (
          <span key={c.id} {...tap(() => jumpTo(c.id))} className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/[0.08] px-2 py-0.5 text-[10px] text-sky-200 transition hover:bg-sky-500/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400" title={`Se cruzó ${formatCOP(c.amount)} con «${c.other}»: ver el cruce`}>
            <GitMerge size={11} className="flex-shrink-0" aria-hidden="true" />
            <span>Cruzado <span className="font-mono font-bold">{formatCOP(c.amount)}</span></span>
            <ArrowUpRight size={10} className="flex-shrink-0 opacity-70" aria-hidden="true" />
          </span>
        ))}
      </div>
    )
  }

  /**
   * Whether an expense or a debt is paid: the same states and colours as the other views ("Pagada", "Pendiente",
   * "Por vencer", "Vencida", "Cruzada", "Compensada"), with what is still owed while it is not closed.
   */
  const statusChip = (m: Movement) => {
    if (m.status === undefined || (m.kind !== 'expense' && m.kind !== 'debt')) return null
    // a shared expense nobody owes anything on yet because someone has to confirm what they put in
    const waiting = m.kind === 'expense' && m.lines.length === 0 && (m.pendingBy ?? []).length > 0
    const meta = STATUS_META[m.status]
    const closed = m.status === 'settled' || m.status === 'netted' || m.status === 'crossed'
    return (
      <span className={clsx('inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-bold', meta.chip)}>
        {closed && !waiting && <Check size={10} aria-hidden="true" />}
        {waiting ? 'Por confirmar' : meta.label}
        {!closed && (m.left ?? 0) > 0 && !waiting && <span className="font-mono normal-case tracking-normal opacity-90">· quedan {formatCOP(m.left!)}</span>}
      </span>
    )
  }

  /** What the viewer can do with a movement, as small buttons on its card. */
  const actionsOf = (m: Movement) => {
    const btn = (label: string, Icon: typeof Pencil, onClick: () => void, tone: 'edit' | 'danger') => (
      <button key={label} type="button" onClick={onClick} title={label} aria-label={`${label}: ${m.title}`}
        className={clsx('rounded-lg p-1.5 text-t2 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400', tone === 'danger' ? 'hover:bg-red-500/10 hover:text-red-400' : 'hover:bg-brand-500/10 hover:text-brand-300')}>
        <Icon size={14} />
      </button>
    )
    const out: React.ReactNode[] = []
    if (m.kind === 'payment') {
      if (m.receipt === 'pending' && m.to === me && onConfirmReceipt) {
        out.push(<button key="receive" type="button" onClick={() => onConfirmReceipt(m)} className="whitespace-nowrap rounded-md border border-emerald-400/50 bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/25">Confirmar recibido</button>)
      }
      const myPayment = (m.abonoIds?.length ?? 0) > 0 && (m.registrants ?? []).length > 0 && (m.registrants ?? []).every((r) => r === me)
      // a crossing with a fixed expense is corrected from that payment (here only removed: the fixed payment follows)
      const crossingOfFixed = (m.abonoIds ?? []).some((id) => (debts as any[]).some((d) => d.id === id && d.crossFixed))
      if (onEditPayment && myPayment && !crossingOfFixed) out.push(btn('Corregir la fecha o las notas de este pago', Pencil, () => onEditPayment(m), 'edit'))
      if (onDeletePayment && myPayment) out.push(btn('Eliminar este pago', Trash2, () => onDeletePayment(m), 'danger'))
    }
    if (m.kind === 'expense' && m.expenseId) {
      if (onEditExpense) out.push(btn('Corregir este gasto', Pencil, () => onEditExpense(m.expenseId!), 'edit'))
      // it can only be deleted while it has made no debts (otherwise it is corrected, which keeps the payments made)
      if (onDeleteExpense && m.lines.length === 0) out.push(btn('Eliminar gasto (aún no tiene movimientos)', Trash2, () => onDeleteExpense(m.expenseId!, m.title), 'danger'))
    }
    if (m.kind === 'debt' && m.debt && onEditDebt && m.debt.registeredBy === me && !m.debt.expenseId) out.push(btn('Corregir este registro', Pencil, () => onEditDebt(m.debt!), 'edit'))
    if (m.kind === 'debt' && m.debt && onDeleteDebt) out.push(btn('Eliminar este registro', Trash2, () => onDeleteDebt(m.debt!), 'danger'))
    return out.length > 0 ? <span className="flex items-center gap-1">{out}</span> : null
  }

  /** The state of a movement in words: who still has to confirm, whether the receiver got a payment, where it came from. */
  const stateOf = (m: Movement) => {
    if (m.kind === 'payment' && m.fixedCross) return []
    if (m.kind === 'payment') {
      const acc = m.accountId ? accountName?.(m.accountId) : null
      return [m.receipt === 'confirmed' ? 'recibido ✓' : m.receipt === 'pending' ? `por confirmar por ${name(m.to!)}` : '', acc ? `desde ${acc}` : ''].filter(Boolean)
    }
    if (m.kind === 'expense') {
      if ((m.pendingBy ?? []).length > 0) return [`esperando que confirme ${m.pendingBy!.map(name).join(', ')}`]
      if (m.lines.length === 0 && !m.declined) return ['nadie quedó debiendo']
    }
    return []
  }

  /**
   * The left half of a movement's card: how the debt moved — where each pair it touched was left right after it, one
   * chip per direction, stacked. (The right half is the detail: what it is, who paid, how it was split.)
   */
  const afterColumn = (m: Movement) => (
    <div className="border-t border-white/[0.06] px-3 py-2 md:order-first md:p-3 md:w-[17rem] md:flex-shrink-0 md:border-r md:border-t-0">
      <p className="mb-2 hidden text-[11px] font-bold text-t2 md:block">Cómo queda la deuda</p>
      <div className="flex flex-wrap items-start gap-1.5 md:flex-col">{afterChips(m)}</div>
    </div>
  )

  /**
   * A shared expense: folded, only where the accounts were left ("Después"); unfolded, the whole path as a small tree —
   * 1) who paid, 2) how it was split, 3) what each one has to pay, 4) where the accounts were left.
   */
  const expenseBody = (m: Movement) => {
    if (!hasDetail(m)) return null
    const open = openId === m.id
    // the card is itself a button, so the toggle is a span acting as one
    const toggle = (
      <span
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); toggleOpen(m.id) }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleOpen(m.id) } }}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-brand-300 transition hover:bg-white/5 hover:text-brand-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
      >
        {open ? 'Ocultar reparto' : 'Ver cómo se repartió'} <ChevronDown size={12} className={clsx('transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </span>
    )
    if (!open) {
      return (
        <div className="mt-2 hidden justify-end border-t border-white/[0.06] pt-2 sm:flex">{toggle}</div>
      )
    }

    const parts = (m.split ?? []).filter((x) => x.share > 0 || x.paid > 0)
    const payers = parts.filter((x) => x.paid > 0).sort((a, b) => b.paid - a.paid)
    const sharers = parts.filter((x) => x.share > 0)
    const total = sharers.reduce((t, x) => t + x.share, 0) || m.amount
    const paidTotal = payers.reduce((t, x) => t + x.paid, 0) || m.amount
    const owing = new Set(m.lines.map((l) => l.from))
    const covered = sharers.filter((x) => !owing.has(x.uid))
    const tone = (l: { from: string; to: string }) => (l.from === me ? 'border-amber-400/30 bg-amber-500/[0.08]' : l.to === me ? 'border-sky-400/30 bg-sky-500/[0.08]' : 'border-white/10 bg-white/[0.03]')

    return (
      <div className="relative mt-2.5 space-y-3 border-t border-white/[0.06] pt-2.5 pl-[26px]">
        <span className="absolute left-[9px] top-6 bottom-10 w-px bg-brand-400/25" aria-hidden="true" />

        {branch(1, 'Quién pagó', payers.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {payers.map((x) => (
              <li key={x.uid} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/[0.08] py-0.5 pl-1 pr-2.5 text-[11px]">
                {face(x.uid)}
                <span className="font-semibold text-t1">{name(x.uid)}</span>
                <span className="text-t2">puso</span>
                <span className="font-mono font-bold tabular-nums text-emerald-300">{formatCOP(x.paid)}</span>
                {payers.length > 1 && <span className="text-[10px] text-t2">({pctOf(x.paid, paidTotal)}%)</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-[11px] text-t2">{m.from ? `${name(m.from)} puso ${formatCOP(m.amount)}` : 'Lo pagaron entre varios'}</p>)}

        {sharers.length > 0 && branch(2, <>Cómo se repartió{m.splitMode && SPLIT_MODE[m.splitMode] ? <span className="font-medium normal-case tracking-normal text-t2"> · {SPLIT_MODE[m.splitMode]}</span> : null}</>, (
          <ul className="space-y-1">
            {sharers.map((x) => (
              <li key={x.uid} className="flex items-center gap-2 text-[11px]">
                <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: colorOf(x.uid) }} aria-hidden="true" />
                {face(x.uid, 16)}
                <span className="min-w-0 flex-1 truncate font-semibold text-t1">{name(x.uid)}</span>
                <span className="font-mono text-t2">{pctOf(x.share, total)}%</span>
                <span className="w-24 text-right font-mono font-bold tabular-nums text-t1">{formatCOP(x.share)}</span>
              </li>
            ))}
          </ul>
        ))}

        {(m.lines.length > 0 || covered.length > 0) && branch(3, 'Cuánto le toca a cada uno', (
          <ul className="space-y-1.5">
            {m.lines.map((l, i) => (
              <li key={i} className={clsx('flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px]', tone(l))}>
                {face(l.from)}
                <span className="min-w-0 truncate font-semibold text-t1">{name(l.from)}</span>
                <span className="flex-shrink-0 text-t2">le debe a</span>
                {face(l.to)}
                <span className="min-w-0 flex-1 truncate font-semibold text-t1">{name(l.to)}</span>
                <span className="font-mono text-xs font-bold tabular-nums text-t1">{formatCOP(l.amount)}</span>
              </li>
            ))}
            {covered.map((x) => (
              <li key={x.uid} className="flex items-center gap-2 px-1 text-[11px] text-emerald-300">
                {face(x.uid, 16)}
                <Check size={12} aria-hidden="true" />
                <span><span className="font-semibold">{name(x.uid)}</span> ya cubrió su parte, no debe nada</span>
              </li>
            ))}
          </ul>
        ))}

        <div className="hidden justify-end sm:flex">{toggle}</div>
      </div>
    )
  }

  return (
    <div className="space-y-5 p-4 sm:p-5">

      {/* the paths: only when something is owed (the band above already says when the group is settled) */}
      {report.plan.length > 0 && <section className="space-y-2">
        <p className="flex items-center gap-1.5 font-pixel text-[11px] font-bold text-brand-400"><Sparkles size={12} /> Caminos</p>
        {paths.length > 0 && <p className="text-[11px] leading-snug text-t2">Las formas de saldar desde como están las cuentas hoy. Elige una, mira cómo quedarían y confirma. Después aparecen los caminos que queden.</p>}
        {/* something is still owed but there is nothing to do from here: the one who owes registers their own payment */}
        {report.plan.length > 0 && paths.length === 0 && (
          <ul className="space-y-1.5 rounded-xl border border-sky-400/25 bg-sky-500/[0.07] p-3">
            {report.plan.map((l) => (
              <li key={`${l.from}>${l.to}`} className="text-xs leading-snug text-t1">
                Falta que <strong>{name(l.from)}</strong> le pague <strong className="font-mono">{formatCOP(l.amount)}</strong> a {name(l.to)}.
                {l.to === me && ' Cuando registre el pago, te llega para confirmarlo.'}
              </li>
            ))}
          </ul>
        )}
        {mine.length === 0 && others.length > 0 && (
          <p className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 text-xs text-emerald-500">Estás al día. Abajo están los caminos de los demás.</p>
        )}
        <div className="stagger space-y-2">{mine.map(pathCard)}</div>
        {others.length > 0 && (
          <div className="space-y-2">
            <button type="button" onClick={() => setShowOthers((v) => !v)} className="flex items-center gap-1 text-xs font-semibold text-t2 hover:text-white">
              <ChevronDown size={13} className={clsx('transition-transform', showOthers && 'rotate-180')} /> Otros caminos del grupo ({others.length})
            </button>
            {showOthers && <div className="stagger space-y-2">{others.map(pathCard)}</div>}
          </div>
        )}
      </section>}

      {/* the book: two readings of the same thing */}
      <section className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Cómo ver los movimientos">
          {([
            ['pendiente', 'Lo pendiente', 'Qué se debe hoy y de qué compra viene'],
            ['cronologia', 'Cronología', 'Todo lo que pasó, día por día'],
          ] as const).map(([k, label, hint]) => (
            <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
              className={clsx('min-w-0 flex-1 rounded-2xl border px-4 py-2 text-left transition sm:flex-none sm:min-w-[11rem]', view === k ? 'border-transparent bg-acc text-on shadow-card' : 'border-line bg-s1 hover:bg-s2')}>
              <span className={clsx('block text-sm font-semibold', view === k ? 'text-on' : 'text-t1')}>{label}</span>
              <span className={clsx('block text-[11px] leading-snug', view === k ? 'text-on/85' : 'text-t2')}>{hint}</span>
            </button>
          ))}
        </div>

        {view === 'pendiente' && <div key="pend" className="swap-in">{pendingView()}</div>}

        {view === 'cronologia' && (
          <div key="crono" className="swap-in space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1" role="group" aria-label="Qué mostrar">
                {([['all', 'Todo'], ['expense', 'Gastos y deudas'], ['payment', 'Pagos'], ['cross', 'Cruces']] as const).map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={type === k} onClick={() => setType(k)}
                    className={clsx('rounded-lg border px-2 py-1 text-[11px] font-semibold transition', type === k ? 'border-brand-400/60 bg-brand-500/15 text-brand-200' : 'border-white/10 text-t2 hover:text-white')}>
                    {label}
                  </button>
                ))}
              </div>
              {people.length > 1 && (
                <div className="flex flex-wrap gap-1" role="group" aria-label="Movimientos con">
                  {[null, ...people].map((u) => (
                    <button key={u ?? 'all'} type="button" aria-pressed={who === u} onClick={() => setWho(u)}
                      className={clsx('rounded-lg border px-2 py-1 text-[11px] font-semibold transition', who === u ? 'border-brand-400/60 bg-brand-500/15 text-brand-200' : 'border-white/10 text-t2 hover:text-white')}>
                      {u ? `Con ${nameOf(u)}` : 'Todos'}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-[11px] leading-snug text-t2">Se lee de arriba (lo más reciente) hacia abajo (lo más antiguo). Cada tarjeta es algo que cambió lo que alguien le debe a alguien, y debajo queda cómo quedó cada pareja después.</p>
        {shown.length === 0 ? (
          <p className="py-8 text-center text-xs text-t2">Aún no hay movimientos.</p>
        ) : (
          // like Mi dinero's timeline: one node per day (its number, coloured by the day's biggest movement), the day's
          // movements as cards under it, newest first, and a "Hoy" marker where today falls
          <ol className="stagger relative space-y-3">
            <span className="absolute left-[11px] top-2 bottom-2 w-px bg-white/15" aria-hidden />
            {(() => {
              const byDay = new Map<number, Movement[]>()
              for (const m of shown) {
                const k = new Date(m.date.getFullYear(), m.date.getMonth(), m.date.getDate()).getTime()
                byDay.set(k, [...(byDay.get(k) ?? []), m])
              }
              const days = [...byDay.keys()].sort((a, b) => b - a)
              const now = new Date()
              const todayKey = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
              const markerBefore = days.find((d) => d <= todayKey) ?? null
              const marker = (
                <li className="relative pl-9 py-1">
                  <span className="absolute left-[7px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-brand-400 ring-4 ring-brand-400/20" />
                  <span className="text-[11px] font-bold text-brand-300">Hoy · {format(now, "d 'de' MMMM", { locale: es })}</span>
                </li>
              )
              return (
                <>
                  {days.map((day) => {
                    const group = byDay.get(day)!
                    const lead = [...group].sort((a, b) => b.amount - a.amount)[0]
                    const date = new Date(day)
                    return (
                      <Fragment key={day}>
                        {markerBefore === day && marker}
                        <li className="relative pl-9">
                          <span className="absolute left-0 top-1 w-6 h-6 rounded-full flex items-center justify-center border-2 bg-s1" style={{ borderColor: KIND[lead.kind].color }}>
                            <span className="text-[10px] font-mono font-bold text-white">{date.getDate()}</span>
                          </span>
                          <p className="mb-1.5 text-[11px] first-letter:uppercase text-t2">{format(date, "EEEE d 'de' MMMM yyyy", { locale: es })}</p>
                          <div className="space-y-1.5">
                            {group.map((m) => {
                              // a fixed crossed against a debt moved no money: it looks like a crossing, not a payment
                              const k = KIND[m.fixedCross ? 'cross' : m.kind]
                              const Icon = k.icon
                              const who = m.kind === 'payment' && m.fixedCross ? `${name(m.to!)} tenía que pagarle ${m.fixedCross.concept} a ${name(m.from!)}: se descontó de lo que ${name(m.from!)} le debe · no se movió dinero`
                                : m.kind === 'payment' ? `${name(m.from!)} le pagó a ${name(m.to!)}${m.registeredBy ? ` · lo registró ${name(m.registeredBy)}` : ''}`
                                : m.kind === 'debt' ? `${name(m.from!)} le debe a ${name(m.to!)}`
                                : m.kind === 'cross' ? `${formatCOP(m.amount)} compensados entre ${name(m.lines[0].from)} y ${name(m.lines[0].to)} · no se movió dinero`
                                : m.from ? `Lo pagó ${name(m.from)}` : 'Lo pagaron entre varios'
                              return (
                                // the card itself opens nothing: what it has to show is in it (the receipt, the split, the crossing)
                                <div
                                  key={m.id}
                                  id={`mov-${m.id}`}
                                  className={clsx('flex w-full flex-col overflow-hidden rounded-lg border bg-s2 text-left transition-all md:flex-row [border-color:var(--row-border)]', flash === m.id && 'ring-2 ring-brand-400/80 ring-offset-2 ring-offset-s1')}
                                  style={{ '--row-border': k.color + '66' } as React.CSSProperties}
                                >
                                  <div className="min-w-0 flex-1 px-3 py-2.5">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                      <Icon size={16} className="mt-0.5 flex-shrink-0" style={{ color: k.color }} aria-hidden="true" />
                                      <div className="min-w-0 flex-1">
                                        <p className="flex items-baseline justify-between gap-2">
                                          <span className="truncate text-sm font-semibold text-t1">{m.title}</span>
                                          <span className="flex-shrink-0 font-mono text-sm font-bold tabular-nums text-t1 sm:hidden">{formatCOP(m.amount)}</span>
                                        </p>
                                        {statusChip(m) && <p className="mt-1">{statusChip(m)}</p>}
                                        {/* who paid on the left; on a phone, the little buttons at the end of that same line */}
                                        <div className="mt-1 flex items-end justify-between gap-2">
                                          <p className="min-w-0 flex-1 text-[10px] leading-snug text-t2">{[who, ...stateOf(m)].join(' · ')}</p>
                                          <span className="-mb-1 -mr-1.5 flex flex-shrink-0 items-center gap-0.5 sm:hidden">
                                            {m.attachmentId && <AttachmentButton compact attachmentId={m.attachmentId} />}
                                            {actionsOf(m)}
                                            {((m.kind === 'expense' && hasDetail(m)) || m.kind === 'cross') && (
                                              <button type="button" onClick={() => toggleOpen(m.id)} aria-expanded={openId === m.id} aria-label={openId === m.id ? 'Ocultar detalle' : m.kind === 'cross' ? 'Ver qué se cruzó' : 'Ver cómo se repartió'}
                                                className="rounded-lg p-1.5 text-brand-300 transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
                                                <ChevronDown size={16} className={clsx('transition-transform', openId === m.id && 'rotate-180')} aria-hidden="true" />
                                              </button>
                                            )}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                    <span className="hidden flex-shrink-0 items-center gap-2 sm:flex">
                                      {m.attachmentId && <AttachmentButton compact attachmentId={m.attachmentId} />}
                                      <span className="font-mono text-sm font-bold tabular-nums text-t1">{formatCOP(m.amount)}</span>
                                      <span className="w-[7.5rem] whitespace-nowrap rounded-md border px-2 py-1 text-center text-[11px] font-bold" style={{ backgroundColor: k.color + '26', color: k.color, borderColor: k.color + '66' }}>{k.label}</span>
                                      {actionsOf(m)}
                                    </span>
                                  </div>
                                  {m.kind === 'expense' && m.declined && (
                                    <p className="mt-2 ml-[26px] rounded-md border border-red-400/30 bg-red-500/10 px-2 py-1.5 text-[11px] text-red-200">
                                      Alguien rechazó su aporte: las deudas que dependían de él no se crearon y el reparto quedó incompleto. Elimina este gasto y vuelve a registrarlo con los datos correctos.
                                    </p>
                                  )}
                                  {crossChips(m)}
                                  {m.kind === 'expense' && expenseBody(m)}
                                  {m.kind === 'cross' && crossBody(m)}
                                  </div>
                                  {afterColumn(m)}
                                </div>
                              )
                            })}
                          </div>
                        </li>
                      </Fragment>
                    )
                  })}
                  {markerBefore === null && days.length > 0 && marker}
                </>
              )
            })()}
          </ol>
        )}
          </div>
        )}
      </section>

      {/* confirming a path, with a preview of how things would be left */}
      <Modal open={!!picked} onClose={() => !running && setPicked(null)} title={picked?.title ?? ''}>
        {picked && (() => {
          const after = linesAfter(report, picked)
          const mineAfter = after.filter((l) => l.from === me || l.to === me)
          return (
            <div className="space-y-4">
              <p className="text-sm leading-snug text-t3">{picked.description}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-s2 p-3">
                  <p className="mb-1.5 text-[11px] font-bold text-t2">Hoy</p>
                  <ul className="space-y-1">{picked.before.map((l) => lineRow(l, l.from === me ? 'out' : l.to === me ? 'in' : 'plain'))}</ul>
                </div>
                <div className="rounded-xl border border-brand-400/30 bg-brand-500/[0.06] p-3">
                  <p className="mb-1.5 text-[11px] font-bold text-brand-300">Después</p>
                  {picked.after.length === 0
                    ? <p className="text-xs font-semibold text-emerald-300">Saldado: no queda nada entre ellos.</p>
                    : <ul className="space-y-1">{picked.after.map((l) => lineRow(l, l.from === me ? 'out' : l.to === me ? 'in' : 'plain'))}</ul>}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-s1 p-3">
                <p className="mb-1.5 text-[11px] font-bold text-t2">Así quedan tus cuentas</p>
                {mineAfter.length === 0
                  ? <p className="text-xs font-semibold text-emerald-300">Quedas al día en este grupo.</p>
                  : <ul className="space-y-1">{mineAfter.map((l) => lineRow(l, l.from === me ? 'out' : 'in'))}</ul>}
              </div>
              {(picked.kind === 'pay' || picked.kind === 'plan-pay') && (
                <p className="text-[11px] text-t2">Al continuar se abre el pago ya lleno: ahí eliges la cuenta y la fecha, y adjuntas el comprobante si quieres.</p>
              )}
              <div className="modal-actions flex gap-2">
                <Button type="button" variant="secondary" className="flex-1" disabled={running} onClick={() => setPicked(null)}>Elegir otro</Button>
                <Button type="button" notched className="flex-1" disabled={running} onClick={confirm}>
                  {running ? 'Aplicando…' : picked.kind === 'pay' || picked.kind === 'plan-pay' ? 'Continuar al pago' : 'Confirmar'}
                </Button>
              </div>
            </div>
          )
        })()}
      </Modal>
    </div>
  )
}
