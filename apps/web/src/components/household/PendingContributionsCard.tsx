import { useState } from 'react'
import { Check, HandCoins, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { KindChip, PendingShell } from '@/components/pending/PendingShell'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { confirmExpenseContribution, declineExpenseContribution } from '@/lib/firestore'
import { formatCOP } from '@/shared'

export interface PendingContribution {
  expenseId: string
  memberId: string
  description: string
  amount: number
  registeredByName: string
}

function Row({ item, accounts, onDone }: {
  item: PendingContribution
  accounts: { id: string; name: string; balance: number }[]
  onDone: () => void
}) {
  const { showToast } = useToast()
  const ask = useConfirm()
  const [accountId, setAccountId] = useState('')
  const [busy, setBusy] = useState<'confirm' | 'decline' | null>(null)

  async function confirm() {
    setBusy('confirm')
    try {
      await confirmExpenseContribution(item.expenseId, item.memberId, accountId || undefined)
      showToast('Aporte confirmado', 'success')
      onDone()
    } catch (e: any) {
      showToast(e?.message ?? 'No se pudo confirmar', 'error')
    } finally { setBusy(null) }
  }

  async function decline() {
    if (!(await ask(`¿Rechazar que pusiste ${formatCOP(item.amount)} en "${item.description}"? Se le avisará a ${item.registeredByName} para que lo corrija.`, { title: 'Rechazar aporte', confirmLabel: 'Rechazar' }))) return
    setBusy('decline')
    try {
      await declineExpenseContribution(item.expenseId, item.memberId)
      showToast('Aporte rechazado', 'delete')
      onDone()
    } catch (e: any) {
      showToast(e?.message ?? 'No se pudo rechazar', 'error')
    } finally { setBusy(null) }
  }

  return (
    <PendingShell
      ariaLabel={`Aporte por confirmar: ${item.description}`}
      color="#38bdf8"
      Icon={HandCoins}
      title={item.description}
      amount={<>{formatCOP(item.amount)}</>}
      amountTone="text-sky-300"
      meta={(
        <>
          <KindChip color="#38bdf8">Aporte a gasto compartido</KindChip>
          <span>{item.registeredByName} dice que pusiste este dinero</span>
        </>
      )}
      controls={<AccountSelect label="Sale de la cuenta" accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="Sin cuenta (solo queda registrado)" />}
      actions={(
        <>
          <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={decline}>
            {busy === 'decline' ? <Loader2 size={13} className="animate-spin" /> : <X size={13} />} Rechazar
          </Button>
          <Button type="button" size="sm" notched disabled={!!busy} onClick={confirm}>
            {busy === 'confirm' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Confirmar
          </Button>
        </>
      )}
    />
  )
}

/** What someone else declared you put into a shared household expense — nothing is real (no debt, no account, no "Mis gastos") until you say so here. */
export function PendingContributionsCard({ items, accounts, onDone }: {
  items: PendingContribution[]
  accounts: { id: string; name: string; balance: number }[]
  onDone: () => void
}) {
  if (items.length === 0) return null
  return (
    <section aria-label="Aportes por confirmar" className="space-y-3">
      <h2 className="flex items-center gap-2 font-pixel text-[9px] uppercase tracking-widest text-brand-400">
        Aportes por confirmar <span className="font-mono normal-case tracking-normal text-[#cfd9e0]">{items.length}</span><span className="h-px flex-1 bg-white/10" />
      </h2>
      {items.map((it) => <Row key={`${it.expenseId}_${it.memberId}`} item={it} accounts={accounts} onDone={onDone} />)}
    </section>
  )
}
