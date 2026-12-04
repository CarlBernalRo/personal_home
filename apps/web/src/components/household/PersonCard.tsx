import { type ReactNode, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronDown, ChevronRight, Clock, Coins, GitMerge, Info } from 'lucide-react'
import { clsx } from 'clsx'
import { Avatar } from '@/components/ui/Avatar'
import { IconTip } from '@/components/ui/IconTip'
import { Modal } from '@/components/ui/Modal'
import { formatCOP, remainingOf, isPendingDebt, inPaymentOrder } from '@/shared'
import { toDate, type Rec } from './ledger'
import type { PersonReport } from './report'
import { LedgerTable } from './LedgerTable'

/** Small info icon with a themed tooltip, used next to micro-labels. */
export function Tip({ text }: { text: string }) {
  return (
    <IconTip text={text}>
      <Info size={11} className="text-[#cfd9e0] hover:text-brand-300 transition" />
    </IconTip>
  )
}

const labelCls = 'font-pixel text-[9px] text-brand-400 uppercase tracking-widest font-bold flex items-center gap-1.5'

/** Expand / collapse with a CSS grid height animation. */
function ExpandSection({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows 220ms ease' }}>
      <div style={{ overflow: 'hidden' }}>{children}</div>
    </div>
  )
}

// ── Read-only compact row for settled debts / abonos ─────────────────────────
function StatusItem({ d, label, chip, onSelect }: { d: Rec; label: string; chip: string; onSelect: () => void }) {
  return (
    <button onClick={onSelect} className="w-full text-left py-2 px-2 border-b border-white/[0.06] last:border-0 group hover:bg-white/[0.04] rounded-lg transition-colors">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <div className="min-w-0">
          <p className="text-xs text-[#f0fae8] truncate">{d.concept}</p>
          <p className="text-[10px] font-mono text-[#cfd9e0]">{format(toDate(d.date), 'dd MMM yyyy', { locale: es })}</p>
        </div>
        <div className="flex items-center justify-between gap-2 sm:justify-end flex-shrink-0">
          <span className={clsx('text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md border', chip)}>{label}</span>
          <span className="text-xs font-semibold text-[#d3dde3] tabular-nums font-mono">{formatCOP(d.amount)}</span>
        </div>
      </div>
    </button>
  )
}

