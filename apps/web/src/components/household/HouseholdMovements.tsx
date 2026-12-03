import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ArrowRight, Check, ChevronDown, Coins, GitMerge, Network, Receipt, ShoppingBag, Sparkles } from 'lucide-react'
import { clsx } from 'clsx'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { formatCOP } from '@/shared'
import type { HouseholdReport } from './report'
import { householdPaths, linesAfter, type Line, type Path } from './paths'
import { householdMovements, type Movement } from './movements'
import type { Rec } from './ledger'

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
  onSelectDebt: (d: Rec) => void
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
export function HouseholdMovements({ report, netReport, expenses, debts, crossings, members, me, isGuest, nameOf, photoOf, colorOf, onRun, onSelectDebt }: Props) {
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
  const shown = who ? book.filter((m) => m.after.some((s) => s.a === who || s.b === who)) : book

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
      <span className="truncate text-[#dcf1eb]">{name(l.from)}</span>
      <ArrowRight size={11} className="flex-shrink-0 text-[#8a929a]" aria-label="le debe a" />
      <Avatar name={nameOf(l.to)} photoURL={photoOf(l.to)} color={colorOf(l.to)} size={18} className="!ring-white/15 flex-shrink-0" />
      <span className="min-w-0 flex-1 truncate text-[#dcf1eb]">{name(l.to)}</span>
      <span className={clsx('flex-shrink-0 font-mono font-bold', tone === 'out' ? 'text-amber-300' : tone === 'in' ? 'text-sky-300' : 'text-[#f3f5f6]')}>{formatCOP(l.amount)}</span>
    </li>
  )

  const pathCard = (p: Path) => {
    const Icon = PATH_ICON[p.kind]
    return (
      <button
        key={p.id}
        type="button"
        onClick={() => setPicked(p)}
        className="w-full rounded-xl border border-white/10 bg-[#0d263a] p-3 text-left transition hover:border-brand-400/50 hover:bg-brand-500/[0.06]"
      >
        <div className="flex items-start gap-2.5">
          <span className={clsx('mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border', p.kind === 'cross-pair' || p.kind === 'cross-household' ? 'border-sky-400/30 bg-sky-500/10 text-sky-300' : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300')}>
            <Icon size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-[#f3f5f6]">{p.title}</span>
              <span className="flex-shrink-0 font-mono text-xs font-bold text-brand-300">{formatCOP(p.amount)}</span>
            </span>
            <span className="mt-0.5 block text-[11px] leading-snug text-[#9aa4ac]">{p.description}</span>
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
            <Avatar name={nameOf(s.a)} photoURL={photoOf(s.a)} color={colorOf(s.a)} size={18} className="!ring-[#0d263a] !ring-2" />
            <Avatar name={nameOf(s.b)} photoURL={photoOf(s.b)} color={colorOf(s.b)} size={18} className="!ring-[#0d263a] !ring-2" />
          </span>
          <Check size={12} aria-hidden="true" /> {name(s.a)} y {name(s.b)} a mano
        </span>
      )]
    }
    return dirs.map((d) => {
      const tone = d.from === me ? 'border-amber-400/30 bg-amber-500/[0.08] text-amber-200' : d.to === me ? 'border-sky-400/30 bg-sky-500/[0.08] text-sky-200' : 'border-white/10 bg-white/[0.04] text-[#dcf1eb]'
      return (
        <span key={`${d.from}>${d.to}`} title={`${name(d.from)} le debe a ${name(d.to)} ${formatCOP(d.amount)}`} className={clsx('inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-1 pr-2.5 text-[11px]', tone)}>
          {face(d.from)}
          <span className="font-semibold">{name(d.from)}</span>
          <ArrowRight size={11} className="opacity-60" aria-label="le debe a" />
          {face(d.to)}
          <span className="font-semibold">{name(d.to)}</span>
          <span className="font-mono font-bold tabular-nums">{formatCOP(d.amount)}</span>
        </span>
      )
    })
  })

  /** One branch of the tree: a numbered node on the trunk, its title, and what hangs from it. */
  const branch = (n: number, title: ReactNode, body: ReactNode) => (
    <div className="relative">
      <span className="absolute -left-[26px] top-0 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-brand-400/50 bg-[#0d263a] font-mono text-[9px] font-bold text-brand-300" aria-hidden="true">{n}</span>
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#9aa4ac]">{title}</p>
      {body}
    </div>
  )

  const hasDetail = (m: Movement) => (m.split ?? []).some((x) => x.share > 0 || x.paid > 0) || m.lines.length > 0

  /** The foot of a movement that has no split: where its pair was left. */
  const afterRow = (m: Movement) => (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2">
      <span className="text-[10px] font-bold uppercase tracking-wider text-[#9aa4ac]">Después</span>
      {afterChips(m)}
    </div>
  )

  /**
   * A shared expense: folded, only where the accounts were left ("Después"); unfolded, the whole path as a small tree —
   * 1) who paid, 2) how it was split, 3) what each one has to pay, 4) where the accounts were left.
   */
  const expenseBody = (m: Movement) => {
    if (!hasDetail(m)) return <div className="pl-[26px]">{afterRow(m)}</div>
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
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2 pl-[26px]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#9aa4ac]">Después</span>
          {afterChips(m)}
          <span className="ml-auto">{toggle}</span>
        </div>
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
                <span className="font-semibold text-[#dcf1eb]">{name(x.uid)}</span>
                <span className="text-[#9aa4ac]">puso</span>
                <span className="font-mono font-bold tabular-nums text-emerald-300">{formatCOP(x.paid)}</span>
                {payers.length > 1 && <span className="text-[10px] text-[#8a929a]">({pctOf(x.paid, paidTotal)}%)</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-[11px] text-[#9aa4ac]">{m.from ? `${name(m.from)} puso ${formatCOP(m.amount)}` : 'Lo pagaron entre varios'}</p>)}

        {sharers.length > 0 && branch(2, <>Cómo se repartió{m.splitMode && SPLIT_MODE[m.splitMode] ? <span className="font-medium normal-case tracking-normal text-[#8a929a]"> · {SPLIT_MODE[m.splitMode]}</span> : null}</>, (
          <ul className="space-y-1">
            {sharers.map((x) => (
              <li key={x.uid} className="flex items-center gap-2 text-[11px]">
                <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: colorOf(x.uid) }} aria-hidden="true" />
                {face(x.uid, 16)}
                <span className="min-w-0 flex-1 truncate font-semibold text-[#dcf1eb]">{name(x.uid)}</span>
                <span className="font-mono text-[#8a929a]">{pctOf(x.share, total)}%</span>
                <span className="w-24 text-right font-mono font-bold tabular-nums text-[#f3f5f6]">{formatCOP(x.share)}</span>
              </li>
            ))}
          </ul>
        ))}

        {(m.lines.length > 0 || covered.length > 0) && branch(3, 'Cuánto le toca a cada uno', (
          <ul className="space-y-1.5">
            {m.lines.map((l, i) => (
              <li key={i} className={clsx('flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px]', tone(l))}>
                {face(l.from)}
                <span className="font-semibold text-[#f3f5f6]">{name(l.from)}</span>
                <span className="text-[#9aa4ac]">le debe a</span>
                {face(l.to)}
                <span className="min-w-0 flex-1 truncate font-semibold text-[#f3f5f6]">{name(l.to)}</span>
                <span className="font-mono text-xs font-bold tabular-nums text-[#f3f5f6]">{formatCOP(l.amount)}</span>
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

        {branch(4, 'Después · cómo quedan las cuentas', <div className="flex flex-wrap gap-1.5">{afterChips(m)}</div>)}

        <div className="flex justify-end">{toggle}</div>
      </div>
    )
  }

  return (
    <div className="space-y-5 p-4 sm:p-5">
      {/* where the viewer stands, each direction apart */}
      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300/80">Tú debes</p>
          <p className="font-mono text-lg font-bold text-amber-300">{formatCOP(myOwes.reduce((t, l) => t + l.amount, 0))}</p>
          {myOwes.map((l) => <p key={l.to} className="truncate text-[11px] text-[#c7ccd1]">a {name(l.to)} · {formatCOP(l.amount)}</p>)}
        </div>
        <div className="rounded-xl border border-sky-400/25 bg-sky-500/[0.06] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-sky-300/80">Te deben</p>
          <p className="font-mono text-lg font-bold text-sky-300">{formatCOP(myOwed.reduce((t, l) => t + l.amount, 0))}</p>
          {myOwed.map((l) => <p key={l.from} className="truncate text-[11px] text-[#c7ccd1]">{name(l.from)} · {formatCOP(l.amount)}</p>)}
        </div>
      </section>

      {/* the paths */}
      <section className="space-y-2">
        <p className="flex items-center gap-1.5 font-pixel text-[10px] font-bold uppercase tracking-widest text-brand-400"><Sparkles size={12} /> Caminos</p>
        <p className="text-[11px] leading-snug text-[#8a929a]">Las formas de saldar desde como están las cuentas hoy. Elige una, mira cómo quedarían y confirma. Después aparecen los caminos que queden.</p>
        {mine.length === 0 && others.length === 0 && (
          <p className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-300">✅ No hay nada por saldar en este hogar.</p>
        )}
        {mine.length === 0 && others.length > 0 && (
          <p className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 text-xs text-emerald-200">Tú estás al día. Abajo están los caminos de los demás.</p>
        )}
        <div className="space-y-2">{mine.map(pathCard)}</div>
        {others.length > 0 && (
          <div className="space-y-2">
            <button type="button" onClick={() => setShowOthers((v) => !v)} className="flex items-center gap-1 text-xs font-semibold text-[#9aa4ac] hover:text-white">
              <ChevronDown size={13} className={clsx('transition-transform', showOthers && 'rotate-180')} /> Otros caminos del hogar ({others.length})
            </button>
            {showOthers && <div className="space-y-2">{others.map(pathCard)}</div>}
          </div>
        )}
      </section>

      {/* the book */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-pixel text-[10px] font-bold uppercase tracking-widest text-brand-400">Libro de movimientos</p>
          {people.length > 1 && (
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Movimientos con">
              {[null, ...people].map((u) => (
                <button key={u ?? 'all'} type="button" role="tab" aria-selected={who === u} onClick={() => setWho(u)}
                  className={clsx('rounded-lg border px-2 py-1 text-[11px] font-semibold transition', who === u ? 'border-brand-400/60 bg-brand-500/15 text-brand-200' : 'border-white/10 text-[#9aa4ac] hover:text-white')}>
                  {u ? `Con ${nameOf(u)}` : 'Todos'}
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="text-[11px] leading-snug text-[#8a929a]">Cada cosa que cambió lo que alguien le debe a alguien, en orden, y cómo quedó cada pareja después. Toca uno para ver su deuda.</p>
        {shown.length === 0 ? (
          <p className="py-8 text-center text-xs text-[#8a929a]">Aún no hay movimientos.</p>
        ) : (
          // like Mi dinero's timeline: one node per day (its number, coloured by the day's biggest movement), the day's
          // movements as cards under it, newest first, and a "Hoy" marker where today falls
          <ol className="relative space-y-3">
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
                  <span className="text-[10px] font-bold uppercase tracking-widest text-brand-300">Hoy · {format(now, "d 'de' MMMM", { locale: es })}</span>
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
                          <span className="absolute left-0 top-1 w-6 h-6 rounded-full flex items-center justify-center border-2 bg-[#0a1f2f]" style={{ borderColor: KIND[lead.kind].color }}>
                            <span className="text-[10px] font-mono font-bold text-white">{date.getDate()}</span>
                          </span>
                          <p className="mb-1.5 text-[11px] capitalize text-[#8a929a]">{format(date, "EEEE d 'de' MMMM yyyy", { locale: es })}</p>
                          <div className="space-y-1.5">
                            {group.map((m) => {
                              const k = KIND[m.kind]
                              const Icon = k.icon
                              const who = m.kind === 'payment' ? `${name(m.from!)} le pagó a ${name(m.to!)}${m.registeredBy ? ` · lo registró ${name(m.registeredBy)}` : ''}`
                                : m.kind === 'debt' ? `${name(m.from!)} le debe a ${name(m.to!)}`
                                : m.kind === 'cross' ? `${m.lines[0]?.concept ?? ''} ↔ ${m.lines[1]?.concept ?? ''}`
                                : m.from ? `Lo pagó ${name(m.from)}` : 'Lo pagaron entre varios'
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => m.debt && onSelectDebt(m.debt)}
                                  disabled={!m.debt}
                                  className="interactive-icon w-full rounded-lg border bg-[#0d263a] px-3 py-2.5 text-left transition-colors disabled:cursor-default [border-color:var(--row-border)] enabled:hover:[border-color:var(--row-border-hover)]"
                                  style={{ '--row-border': k.color + '66', '--row-border-hover': k.color + 'cc' } as React.CSSProperties}
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex min-w-0 items-start gap-2.5">
                                      <Icon size={16} className="mt-0.5 flex-shrink-0" style={{ color: k.color }} aria-hidden="true" />
                                      <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-[#f3f5f6]">{m.title}</p>
                                        <p className="text-[10px] text-[#8a929a]">{who}</p>
                                      </div>
                                    </div>
                                    <span className="flex flex-shrink-0 items-center gap-2">
                                      <span className="font-mono text-sm font-bold tabular-nums text-[#f3f5f6]">{formatCOP(m.amount)}</span>
                                      <span className="hidden sm:inline-block w-[7.5rem] whitespace-nowrap rounded-md border px-2 py-1 text-center text-[9px] font-bold uppercase tracking-wider" style={{ backgroundColor: k.color + '26', color: k.color, borderColor: k.color + '66' }}>{k.label}</span>
                                    </span>
                                  </div>
                                  {m.kind === 'expense' && expenseBody(m)}
                                  {m.kind === 'cross' && <p className="mt-1 pl-[26px] text-[11px] text-[#9aa4ac]">Se compensaron {formatCOP(m.amount)} entre {name(m.lines[0].from)} y {name(m.lines[0].to)}. No se movió dinero.</p>}
                                  {m.kind !== 'expense' && <div className="pl-[26px]">{afterRow(m)}</div>}
                                </button>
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
      </section>

      {/* confirming a path, with a preview of how things would be left */}
      <Modal open={!!picked} onClose={() => !running && setPicked(null)} title={picked?.title ?? ''}>
        {picked && (() => {
          const after = linesAfter(report, picked)
          const mineAfter = after.filter((l) => l.from === me || l.to === me)
          return (
            <div className="space-y-4">
              <p className="text-sm leading-snug text-[#c7ccd1]">{picked.description}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-[#0d263a] p-3">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8a929a]">Hoy</p>
                  <ul className="space-y-1">{picked.before.map((l) => lineRow(l, l.from === me ? 'out' : l.to === me ? 'in' : 'plain'))}</ul>
                </div>
                <div className="rounded-xl border border-brand-400/30 bg-brand-500/[0.06] p-3">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-brand-300">Después</p>
                  {picked.after.length === 0
                    ? <p className="text-xs font-semibold text-emerald-300">Saldado: no queda nada entre ellos.</p>
                    : <ul className="space-y-1">{picked.after.map((l) => lineRow(l, l.from === me ? 'out' : l.to === me ? 'in' : 'plain'))}</ul>}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#0a1f2f] p-3">
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8a929a]">Así quedan tus cuentas</p>
                {mineAfter.length === 0
                  ? <p className="text-xs font-semibold text-emerald-300">Quedas al día en este hogar.</p>
                  : <ul className="space-y-1">{mineAfter.map((l) => lineRow(l, l.from === me ? 'out' : 'in'))}</ul>}
              </div>
              {(picked.kind === 'pay' || picked.kind === 'plan-pay') && (
                <p className="text-[11px] text-[#8a929a]">Al continuar se abre el pago ya lleno: ahí eliges la cuenta y la fecha, y adjuntas el comprobante si quieres.</p>
              )}
              <div className="flex gap-2">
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
