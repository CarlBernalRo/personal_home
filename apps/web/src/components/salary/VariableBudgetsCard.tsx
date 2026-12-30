import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { Trash2, Fuel, Plus } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import type { SalaryState } from '@/hooks/useSalary'
import { useAuth } from '@/hooks/useAuth'
import { AttachmentPicker } from '@/components/pending/AttachmentPicker'
import { withAttachment } from '@/lib/attachments'
import { ObservationField } from '@/components/ui/ObservationField'
import { HouseholdDebtCard } from '@/components/fixed/HouseholdDebtCard'
import { followsHousehold, formatCOP, isPaused, monthKey, type VariableBudget } from '@/shared'

const shortDate = (d: Date) => format(d, "d 'de' MMM", { locale: es })

/** Occasional expenses (no fixed day/amount): progress against the estimate and quick registering of real spends. Configured in Gastos Fijos → Configuración. */
/** `strip`: the occasionals in a row of their own (Mi dinero), sliding sideways when there are many. */
/** `openBudget`: open the register form of that occasional right away (from Registrar); `n` changes per request. */
export function VariableBudgetsCard({ salary, layout = 'stack', titled = true, openBudget }: { salary: SalaryState; layout?: 'stack' | 'strip'; titled?: boolean; openBudget?: { id: string; n: number } | null }) {
  const strip = layout === 'strip'
  const { budgets, spends, currentPeriod, registerSpend, removeSpend } = salary
  const { showToast } = useToast()
  const ask = useConfirm()

  const [spendFor, setSpendFor] = useState<VariableBudget | null>(null)
  const [spend, setSpend] = useState({ amount: '', date: format(new Date(), 'yyyy-MM-dd'), notes: '' })
  const [accountId, setAccountId] = useState('')
  const { user } = useAuth()
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Spends are measured over the current salary period (this month if none is confirmed yet)
  const now = new Date()
  const start = currentPeriod?.start ?? new Date(now.getFullYear(), now.getMonth(), 1)
  const end = currentPeriod?.end ?? new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const inRange = spends.filter((s) => s.date >= start && s.date < end)
  // a budget switched off for the month this period belongs to isn't shown or reserved
  const periodMonth = monthKey(new Date(end.getTime() - 86_400_000))
  const owedOf = (b: VariableBudget) => salary.variable.householdOwedAt?.(new Date(), b.householdIds) ?? salary.variable.householdOwed ?? 0
  const receivablesOf = (b: VariableBudget) => (salary.variable.householdReceivables ?? []).filter((r) => followsHousehold(b, r.householdId))
  const active = budgets.filter((b) => b.active && !isPaused(b, periodMonth)
    // the household-debt one only shows while something is owed either way (or was paid this period)
    && (b.source !== 'household-debt' || owedOf(b) > 0 || receivablesOf(b).length > 0 || inRange.some((s) => s.budgetId === b.id)))

  function openSpend(b: VariableBudget) {
    setSpend({ amount: '', date: format(new Date(), 'yyyy-MM-dd'), notes: '' })
    setAccountId(salary.pickAccount(b.accountId))
    setFile(null)
    setError(null)
    setSpendFor(b)
  }
  useEffect(() => {
    const b = openBudget && salary.variable.budgets.find((x) => x.id === openBudget.id)
    if (b) openSpend(b)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openBudget])


  async function onRegister(e: React.FormEvent) {
    e.preventDefault()
    const amount = Number(spend.amount)
    if (!spendFor) return
    if (!(amount > 0)) return setError('Ingresa un monto mayor a 0')
    const [y, m, d] = spend.date.split('-').map(Number)
    setSaving(true)
    try {
      await withAttachment(user!.uid, file, (attachmentId) => registerSpend(spendFor, amount, new Date(y, m - 1, d), accountId, attachmentId, spend.notes))
      salary.rememberAccount(accountId)
      setSpendFor(null)
      showToast('Gasto registrado', 'success')
    } catch {
      showToast('No se pudo registrar el gasto', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (active.length === 0) return null

  return (
    <div className={strip ? 'space-y-2' : 'space-y-3'}>
      <div className={clsx('flex items-center justify-between gap-2', !titled && 'hidden')}>
        <p className={clsx('font-semibold text-t1', strip ? 'font-display text-sm' : 'text-xs')}>
          Gastos ocasionales <span className="font-sans text-xs font-normal text-t2">· sin fecha ni valor fijo{strip ? ': se registran cuando pasan' : ''}</span>
        </p>
      </div>

      {active.length === 0 ? null : (
        <div className={strip ? 'flex snap-x gap-3 overflow-x-auto pb-1 [&>*]:min-w-[19rem] [&>*]:flex-1 [&>*]:basis-[22rem] [&>*]:snap-start' : 'stagger space-y-1.5'}>
          {active.map((b) => {
            if (b.source === 'household-debt') {
              const paid = inRange.filter((s) => s.budgetId === b.id).reduce((sum, s) => sum + s.amount, 0)
              const names = salary.variable.householdNames ?? {}
              // every pending debt of the households it follows: dated ones say when they fall due
              const rows = (salary.variable.householdLines ?? [])
                .filter((l) => followsHousehold(b, l.householdId))
                .map((l) => ({
                  key: `${l.householdId}|${l.id}`,
                  householdId: l.householdId,
                  household: names[l.householdId] ?? 'Grupo',
                  debt: l.concept || 'Deuda',
                  detail: l.dueDate ? `vence ${shortDate(l.dueDate)}` : 'sin fecha acordada',
                  amount: l.remaining,
                }))
                .sort((x, y) => x.household.localeCompare(y.household) || x.debt.localeCompare(y.debt))
              return (
                <HouseholdDebtCard
                  key={b.id}
                  title={b.concept}
                  subtitle={strip ? [b.paymentDay && `día ${b.paymentDay}`, `abonado ${formatCOP(paid)}`].filter(Boolean).join(' · ') : b.paymentDay ? `día ${b.paymentDay}` : undefined}
                  rows={rows}
                  receivables={receivablesOf(b).map((r) => ({
                    key: `${r.householdId}|${r.from}`,
                    householdId: r.householdId,
                    household: names[r.householdId] ?? 'Grupo',
                    name: r.name,
                    amount: r.amount,
                    photo: r.photo ?? null,
                    color: r.color,
                    myColor: r.myColor,
                  }))}
                  meta={strip ? undefined : `Abonado este período ${formatCOP(paid)}`}
                  note={strip ? undefined : b.notes}
                />
              )
            }
            const mine = inRange.filter((s) => s.budgetId === b.id)
            const spent = mine.reduce((sum, s) => sum + s.amount, 0)
            const over = spent > b.amount
            const pct = b.amount ? (spent / b.amount) * 100 : 0
            return (
              <div key={b.id} className={clsx('rounded-xl border border-dashed px-3 py-3 bg-gradient-to-br via-s2 to-s2', over ? 'border-red-400/60 from-red-500/[0.12] shadow-[0_0_28px_-14px_rgba(239,68,68,0.7)]' : 'border-amber-400/50 from-amber-500/[0.12] shadow-[0_0_28px_-14px_rgba(245,158,11,0.7)]')}>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-amber-400/50 bg-amber-500/20 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.35)]" aria-hidden="true">
                    <Fuel size={14} />
                  </span>
                  <p className="min-w-0 flex-1 truncate text-sm font-semibold text-t1">
                    {b.concept}{b.paymentDay ? <span className="text-[11px] font-normal text-t2"> · día {b.paymentDay}</span> : null}
                  </p>
                  <span className="flex-shrink-0 font-mono text-xs text-t2">
                    <span className={clsx('font-bold', over ? 'text-red-300' : 'text-t1')}>{formatCOP(spent)}</span> / {formatCOP(b.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openSpend(b)}
                    aria-label={`Registrar gasto de ${b.concept}`}
                    className="inline-flex flex-shrink-0 items-center gap-1 rounded-lg border border-amber-400/60 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 transition hover:bg-amber-500/25"
                  >
                    <Plus size={12} aria-hidden="true" /> <span className="hidden sm:inline">Registrar</span>
                  </button>
                </div>

                <div className="mt-2.5 space-y-1 sm:pl-[38px]">
                  {/* how much of the estimate is gone, in a bright bar with its percentage */}
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.concept}: ${Math.round(pct)}% gastado`}>
                      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 3 : 0))}%`, background: over ? 'linear-gradient(90deg,#f87171,#ef4444)' : 'linear-gradient(90deg,#f59e0b,#fde047)', boxShadow: pct > 0 ? `0 0 10px ${over ? 'rgba(239,68,68,.6)' : 'rgba(245,158,11,.6)'}` : undefined }} />
                    </div>
                    <span className={clsx('w-10 flex-shrink-0 text-right font-mono text-[11px] font-bold', over ? 'text-red-300' : 'text-amber-300')}>{Math.round(pct)}%</span>
                  </div>
                  <p className={clsx('text-[11px]', over ? 'text-red-300' : 'text-t2')}>
                    {over ? `Te pasaste por ${formatCOP(spent - b.amount)}` : spent === 0 ? `Sin gastos este período · ${formatCOP(b.amount)} reservados` : `Quedan ${formatCOP(b.amount - spent)} reservados`}
                  </p>
                </div>

                {mine.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-white/[0.06] pt-2 pl-[38px]">
                    {mine.map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="min-w-0 text-t2">
                          {shortDate(s.date)}
                          {s.notes && <span className="block break-words text-[10px] italic text-t2">{s.notes}</span>}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="font-mono text-t1">−{formatCOP(s.amount)}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await ask('¿Eliminar este gasto registrado?', { title: 'Eliminar gasto' })) removeSpend(s.id).catch(() => showToast('No se pudo eliminar', 'error'))
                            }}
                            className="p-0.5 text-t2 hover:text-red-400 transition"
                            aria-label="Eliminar gasto"
                          >
                            <Trash2 size={11} />
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Register a real spend */}
      <Modal open={!!spendFor} onClose={() => setSpendFor(null)} title={spendFor ? `Registrar: ${spendFor.concept}` : ''}>
        <form onSubmit={onRegister} className="space-y-4">
          <Input label="Monto gastado (COP)" money placeholder="0" value={spend.amount} onChange={(e) => { setSpend({ ...spend, amount: e.target.value }); setError(null) }} />
          <Input label="Fecha" type="date" value={spend.date} onChange={(e) => setSpend({ ...spend, date: e.target.value })} />
          <AccountSelect label="¿De qué cuenta sale el dinero?" accounts={salary.accounts} value={accountId} onChange={setAccountId} outflow={Number(spend.amount) || 0} />
          <ObservationField value={spend.notes} onChange={(notes) => setSpend({ ...spend, notes })} />
          <AttachmentPicker file={file} onChange={setFile} />
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="modal-actions flex gap-2 pt-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setSpendFor(null)}>Cancelar</Button>
            <Button type="submit" className="flex-1" disabled={saving} notched>{saving ? 'Guardando…' : 'Registrar gasto'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