// ── Open debt with its progress and the Cruzar / Abonar actions ──────────────
function DebtItem({ d, canCross, canAbonar, creditor, onCross, onAbonar, onSelect }: {
  d: Rec; canCross: boolean; creditor: string | null; canAbonar: boolean; onCross: () => void; onAbonar: () => void; onSelect: () => void
}) {
  const crossed = (d.coverage?.crossed as number | undefined) ?? ((d.crossedAmount as number) || 0)
  // what covered it, each named for what it is: crossed, abonado to it, or compensated by what the debtor is owed
  const credit = (d.creditApplied as number) || 0
  const paidAbono = ((d.paidAbono as number) || 0) - credit
  const remaining = remainingOf(d)
  const dueDate = d.dueDate ? toDate(d.dueDate) : null
  const overdue = dueDate ? dueDate < new Date() : false
  const progress = d.amount > 0 ? Math.min(100, Math.round(((d.amount - remaining) / d.amount) * 100)) : 0

  return (
    <div className="py-3 border-b border-white/[0.06] last:border-0">
      <button onClick={onSelect} className="w-full text-left group">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3 mb-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#f0fae8] truncate group-hover:text-brand-300 transition">
              {d.concept}
              {d.loanId && <span className="ml-2 inline-block whitespace-nowrap align-middle text-[9px] font-bold uppercase tracking-wider text-amber-300 border border-amber-400/40 rounded px-1 py-0.5">préstamo</span>}
              {d.expenseId && <span className="ml-2 inline-block whitespace-nowrap align-middle text-[9px] font-bold uppercase tracking-wider text-sky-300 border border-sky-400/40 rounded px-1 py-0.5">gasto compartido</span>}
            </p>
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#cfd9e0] mt-0.5 flex-wrap">
              <span>{format(toDate(d.date), 'dd MMM yyyy', { locale: es })}</span>
              {creditor && <span className="text-[#c7ccd1]">· a {creditor}</span>}
              {crossed > 0 && <span className="text-sky-300">· {formatCOP(crossed)} cruzado</span>}
              {paidAbono > 0 && <span className="text-brand-300">· {formatCOP(paidAbono)} abonado</span>}
              {credit > 0 && <span className="text-violet-300">· {formatCOP(credit)} compensado</span>}
            </div>
            {dueDate && (
              <p className={clsx('text-[10px] mt-0.5 flex items-center gap-1', overdue ? 'sched-alert w-fit rounded-md bg-red-500/10 px-1.5 py-0.5 text-red-400 font-semibold' : 'text-[#cfd9e0]')} style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>
                <Clock size={10} /> {overdue ? 'Venció el' : 'Vence el'} {format(dueDate, 'dd MMM yyyy', { locale: es })}
              </p>
            )}
          </div>
          <div className="sm:text-right flex-shrink-0">
            {(crossed > 0 || paidAbono > 0 || credit > 0) && <p className="text-[10px] text-white/40 line-through tabular-nums font-mono">{formatCOP(d.amount)}</p>}
            <p className="text-sm font-bold text-amber-300 tabular-nums font-mono">{formatCOP(remaining)}</p>
          </div>
        </div>
        {(crossed > 0 || paidAbono > 0 || credit > 0) && (
          <div className="mb-2 flex items-center gap-2">
            <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-brand-400 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
            </div>
            <span className="text-[10px] font-mono text-[#cfd9e0]">{progress}% cubierto</span>
          </div>
        )}
      </button>
      <div className="flex gap-1.5">
        <button
          onClick={onCross}
          disabled={!canCross}
          title={canCross ? undefined : 'No hay deudas pendientes de la otra persona para cruzar'}
          className="flex-1 py-1.5 rounded-lg border border-white/10 bg-white/[0.03] text-[11px] font-semibold text-[#dcf1eb] hover:border-brand-400/50 hover:text-white hover:bg-brand-500/10 transition flex items-center justify-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <GitMerge size={11} /> Cruzar
        </button>
        {canAbonar && (
          <button
            onClick={onAbonar}
            className="flex-1 py-1.5 rounded-lg bg-brand-500 text-[#101325] hover:bg-brand-400 text-[11px] font-semibold transition flex items-center justify-center gap-1 interactive-press"
          >
            <Coins size={12} /> Abonar
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * One shared expense can leave this person owing several different creditors (e.g. Alexa owes both Carlos and
 * Lenin from the same "Hospedaje") — each its own `householdDebts` row. Shown flat, the same expense repeats
 * once per creditor; this folds same-`expenseId` rows into one group, first-occurrence position kept.
 */
function withExpenseGroups(list: Rec[]): ({ kind: 'single'; d: Rec } | { kind: 'group'; concept: string; edges: Rec[] })[] {
  const countByExpense = new Map<string, number>()
  for (const d of list) if (d.expenseId) countByExpense.set(d.expenseId, (countByExpense.get(d.expenseId) ?? 0) + 1)
  const emitted = new Set<string>()
  const out: ({ kind: 'single'; d: Rec } | { kind: 'group'; concept: string; edges: Rec[] })[] = []
  for (const d of list) {
    const eid = d.expenseId as string | undefined
    if (eid && (countByExpense.get(eid) ?? 0) > 1) {
      if (emitted.has(eid)) continue
      emitted.add(eid)
      out.push({ kind: 'group', concept: d.concept as string, edges: list.filter((x) => x.expenseId === eid) })
    } else {
      out.push({ kind: 'single', d })
    }
  }
  return out
}

// ── One edge inside an expense group: the concept is already on the group header, so the
//    creditor's avatar carries the row's identity instead of repeating it ──────────────────
function ExpenseEdgeItem({ d, canCross, canAbonar, creditorUid, creditorName, colorOf, photoOf, onCross, onAbonar, onSelect }: {
  d: Rec; canCross: boolean; canAbonar: boolean; creditorUid: string | null; creditorName: string | null
  colorOf?: (uid: string) => string; photoOf?: (uid: string) => string | null
  onCross: () => void; onAbonar: () => void; onSelect: () => void
}) {
  const crossed = (d.coverage?.crossed as number | undefined) ?? ((d.crossedAmount as number) || 0)
  // what covered it, each named for what it is: crossed, abonado to it, or compensated by what the debtor is owed
  const credit = (d.creditApplied as number) || 0
  const paidAbono = ((d.paidAbono as number) || 0) - credit
  const remaining = remainingOf(d)
  const dueDate = d.dueDate ? toDate(d.dueDate) : null
  const overdue = dueDate ? dueDate < new Date() : false
  const progress = d.amount > 0 ? Math.min(100, Math.round(((d.amount - remaining) / d.amount) * 100)) : 0

  return (
    <div className="py-3 border-b border-white/[0.06] last:border-0">
      <button onClick={onSelect} className="w-full text-left group">
        <div className="flex items-center gap-2.5 mb-2">
          {creditorUid && <Avatar name={creditorName ?? '?'} photoURL={photoOf?.(creditorUid) ?? null} size={26} color={colorOf?.(creditorUid) ?? '#6b7685'} className="!ring-white/15 flex-shrink-0" />}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#f0fae8] truncate group-hover:text-brand-300 transition">{creditorName ?? 'Alguien'}</p>
            <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#cfd9e0] mt-0.5 flex-wrap">
              <span>{format(toDate(d.date), 'dd MMM yyyy', { locale: es })}</span>
              {crossed > 0 && <span className="text-sky-300">· {formatCOP(crossed)} cruzado</span>}
              {paidAbono > 0 && <span className="text-brand-300">· {formatCOP(paidAbono)} abonado</span>}
              {credit > 0 && <span className="text-violet-300">· {formatCOP(credit)} compensado</span>}
            </div>
            {dueDate && (
              <p className={clsx('text-[10px] mt-0.5 flex items-center gap-1', overdue ? 'sched-alert w-fit rounded-md bg-red-500/10 px-1.5 py-0.5 text-red-400 font-semibold' : 'text-[#cfd9e0]')} style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>
                <Clock size={10} /> {overdue ? 'Venció el' : 'Vence el'} {format(dueDate, 'dd MMM yyyy', { locale: es })}
              </p>
            )}
          </div>
          <div className="text-right flex-shrink-0">
            {(crossed > 0 || paidAbono > 0 || credit > 0) && <p className="text-[10px] text-white/40 line-through tabular-nums font-mono">{formatCOP(d.amount)}</p>}
            <p className="text-sm font-bold text-amber-300 tabular-nums font-mono">{formatCOP(remaining)}</p>
          </div>
        </div>
        {(crossed > 0 || paidAbono > 0 || credit > 0) && (
          <div className="mb-2 flex items-center gap-2">
            <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full bg-brand-400 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
            </div>
            <span className="text-[10px] font-mono text-[#cfd9e0]">{progress}% cubierto</span>
          </div>
        )}
      </button>
      <div className="flex gap-1.5">
        <button
          onClick={onCross}
          disabled={!canCross}
          title={canCross ? undefined : 'No hay deudas pendientes de la otra persona para cruzar'}
          className="flex-1 py-1.5 rounded-lg border border-white/10 bg-white/[0.03] text-[11px] font-semibold text-[#dcf1eb] hover:border-brand-400/50 hover:text-white hover:bg-brand-500/10 transition flex items-center justify-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <GitMerge size={11} /> Cruzar
        </button>
        {canAbonar && (
          <button
            onClick={onAbonar}
            className="flex-1 py-1.5 rounded-lg bg-brand-500 text-[#101325] hover:bg-brand-400 text-[11px] font-semibold transition flex items-center justify-center gap-1 interactive-press"
          >
            <Coins size={12} /> Abonar
          </button>
        )}
      </div>
    </div>
  )
}

// ── One shared expense, several creditors: closed by default, each edge keeps its own actions ──
function ExpenseGroupItem({ concept, edges, canCross, canAbonar, creditorName, creditorUid, colorOf, photoOf, onCross, onAbonar, onAbonarGroup, onSelect }: {
  concept: string; edges: Rec[]; canCross: boolean | ((d: Rec) => boolean); creditorName?: (d: Rec) => string | null
  creditorUid?: (d: Rec) => string | null; colorOf?: (uid: string) => string; photoOf?: (uid: string) => string | null
  canAbonar: boolean; onCross: (d: Rec) => void; onAbonar: (d: Rec) => void; onSelect: (d: Rec) => void
  /** When the person can pay, opening the expense goes straight to the step-by-step payment (no intermediate list). */
  onAbonarGroup?: (edges: Rec[]) => void
}) {
  const [open, setOpen] = useState(false)
  const total = edges.reduce((s, d) => s + remainingOf(d), 0)
  // close the group window before anything it offers opens another one (abonar/cruzar/ver detalle), so they never stack
  const act = (fn: (d: Rec) => void) => (d: Rec) => { setOpen(false); fn(d) }
  return (
    <div className="py-3 border-b border-white/[0.06] last:border-0">
      <button type="button" onClick={() => (canAbonar && onAbonarGroup ? onAbonarGroup(edges) : setOpen(true))} className="w-full flex items-center justify-between gap-3 text-left">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#f0fae8] flex items-center gap-2 flex-wrap">
            {concept}
            <span className="text-[9px] font-bold uppercase tracking-wider text-sky-300 border border-sky-400/40 rounded px-1 py-0.5">gasto compartido</span>
          </p>
          <p className="text-[10px] text-[#cfd9e0] mt-0.5">{edges.length} personas</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-sm font-bold text-amber-300 tabular-nums font-mono">{formatCOP(total)}</span>
          <ChevronRight size={14} className="text-[#cfd9e0]" />
        </div>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={concept}>
        <div className="-mt-1">
          {edges.map((d) => (
            <ExpenseEdgeItem
              key={d.id} d={d} canCross={typeof canCross === 'function' ? canCross(d) : canCross} canAbonar={canAbonar}
              creditorUid={creditorUid?.(d) ?? null} creditorName={creditorName?.(d) ?? null} colorOf={colorOf} photoOf={photoOf}
              onCross={() => act(onCross)(d)} onAbonar={() => act(onAbonar)(d)} onSelect={() => act(onSelect)(d)}
            />
          ))}
        </div>
      </Modal>
    </div>
  )
}

// ── A person's debts grouped by state: Pendiente / Cruzado / Pagado / Abonos ─
/** A debt that is part of a shared expense but still waits for someone's confirmation: shown, never counted. */
export interface AwaitingDebt { id: string; concept: string; creditor: string; amount: number; waitingFor: string }

function PersonDebtGroups({ personDebts, canCross, canAbonar, creditorName, creditorUid, colorOf, photoOf, onCross, onAbonar, onAbonarGroup, onSelect, owedToMe, nameOf, awaiting, detail }: {
  personDebts: Rec[]; canCross: boolean | ((d: Rec) => boolean); creditorName?: (d: Rec) => string | null; canAbonar: boolean; onCross: (d: Rec) => void; onAbonar: (d: Rec) => void; onSelect: (d: Rec) => void
  onAbonarGroup?: (edges: Rec[]) => void
  /** Whom a debt is owed to, by uid — so a grouped expense's edges can show that person's avatar. */
  creditorUid?: (d: Rec) => string | null
  colorOf?: (uid: string) => string
  photoOf?: (uid: string) => string | null
  /** Pending debts where this person is the one owed, not the one owing — invisible otherwise once they're "al día" themselves. */
  owedToMe?: Rec[]
  nameOf?: (uid: string) => string
  awaiting?: AwaitingDebt[]
  /** The headline already says what the person pays or collects: these groups are only the itemised detail, with no total of their own. */
  detail?: boolean
}) {
  // Pending ones in the order they will be paid (the earliest due first, so a loan's installments read 1, 2, 3);
  // what is already settled, crossed or abonado, newest first
  const newestFirst = (a: Rec, b: Rec) => toDate(b.date).getTime() - toDate(a.date).getTime()
  const pendientes = withExpenseGroups(inPaymentOrder(personDebts.filter((d) => isPendingDebt(d))))
  const cruzados = personDebts.filter((d) => d.tipo === 'Deuda' && d.cruzado).sort(newestFirst)
  const closed = personDebts.filter((d) => d.tipo === 'Deuda' && !d.cruzado && remainingOf(d) <= 0)
  // compensated: nothing was paid on it, what this person is owed (or paid elsewhere) already covers it
  const isCompensated = (d: Rec) => d.coverage && d.coverage.abonado === 0 && d.coverage.crossed === 0 && d.coverage.netted > 0
  const compensados = closed.filter(isCompensated).sort(newestFirst)
  const saldados = closed.filter((d) => !isCompensated(d)).sort(newestFirst)
  const abonos = personDebts.filter((d) => d.tipo === 'Abono').sort(newestFirst)
  const owed = owedToMe ?? []
  const waiting = awaiting ?? []

  if (pendientes.length + cruzados.length + compensados.length + saldados.length + abonos.length + owed.length + waiting.length === 0) {
    return <p className="text-xs text-[#cfd9e0] py-3">Sin registros.</p>
  }

  // each group is its own tinted block with a header band, so "Le deben" (money coming in) and "Pendiente" (money going out)
  // can't be mistaken for one list — the total sits in the band
  const TONES = {
    in:      { box: 'border-emerald-500/25 bg-emerald-500/[0.04]', band: 'bg-emerald-500/15 text-emerald-300', total: 'text-emerald-300' },
    out:     { box: 'border-amber-500/25 bg-amber-500/[0.04]',     band: 'bg-amber-500/15 text-amber-300',     total: 'text-amber-300' },
    wait:    { box: 'border-sky-500/25 bg-sky-500/[0.04]',       band: 'bg-sky-500/15 text-sky-300',         total: 'text-sky-300' },
    neutral: { box: 'border-white/10 bg-white/[0.02]',             band: 'bg-white/[0.06] text-[#d3dde3]',     total: 'text-[#c7ccd1]' },
  } as const
  const Group = ({ title, tip, tone = 'neutral', total, children }: { title: string; tip: string; tone?: keyof typeof TONES; total?: number; children: ReactNode }) => (
    <div className={clsx('mt-3 first:mt-0 rounded-xl border overflow-hidden', TONES[tone].box)}>
      <div className={clsx('flex items-center justify-between gap-2 px-3 py-1.5', TONES[tone].band)}>
        <p className="font-pixel text-[9px] uppercase tracking-widest font-bold flex items-center gap-1.5">{title}<Tip text={tip} /></p>
        {total !== undefined && <span className={clsx('font-mono text-xs font-bold tabular-nums', TONES[tone].total)}>{formatCOP(total)}</span>}
      </div>
      <div className="px-1.5 py-1">{children}</div>
    </div>
  )

  return (
    <div>
      {owed.length > 0 && (
        <Group title={detail ? 'Detalle: gastos que le deben' : 'Le deben'} tone="in" total={detail ? undefined : owed.reduce((t, d) => t + remainingOf(d), 0)} tip={detail ? 'Cada gasto que otros todavía no le han pagado a esta persona. El total a cobrar está arriba: allí ya se descuenta lo que a su vez ella debe y lo que a otros les deben.' : 'Lo que otros integrantes del grupo todavía no le han pagado a esta persona.'}>
          {owed.map((d) => (
            <button key={d.id} type="button" onClick={() => onSelect(d)} className="w-full text-left py-2 px-2 border-b border-white/[0.06] last:border-0 group hover:bg-white/[0.04] rounded-lg transition-colors">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#f0fae8] truncate">{nameOf ? nameOf(d.debtor) : 'Alguien'} <span className="text-[#cfd9e0]">· {d.concept}</span></p>
                  <p className="text-[10px] font-mono text-[#cfd9e0]">{format(toDate(d.date), 'dd MMM yyyy', { locale: es })}</p>
                </div>
                <span className="font-mono font-semibold text-emerald-300 text-xs flex-shrink-0">{formatCOP(remainingOf(d))}</span>
              </div>
            </button>
          ))}
        </Group>
      )}
      {waiting.length > 0 && (
        <Group title="Por confirmar" tone="wait" total={waiting.reduce((t, w) => t + w.amount, 0)} tip="Deudas de un gasto compartido que todavía no cuentan: se activan cuando quien puso el dinero confirme su aporte.">
          {waiting.map((w) => (
            <div key={w.id} className="py-2 px-2 border-b border-white/[0.06] last:border-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#f0fae8] truncate">{w.concept} <span className="text-[#cfd9e0]">· a {nameOf ? nameOf(w.creditor) : 'alguien'}</span></p>
                  <p className="text-[10px] text-sky-300/80">Se activa cuando {nameOf ? nameOf(w.waitingFor) : 'quien pagó'} confirme</p>
                </div>
                <span className="text-xs font-bold font-mono text-sky-200 flex-shrink-0">{formatCOP(w.amount)}</span>
              </div>
            </div>
          ))}
        </Group>
      )}
      {pendientes.length > 0 && (
        <Group title={detail ? 'Detalle: gastos que debe' : 'Pendiente'} tone="out" total={detail ? undefined : pendientes.reduce((t, i) => t + (i.kind === 'group' ? i.edges.reduce((x, e) => x + remainingOf(e), 0) : remainingOf(i.d)), 0)} tip={detail ? 'Cada gasto que esta persona todavía no ha pagado. El total a pagar está arriba: allí ya se descuenta lo que le deben a ella.' : 'Gastos sin cubrir todavía: ni abonados ni cruzados.'}>
          {pendientes.map((item) => item.kind === 'group' ? (
            <ExpenseGroupItem key={item.edges[0].expenseId} concept={item.concept} edges={item.edges} canCross={canCross} creditorName={creditorName} creditorUid={creditorUid} colorOf={colorOf} photoOf={photoOf} canAbonar={canAbonar} onCross={onCross} onAbonar={onAbonar} onAbonarGroup={onAbonarGroup} onSelect={onSelect} />
          ) : (
            <DebtItem key={item.d.id} d={item.d} canCross={typeof canCross === 'function' ? canCross(item.d) : canCross} creditor={creditorName?.(item.d) ?? null} canAbonar={canAbonar} onCross={() => onCross(item.d)} onAbonar={() => onAbonar(item.d)} onSelect={() => onSelect(item.d)} />
          ))}
        </Group>
      )}
      {cruzados.length > 0 && (
        <Group title="Cruzado" tip="Se compensó contra un gasto de la otra persona, sin mover dinero entre ambos.">
          {cruzados.map((d) => <StatusItem key={d.id} d={d} label="Cruzado" chip="bg-sky-500/15 text-sky-300 border-sky-500/30" onSelect={() => onSelect(d)} />)}
        </Group>
      )}
      {compensados.length > 0 && (
        <Group title="Compensado" tip="No hubo que pagarlo: lo que esta persona debía se descontó de lo que otros le deben a ella (o de lo que pagó por otro lado).">
          {compensados.map((d) => <StatusItem key={d.id} d={d} label="Compensado" chip="bg-violet-500/15 text-violet-300 border-violet-500/35" onSelect={() => onSelect(d)} />)}
        </Group>
      )}
      {saldados.length > 0 && (
        <Group title="Pagado" tip="Se pagó, en efectivo o transferencia: ya no cuenta como pendiente.">
          {saldados.map((d) => <StatusItem key={d.id} d={d} label="Pagado" chip="bg-emerald-500/15 text-emerald-300 border-emerald-500/30" onSelect={() => onSelect(d)} />)}
        </Group>
      )}
      {abonos.length > 0 && (
        <Group title="Pagos que hizo" tip="Cada pago registrado, en orden. Todos cuentan completos en su saldo, estén atados a una deuda o no.">
          {abonos.map((d) => {
            // a payment is not a debt: tapping it opens the debt it paid (for the untied part, the debt of the same payment)
            const paid = personDebts.find((x) => x.id === (d.saldaId ?? personDebts.find((y) => y.tipo === 'Abono' && y.saldaId && y.paymentId && y.paymentId === d.paymentId)?.saldaId))
            const open = () => { if (paid) onSelect(paid) }
            return d.saldaId
              ? <StatusItem key={d.id} d={d} label="Abono" chip="bg-brand-500/20 text-brand-300 border-brand-500/40" onSelect={open} />
              : <StatusItem key={d.id} d={d} label="Pago general" chip="bg-violet-500/20 text-violet-300 border-violet-500/40" onSelect={open} />
          })}
        </Group>
      )}
    </div>
  )
}

interface PersonCardProps {
  name: string
  role: string
  photoURL: string | null
  color: string
  /** No account, can't log in — flagged next to the name and with a dashed avatar ring, same language as the expense wizard's participant picker. */
  isGuest?: boolean
  /** Where this person stands (household engine): < 0 still has to pay that much · > 0 is owed that much · 0 even. */
  position: number
  debts: Rec[]
  /** One value for the whole card, or decided per debt (each debt may be owed to a different person). */
  canCross: boolean | ((d: Rec) => boolean)
  /** Whom a debt is owed to, shown next to it when the household has several people. */
  creditorName?: (d: Rec) => string | null
  /** Whom a debt is owed to, by uid — a grouped expense's edges show that person's avatar with it. */
  creditorUid?: (d: Rec) => string | null
  colorOf?: (uid: string) => string
  photoOf?: (uid: string) => string | null
  /** Only the person themselves registers abonos to their own debts. */
  canAbonar: boolean
  expanded: boolean
  onToggle: () => void
  onAbonarAll: () => void
  onCross: (d: Rec) => void
  onAbonar: (d: Rec) => void
  /** Opens the step-by-step payment for a whole shared expense (all its creditors). */
  onAbonarGroup?: (edges: Rec[]) => void
  onSelect: (d: Rec) => void
  /** Pending debts where this person is owed, not owing — otherwise invisible once they're "al día" themselves. */
  owedToMe?: Rec[]
  /** Names the debtor of each `owedToMe` row. */
  nameOf?: (uid: string) => string
  /** Debts of shared expenses that wait for someone's confirmation: listed, but not part of `position`. */
  awaiting?: AwaitingDebt[]
  /** Where this person really stands once everything is set against each other, and whom they pay (or who pays them). */
  settle?: PersonReport
  /** Opens the payment form already filled in with the payments the report says (only when this person can register them). */
  onRegisterPlan?: () => void
  /** The household pays crossed: the debts one by one are not shown nor paid (they would contradict the plan). */
  planMode?: boolean
  /** Drops this card's own border/background so several can sit as rows inside one shared container (the household roster). */
  bare?: boolean
}

/** One member of the household: balance chip on top, breakdown and debts when expanded. */
export function PersonCard({ name, role, photoURL, color, isGuest, position: pos, debts, canCross, creditorName, creditorUid, colorOf, photoOf, canAbonar, expanded, onToggle, onAbonarAll, onCross, onAbonar, onAbonarGroup, onSelect, owedToMe, nameOf, awaiting, settle, onRegisterPlan, planMode, bare }: PersonCardProps) {
  const waitingTotal = (awaiting ?? []).reduce((t, w) => t + w.amount, 0)
  // each debt apart (unless the household pays by the plan): what this person owes and what they are owed are two figures
  const separate = !planMode && !!settle
  const owes = separate ? settle!.pays.reduce((t, l) => t + l.amount, 0) : Math.max(0, -pos)
  const owed = separate ? settle!.receives.reduce((t, l) => t + l.amount, 0) : Math.max(0, pos)
  // someone they owe who also owes them: a crossing would set the smaller off
  const crossWith = separate
    ? settle!.pays.flatMap((p) => {
        const back = settle!.receives.find((r) => r.from === p.to)
        return back ? [{ uid: p.to, name: p.name, owes: p.amount, owed: back.amount }] : []
      })
    : []
  return (
    <div className={bare ? '' : 'rounded-2xl border border-white/10 bg-[#181c36] shadow-xl overflow-hidden'}>
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
        className={clsx(
          'w-full flex items-center gap-3 p-4 hover:bg-white/[0.04] transition-colors text-left cursor-pointer',
          // open: the header stays pinned while its own body scrolls, so with several people open you always know whose debts you are reading
          expanded && 'sticky top-0 z-10 bg-[#181c36] border-b border-white/10 shadow-[0_6px_10px_-6px_rgba(0,0,0,0.6)]',
        )}
      >
        <Avatar name={name} photoURL={photoURL} size={36} color={color} className={isGuest ? '!ring-0 border-2 border-dashed border-white/35' : '!ring-white/20'} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-[#f3f5f6] truncate flex items-center gap-1.5">
            <span className="truncate">{name}</span>
            {isGuest && <span className="flex-shrink-0 text-[9px] font-bold tracking-wide text-[#cfd9e0] border border-dashed border-white/25 rounded-full px-1.5 py-0.5">INVITADO</span>}
          </p>
          <p className="font-pixel text-[8px] text-[#cfd9e0] uppercase tracking-widest">{role}</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {owes > 0 || owed > 0 ? (
            <span className="flex flex-col items-end gap-1">
              {owes > 0 && (
                <span className="text-[10px] font-bold uppercase tracking-wider border px-2 py-1 rounded-md font-mono text-amber-300 bg-amber-500/15 border-amber-500/30">
                  {planMode ? `Debe pagar ${formatCOP(owes)}` : `Debe ${formatCOP(owes)}`}
                </span>
              )}
              {owed > 0 && (
                <span className="text-[10px] font-bold uppercase tracking-wider border px-2 py-1 rounded-md font-mono text-sky-300 bg-sky-500/15 border-sky-500/30">
                  Le deben {formatCOP(owed)}
                </span>
              )}
            </span>
          ) : waitingTotal > 0 ? (
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300 bg-sky-500/15 border border-sky-500/30 px-2 py-1 rounded-md">{formatCOP(waitingTotal)} por confirmar</span>
          ) : (
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-1 rounded-md">Al día</span>
          )}
          <ChevronDown size={14} className={clsx('text-[#cfd9e0] transition-transform duration-200', expanded && 'rotate-180')} />
        </div>
      </div>

      <ExpandSection open={expanded}>
        <div className="px-4 pb-3 border-t border-white/10 pt-3">
          {separate && (owes > 0 || owed > 0) && (
            <div className="mb-3 rounded-xl border border-white/10 bg-[#1f2445] p-3 space-y-2">
              <p className={labelCls}>
                Lo que debe y lo que le deben
                <Tip text="Cada deuda sigue abierta hasta que se pague o se cruce. Si dos personas se deben en ambos sentidos, cruzarlas deja solo la diferencia: se hace a propósito, desde los caminos o el botón Cruzar." />
              </p>
              <ul className="stagger space-y-1">
                {settle!.pays.map((l) => (
                  <li key={`p${l.to}`} className="flex items-center gap-2">
                    <span className="text-[10px] text-[#cfd9e0] w-14 flex-shrink-0">Le debe a</span>
                    <Avatar name={l.name} photoURL={photoOf?.(l.to) ?? null} size={20} color={colorOf?.(l.to) ?? '#6b7685'} className="!ring-white/15 flex-shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-xs text-[#f0fae8]">{l.name}</span>
                    <span className="flex-shrink-0 font-mono text-xs font-bold text-amber-300">{formatCOP(l.amount)}</span>
                  </li>
                ))}
                {settle!.receives.map((l) => (
                  <li key={`r${l.from}`} className="flex items-center gap-2">
                    <span className="text-[10px] text-[#cfd9e0] w-14 flex-shrink-0">Le debe</span>
                    <Avatar name={l.name} photoURL={photoOf?.(l.from) ?? null} size={20} color={colorOf?.(l.from) ?? '#6b7685'} className="!ring-white/15 flex-shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-xs text-[#f0fae8]">{l.name}</span>
                    <span className="flex-shrink-0 font-mono text-xs font-bold text-sky-300">{formatCOP(l.amount)}</span>
                  </li>
                ))}
              </ul>
              {crossWith.map((c) => {
                const rest = c.owes - c.owed
                return (
                  <p key={c.uid} className="rounded-lg border border-sky-400/25 bg-sky-500/[0.06] px-2.5 py-1.5 text-[11px] leading-snug text-[#c7ccd1]">
                    Si cruzan con {c.name}, se compensan {formatCOP(Math.min(c.owes, c.owed))} y {rest > 0 ? `${name} le pagaría ${formatCOP(rest)}` : rest < 0 ? `${c.name} le pagaría ${formatCOP(-rest)}` : 'quedan a mano'}. Eso no pasa solo: se elige en Caminos.
                  </p>
                )
              })}
            </div>
          )}
          {!separate && settle && (settle.position !== 0 || settle.share > 0) && (
            <div className={clsx('mb-3 rounded-xl border p-3 space-y-2', settle.position < 0 ? 'border-amber-400/25 bg-amber-500/[0.06]' : settle.position > 0 ? 'border-sky-400/25 bg-sky-500/[0.06]' : 'border-emerald-400/20 bg-emerald-500/[0.05]')}>
              <p className={labelCls}>
                {settle.position < 0 ? 'Cómo queda a mano' : settle.position > 0 ? 'Cómo le pagan' : 'Está al día'}
                <Tip text="Se compensa lo que debe con lo que le deben a esta persona, y se calculan los menos pagos posibles entre todos. Abajo siguen las deudas registradas una por una." />
              </p>
              <LedgerTable p={settle} />
              {(settle.position < 0 ? settle.pays : settle.receives).length > 0 && (
                <ul className="stagger space-y-1">
                  {(settle.position < 0
                    ? settle.pays.map((l) => ({ uid: l.to, name: l.name, amount: l.amount }))
                    : settle.receives.map((l) => ({ uid: l.from, name: l.name, amount: l.amount }))
                  ).map((l) => (
                    <li key={l.uid} className="flex items-center gap-2">
                      <span className="text-[10px] text-[#cfd9e0] w-12 flex-shrink-0">{settle.position < 0 ? 'Paga a' : 'Le paga'}</span>
                      <Avatar name={l.name} photoURL={photoOf?.(l.uid) ?? null} size={20} color={colorOf?.(l.uid) ?? '#6b7685'} className="!ring-white/15 flex-shrink-0" />
                      <span className="min-w-0 flex-1 truncate text-xs text-[#f0fae8]">{l.name}</span>
                      <span className={clsx('flex-shrink-0 font-mono text-xs font-bold', settle.position < 0 ? 'text-amber-300' : 'text-sky-300')}>{formatCOP(l.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {onRegisterPlan && canAbonar && settle.position < 0 && settle.pays.length > 0 && (
                <button
                  type="button"
                  onClick={onRegisterPlan}
                  className="w-full rounded-lg border border-amber-400/40 bg-amber-500/15 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25 flex items-center justify-center gap-1.5"
                >
                  <Coins size={12} /> Registrar estos pagos
                </button>
              )}
            </div>
          )}
          {/* with a single pending item the debt's own "Abonar" does the same: only one button, so nobody wonders which to press */}
          {!planMode && owes > 0 && canAbonar && withExpenseGroups(debts.filter((d) => isPendingDebt(d))).length > 1 && (
            <button
              onClick={onAbonarAll}
              className="w-full mb-3 py-1.5 rounded-lg border border-brand-500/30 bg-brand-500/10 hover:bg-brand-500/20 text-brand-300 text-[11px] font-semibold transition flex items-center justify-center gap-1.5"
              title={`Registrar abono de ${name}`}
            >
              <Coins size={12} /> Abonar al saldo de {name}
            </button>
          )}
          {!planMode && <PersonDebtGroups personDebts={debts} canCross={canCross} creditorName={creditorName} creditorUid={creditorUid} colorOf={colorOf} photoOf={photoOf} canAbonar={canAbonar} onCross={onCross} onAbonar={onAbonar} onAbonarGroup={onAbonarGroup} onSelect={onSelect} owedToMe={owedToMe} nameOf={nameOf} awaiting={awaiting} detail={!!settle && (owes > 0 || owed > 0 || settle.share > 0)} />}
        </div>
      </ExpandSection>
    </div>
  )
}
