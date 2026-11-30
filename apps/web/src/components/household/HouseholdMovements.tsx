import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ArrowRight, ChevronDown, Coins, GitMerge, Network, Receipt, ShoppingBag, Sparkles } from 'lucide-react'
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
  const name = (uid: string) => (uid === me ? 'Tú' : nameOf(uid))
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

  const pairChips = (m: Movement) => m.after.map((s) => {
    const lines = [s.aOwes > 0 ? `${name(s.a)} → ${name(s.b)} ${formatCOP(s.aOwes)}` : null, s.bOwes > 0 ? `${name(s.b)} → ${name(s.a)} ${formatCOP(s.bOwes)}` : null].filter(Boolean)
    return (
      <span key={`${s.a}|${s.b}`} className="inline-flex flex-wrap items-center gap-x-2 rounded-md border border-white/10 bg-[#0a1f2f] px-2 py-1 font-mono text-[10px] text-[#c7ccd1]">
        <span className="font-sans font-semibold text-[#8a929a]">Después:</span>
        {lines.length ? lines.join(' · ') : `${name(s.a)} y ${name(s.b)} a mano`}
      </span>
    )
  })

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
          <ol className="relative space-y-3 pl-5">
            <span className="absolute left-[5px] top-1.5 bottom-1.5 w-px bg-white/15" aria-hidden />
            {shown.map((m) => {
              const k = KIND[m.kind]
              const Icon = k.icon
              const who = m.kind === 'payment' ? `${name(m.from!)} le pagó a ${name(m.to!)}${m.registeredBy ? ` · lo registró ${name(m.registeredBy)}` : ''}`
                : m.kind === 'debt' ? `${name(m.from!)} le debe a ${name(m.to!)}`
                : m.kind === 'cross' ? `${m.lines[0]?.concept ?? ''} ↔ ${m.lines[1]?.concept ?? ''}`
                : m.from ? `Lo pagó ${name(m.from)}` : 'Lo pagaron entre varios'
              return (
                <li key={m.id} className="relative">
                  <span className="absolute -left-5 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#0a1f2f]" style={{ backgroundColor: k.color }} aria-hidden />
                  <button type="button" onClick={() => m.debt && onSelectDebt(m.debt)} disabled={!m.debt} className="w-full text-left disabled:cursor-default">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: k.color }}><Icon size={12} /> {k.label}</p>
                        <p className="truncate text-sm font-semibold text-[#f3f5f6]">{m.title}</p>
                        <p className="text-[10px] text-[#8a929a]">{format(m.date, "d MMM yyyy", { locale: es })} · {who}</p>
                      </div>
                      <span className="flex-shrink-0 font-mono text-xs font-bold text-[#f3f5f6]">{formatCOP(m.amount)}</span>
                    </div>
                    {m.kind === 'expense' && m.lines.length > 0 && (
                      <ul className="mt-1 space-y-0.5">
                        {m.lines.map((l, i) => <li key={i} className="text-[11px] text-[#9aa4ac]">{name(l.from)} le debe a {name(l.to)} <span className="font-mono text-[#dcf1eb]">{formatCOP(l.amount)}</span></li>)}
                      </ul>
                    )}
                    {m.kind === 'cross' && <p className="mt-1 text-[11px] text-[#9aa4ac]">Se compensaron {formatCOP(m.amount)} entre {name(m.lines[0].from)} y {name(m.lines[0].to)}. No se movió dinero.</p>}
                    <div className="mt-1.5 flex flex-wrap gap-1">{pairChips(m)}</div>
                  </button>
                </li>
              )
            })}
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
