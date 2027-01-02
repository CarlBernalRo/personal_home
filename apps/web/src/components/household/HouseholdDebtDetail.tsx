import { format } from 'date-fns'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { es } from 'date-fns/locale'
import { ArrowLeft, Clock, Coins, GitMerge, ShoppingBag, Trash2 } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { formatCOP, remainingOf, isPendingDebt } from '@/shared'
import { toDate, type Rec } from './ledger'
import { crossFixedTitle } from './movements'

interface Props {
  debt: Rec
  debts: Rec[]
  crossings: Rec[]
  nameOf: (uid?: string | null) => string
  /** Whom this debt is owed to (null when it can't be told). */
  creditorId: string | null
  /** The viewer can register an abono: it's their own debt, or the debtor is a guest (no account, so anyone registers it for them). */
  canAbonar: boolean
  /** the other person has pending debts to cross against */
  canCross: boolean
  /** The household pays crossed (as the plan says): this debt is not paid nor crossed on its own. */
  planMode?: boolean
  onBack: () => void
  onCross: () => void
  onAbonar: () => void
  onDelete: () => void
  onDeleteAbono: (abono: Rec) => void
}

const fmt = (d: unknown) => format(toDate(d), 'dd MMM yyyy', { locale: es })
const STATUS_CHIP = {
  open: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  partial: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  done: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
} as const
const sectionTitle = 'font-pixel text-[11px] text-brand-400 font-bold'

