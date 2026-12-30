import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import clsx from 'clsx'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { addAccountAdjustment } from '@/lib/firestore'
import { ADJUSTMENT_CAUSES, formatCOP, type AdjustmentCause } from '@/shared'

interface Props {
  open: boolean
  onClose: () => void
  userId: string
  accounts: { id: string; name: string; balance: number; parentId?: string }[]
  onDone: () => void
}

/**
 * Descuadre: the user says what the bank shows for one account and why it differs; the app records the difference
 * with that cause (to study later) and the account ends up matching the bank.
 */
export function AdjustmentModal({ open, onClose, userId, accounts, onDone }: Props) {
  const { showToast } = useToast()
  // a cuenta hija lives inside its parent's bank account: the bank only knows the parent
  const own = accounts.filter((a) => !a.parentId || !accounts.some((p) => p.id === a.parentId))
  const [accountId, setAccountId] = useState('')
  const [bank, setBank] = useState('')
  const [cause, setCause] = useState<AdjustmentCause>('unknown')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setAccountId(own[0]?.id ?? '')
    setBank('')
    setCause('unknown')
    setNote('')
    setDate(format(new Date(), 'yyyy-MM-dd'))
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const acc = own.find((a) => a.id === accountId)
  const bankValue = bank.trim() === '' ? null : Number(bank)
  const diff = acc && bankValue !== null && Number.isFinite(bankValue) ? Math.round(bankValue - acc.balance) : null
  const causeHint = ADJUSTMENT_CAUSES.find((c) => c.id === cause)?.hint

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!acc) return setError('Elige la cuenta')
    if (bankValue === null || !Number.isFinite(bankValue)) return setError('Escribe cuánto dice el banco')
    const [y, m, d] = date.split('-').map(Number)
    setSaving(true)
    try {
      const { difference } = await addAccountAdjustment({
        userId, accountId: acc.id, appBalance: acc.balance, bankBalance: bankValue, date: new Date(y, m - 1, d, 12), cause, note,
      })
      onClose()
      onDone()
      showToast(difference === 0 ? `${acc.name} ya estaba cuadrada` : `${acc.name} cuadrada con el banco`, 'success')
    } catch {
      showToast('No se pudo registrar el descuadre', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Cuadrar una cuenta con el banco">
      <form onSubmit={onSubmit} className="space-y-4">
        <Select
          label="Cuenta"
          value={accountId}
          onChange={(e) => { setAccountId(e.target.value); setError(null) }}
          options={own.map((a) => ({ value: a.id, label: a.name }))}
        />
        {acc && (
          <p className="text-[12px] text-[#cfd9e0]">La app dice que tiene <b className="text-white">{formatCOP(acc.balance)}</b>.</p>
        )}
        <Input label="¿Cuánto dice el banco?" money placeholder="0" autoFocus value={bank} onChange={(e) => { setBank(e.target.value); setError(null) }} />

        {diff !== null && (
          <div className={clsx(
            'rounded-xl border p-3 text-[12px] leading-snug',
            diff === 0 ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-500'
              : diff < 0 ? 'border-amber-400/40 bg-amber-500/10 text-amber-200' : 'border-sky-400/40 bg-sky-500/10 text-sky-200',
          )}>
            {diff === 0
              ? 'Coinciden: queda registrado que la revisaste, sin mover el saldo.'
              : diff < 0
                ? <>La app tiene <b>{formatCOP(-diff)}</b> de más. Se descuentan para que quede en {formatCOP(bankValue!)}.</>
                : <>La app tiene <b>{formatCOP(diff)}</b> de menos. Se suman para que quede en {formatCOP(bankValue!)}.</>}
          </div>
        )}

        <div className="space-y-1">
          <Select
            label="¿Por qué crees que no cuadra?"
            value={cause}
            onChange={(e) => setCause(e.target.value as AdjustmentCause)}
            options={ADJUSTMENT_CAUSES.map((c) => ({ value: c.id, label: c.label }))}
          />
          {causeHint && <p className="text-[11px] text-[#cfd9e0]">{causeHint}</p>}
        </div>
        <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Input label="Nota (opcional)" placeholder="ej. Movimientos del 16 y 17 sin revisar" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={saving} notched>{saving ? 'Cuadrando…' : 'Cuadrar cuenta'}</Button>
        </div>
      </form>
    </Modal>
  )
}