/** Detail of one debt: what is left, its abonos and its crossings. Lives in the right pane. */
export function HouseholdDebtDetail({ debt, debts, crossings, nameOf, creditorId, canAbonar, canCross, planMode, onBack, onCross, onAbonar, onDelete, onDeleteAbono }: Props) {
  const abonos = debts.filter((a) => a.tipo === 'Abono' && a.saldaId === debt.id)
  const crosses = crossings.filter((c) => c.debt1Id === debt.id || c.debt2Id === debt.id)
  const dueDate = debt.dueDate ? toDate(debt.dueDate) : null
  const overdue = dueDate ? dueDate < new Date() : false
  const pending = isPendingDebt(debt)
  const debtorName = nameOf(debt.debtor)
  const creditorName = creditorId ? nameOf(creditorId) : 'la otra persona'
  const byName = (uid?: string) => nameOf(uid)

  // the part of this debt covered by the debtor's overall position: what others owe them, or what they paid without
  // tying it to a debt — they did not pay THIS debt, but they don't owe it anymore
  const thisDebtCredit = (debt.coverage?.netted as number | undefined) ?? ((debt.creditApplied as number) || 0)
  // payments the debtor made to this same creditor without tying them to a debt, applied here (oldest debt first)
  const generalPaid = (debt.coverage?.general as number | undefined) ?? 0
  // those untied payments may be the creditor's fixed expenses crossed against the debt: name them, not "Pago general"
  const untied = debts.filter((a) => a.tipo === 'Abono' && !a.saldaId && a.debtor === debt.debtor && (!creditorId || !(a.creditor ?? a.lender) || (a.creditor ?? a.lender) === creditorId))
  const crossTitles = [...new Set(untied.map(crossFixedTitle).filter(Boolean) as string[])]
  const allCrossed = untied.length > 0 && untied.every((a) => a.crossFixed)
  const generalLabel = allCrossed && crossTitles.length === 1 ? crossTitles[0] : allCrossed ? `Cruzado con gastos fijos de ${creditorName}` : `Pago general a ${creditorName}`
  const generalNote = allCrossed
    ? `${crossTitles.join(', ')}: ${creditorName} tenía que pagárselo a ${debtorName} y se descontó de lo que le debe · no se movió dinero`
    : `pagos de ${debtorName} a ${creditorName} sin atarlos a una deuda, que cubren primero las más antiguas${crossTitles.length ? ` (incluye ${crossTitles.join(', ').replace(/^Cruzado/, 'cruzado')})` : ''}`

  // What happened to this debt, in date order, with the balance left after each movement
  const moves = [
    ...abonos.map((a) => ({ id: `ab|${a.id}`, kind: 'abono' as const, date: toDate(a.date), amount: a.amount as number, by: byName(a.registeredBy), note: (a.notas as string) || '', attachmentId: a.attachmentId as string | undefined, onDelete: () => onDeleteAbono(a) })),
    ...crosses.map((c) => ({ id: `cr|${c.id}`, kind: 'cruce' as const, date: toDate(c.createdAt), amount: c.amount as number, by: byName(c.initiatedBy), note: (c.notes as string) || '', onDelete: undefined as (() => void) | undefined })),
    // a balance in favor that was applied to this debt reads as one more payment, so the balance adds up
    ...(generalPaid > 0 ? [{ id: 'general', kind: 'general' as const, date: new Date(), amount: generalPaid, by: '', note: generalNote, onDelete: undefined as (() => void) | undefined }] : []),
    ...(thisDebtCredit > 0 ? [{ id: 'credit', kind: 'favor' as const, date: new Date(), amount: thisDebtCredit, by: '', note: `se descuenta de lo que le deben a ${debtorName} (o de lo que pagó por otro lado)`, onDelete: undefined as (() => void) | undefined }] : []),
  ].sort((a, b) => a.date.getTime() - b.date.getTime())
  let running = debt.amount as number
  const steps = [
    { id: 'registro', label: 'Deuda registrada', color: '#f59e0b', date: toDate(debt.date), by: byName(debt.registeredBy), note: '', attachmentId: debt.attachmentId as string | undefined, delta: debt.amount as number, balance: running, onDelete: undefined as (() => void) | undefined },
    ...moves.map((m) => {
      running -= m.amount
      return { id: m.id, label: m.kind === 'abono' ? `Abono a ${creditorName}` : m.kind === 'general' ? generalLabel : m.kind === 'favor' ? 'Compensado' : `Cruce con una deuda de ${creditorName}`, color: m.kind === 'abono' || m.kind === 'general' ? '#52b69a' : m.kind === 'favor' ? '#a78bfa' : '#38bdf8', date: m.date, by: m.by, note: m.note, attachmentId: 'attachmentId' in m ? m.attachmentId : undefined, delta: -m.amount, balance: running, onDelete: m.onDelete }
    }),
  ]
  const remainingNow = remainingOf(debt)
  const status = remainingNow <= 0
    ? { key: 'done' as const, label: debt.cruzado ? 'Cruzada' : thisDebtCredit > 0 && abonos.length === 0 && crosses.length === 0 ? 'Compensada' : 'Saldada' }
    : remainingNow < (debt.amount as number)
      ? { key: 'partial' as const, label: 'Abonada parcialmente' }
      : { key: 'open' as const, label: 'Pendiente' }
  const otherName = creditorName

  return (
    <div className="space-y-4 slide-up">
      <button onClick={onBack} className="flex items-center gap-2 text-sm text-brand-300 hover:text-white transition">
        <ArrowLeft size={15} /> Volver al historial
      </button>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="notch bg-s1 border border-white/10 p-5 space-y-4 shadow-xl">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <div className="min-w-0">
              <p className={clsx(sectionTitle, 'mb-1 flex items-center gap-2 flex-wrap')}>
                Deuda seleccionada
                {debt.loanId && (
                  <span className="bg-amber-500/15 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded-md font-sans text-[9px] normal-case tracking-normal">
                    Préstamo{debt.installments && debt.installments > 1 ? ` · cuota ${debt.installment}/${debt.installments}` : ''}
                  </span>
                )}
                {debt.expenseId && (
                  <span className="bg-sky-500/15 text-sky-300 border border-sky-500/30 px-1.5 py-0.5 rounded-md font-sans text-[9px] normal-case tracking-normal flex items-center gap-1">
                    <ShoppingBag size={9} /> Gasto compartido
                  </span>
                )}
              </p>
              <p className="text-base font-bold text-t1 break-words">{debt.concept}</p>
              <p className="text-xs text-t2 mt-0.5">
                {debt.loanId && debt.lender ? `${nameOf(debt.lender)} le prestó a ${debtorName} · ` : `${debtorName} le debe a ${creditorName} · `}{fmt(debt.date)}
              </p>
              {dueDate && (
                <p className={clsx('text-xs mt-0.5 flex items-center gap-1', overdue ? 'sched-alert w-fit rounded-md bg-red-500/10 px-1.5 py-0.5 text-red-400 font-semibold' : 'text-t2')} style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>
                  <Clock size={11} /> {overdue ? 'Venció el' : 'Vence el'} {fmt(dueDate)}
                </p>
              )}
            </div>
            <div className="sm:text-right flex-shrink-0">
              {(debt.crossedAmount as number) > 0 && <p className="text-xs text-white/40 line-through tabular-nums font-mono">{formatCOP(debt.amount)}</p>}
              <p className="text-2xl font-bold text-amber-300 tabular-nums font-mono"><AnimatedNumber value={Math.max(0, remainingOf(debt))} format={formatCOP} sensitive={false} fromZero duration={900} /></p>
            </div>
          </div>

          {debt.notas && <p className="text-xs text-t1 bg-s2 border border-white/10 rounded-xl p-3">{debt.notas}</p>}
          {debt.tipo === 'Deuda' && (debt.cruzado || remainingOf(debt) <= 0) && (
            <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-2.5 font-semibold">Esta deuda ya está liquidada.</p>
          )}
          {pending && planMode && (
            <p className="text-[11px] text-t2 bg-s2 border border-white/10 rounded-xl p-2.5">
              Este grupo paga cruzado: esta deuda no se paga sola, entra en el cruce de cuentas. Lo que cada quien paga está en el reporte.
            </p>
          )}
          {pending && !planMode && !canCross && (
            <p className="text-[11px] text-t2 bg-s2 border border-white/10 rounded-xl p-2.5">
              No se puede cruzar: {otherName} no tiene deudas pendientes con {debtorName}.
            </p>
          )}

          <div className="flex gap-2">
            {pending && !planMode && (
              <>
                <Button variant="secondary" notched className="flex-1" onClick={onCross} disabled={!canCross}
                  title={canCross ? undefined : `${otherName} no tiene deudas pendientes con ${debtorName} para cruzar`}>
                  <GitMerge size={14} /> Cruzar deuda
                </Button>
                {canAbonar ? (
                  <Button notched className="flex-1" onClick={onAbonar}>
                    <Coins size={14} /> Abonar
                  </Button>
                ) : (
                  <p className="flex-1 self-center text-[11px] text-t2">Solo {debtorName} puede abonar a esta deuda, desde su propia cuenta.</p>
                )}
              </>
            )}
            <button onClick={onDelete} title="Eliminar" aria-label="Eliminar"
              className="px-3 rounded-xl border border-white/10 text-red-400 hover:border-red-500/50 hover:bg-red-500/10 transition flex items-center justify-center">
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div className="notch bg-s1 border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className={sectionTitle}>Movimientos de esta deuda</p>
              <span className={clsx('text-[11px] font-bold px-1.5 py-0.5 rounded-md border', STATUS_CHIP[status.key])}>{status.label}</span>
            </div>
            <p className="text-[11px] text-t2">Cada movimiento que cambió lo que se debe, en orden, con el saldo que dejó. El estado de la deuda sale de estos movimientos.</p>

            <ol className="stagger relative space-y-3 pl-5">
              <span className="absolute left-[5px] top-1.5 bottom-1.5 w-px bg-white/15" aria-hidden />
              {steps.map((st) => (
                <li key={st.id} className="relative">
                  <span className="absolute -left-5 top-1 w-2.5 h-2.5 rounded-full ring-2 ring-s1" style={{ backgroundColor: st.color }} aria-hidden />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold" style={{ color: st.color }}>{st.label}</p>
                      <p className="text-[10px] text-t2">{fmt(st.date)}{st.by ? ` · ${st.by}` : ''}{st.note ? ` · ${st.note}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {st.attachmentId && <AttachmentButton compact attachmentId={st.attachmentId} />}
                      <div className="text-right">
                        <p className="text-xs font-mono font-bold text-t1">{st.delta > 0 ? '+' : '−'}{formatCOP(Math.abs(st.delta))}</p>
                        <p className="text-[10px] font-mono text-t2">saldo {formatCOP(Math.max(0, st.balance))}</p>
                      </div>
                    </div>
                    {st.onDelete && (
                      <button onClick={st.onDelete} title="Eliminar abono" aria-label="Eliminar abono" className="p-1.5 rounded-lg text-t2 hover:text-red-400 hover:bg-red-500/15 transition flex-shrink-0">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>

            {thisDebtCredit > 0 && (
              <p className="rounded-xl border border-violet-400/30 bg-violet-500/10 p-3 text-[11px] leading-snug text-t3">
                <span className="font-semibold text-violet-300">Compensado: </span>
                {debtorName} no tuvo que pagar {formatCOP(thisDebtCredit)} de esta deuda porque, contando todo el grupo, a {debtorName} le deben eso o más (o ya lo pagó a otra persona). Su saldo completo está en su tarjeta.
              </p>
            )}

            <p className="flex justify-between gap-3 border-t border-white/10 pt-2 text-xs font-mono">
              <span className="text-t2">Saldo actual</span>
              <span className={clsx('font-bold', remainingOf(debt) > 0 ? 'text-amber-300' : 'text-emerald-300')}>{formatCOP(Math.max(0, remainingOf(debt)))}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
