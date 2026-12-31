import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { AttachmentPicker } from '@/components/pending/AttachmentPicker'
import { formatCOP } from '@/shared'

/** Where the account of this payment stands for the viewer: money that left them, money that came to them, or neither. */
export type PaymentRole = 'out' | 'in' | 'none'

export interface PaymentEditTarget {
  ids: string[]
  title: string
  /** "Caro → Ale" */
  who: string
  amount: number
  date: string
  notas: string
  role: PaymentRole
  accountId: string
  attachmentId: string | null
  /** Why the amount cannot be changed here (null = it can). */
  amountLock: string | null
}

export interface PaymentEditValues { amount: number; date: string; notas: string; accountId: string; file: File | null; dropAttachment: boolean }

interface Props {
  target: PaymentEditTarget | null
  accounts: { id: string; name: string; balance: number }[]
  saving: boolean
  onClose: () => void
  onSave: (v: PaymentEditValues) => void
}

/** Corrects a payment of the group the same way a fixed expense's payment is corrected: amount, date, account, notes, receipt. */
export function PaymentEditModal({ target, accounts, saving, onClose, onSave }: Props) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [notas, setNotas] = useState('')
  const [accountId, setAccountId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [drop, setDrop] = useState(false)

  useEffect(() => {
    if (!target) return
    setAmount(String(target.amount)); setDate(target.date); setNotas(target.notas); setAccountId(target.accountId); setFile(null); setDrop(false)
  }, [target])

  if (!target) return null
  const value = Number(amount) || 0
  const changed = value !== target.amount || date !== target.date || notas.trim() !== target.notas.trim() || accountId !== target.accountId || !!file || drop
  const canSave = changed && value > 0 && !!date && !saving

  return (
    <Modal open={!!target} onClose={onClose} title="Corregir el pago">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (canSave) onSave({ amount: value, date, notas: notas.trim(), accountId, file, dropAttachment: drop }) }}>
        <div className="rounded-xl border border-line bg-s2 p-3">
          <p className="text-sm font-semibold text-t1">{target.title}</p>
          <p className="text-[11px] text-t2">{target.who} · {formatCOP(target.amount)}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Input label="Monto del pago (COP)" money value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!!target.amountLock} />
            {target.amountLock && <p className="text-[10px] leading-snug text-t2">{target.amountLock}</p>}
          </div>
          <Input label="Fecha del pago" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {target.role !== 'none' && (
          <AccountSelect
            label={target.role === 'out' ? '¿De qué cuenta salió?' : '¿A qué cuenta te llegó?'}
            accounts={accounts}
            value={accountId}
            onChange={setAccountId}
            noneLabel={target.role === 'out' ? 'Sin descontar de una cuenta' : 'Sin sumar a una cuenta'}
            {...(target.role === 'out' ? { outflow: value } : {})}
          />
        )}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-t2" htmlFor="pay-edit-notes">Notas del pago</label>
          <textarea id="pay-edit-notes" value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} maxLength={500} placeholder="Opcional"
            className="w-full resize-y rounded-xl border border-line bg-s2 px-3 py-2 text-sm text-t1 placeholder-t3 outline-none transition focus:border-brand-400" />
        </div>
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-t2">Comprobante</span>
          {target.attachmentId && !file && (drop ? (
            <p className="flex items-center gap-2 text-xs text-warn">Se quitará el comprobante actual.
              <button type="button" onClick={() => setDrop(false)} className="font-semibold underline">Deshacer</button>
            </p>
          ) : (
            <div className="flex items-center gap-3">
              <AttachmentButton attachmentId={target.attachmentId} label="Ver comprobante actual" />
              <button type="button" onClick={() => setDrop(true)} className="text-xs font-semibold text-danger hover:opacity-80">Quitar</button>
            </div>
          ))}
          <AttachmentPicker file={file} onChange={setFile} />
          {target.attachmentId && file && <p className="text-[10px] text-t2">Reemplazará al comprobante actual.</p>}
        </div>
        <p className="text-[10px] leading-snug text-t2">
          {target.role === 'in'
            ? 'Tu ingreso se ajusta solo: si cambias el monto o la cuenta, la anterior deja de tenerlo y la nueva lo recibe.'
            : target.role === 'out'
            ? 'El saldo de tus cuentas se ajusta solo: si cambias el monto o la cuenta, la anterior recupera lo que corresponde y la nueva lo paga.'
            : 'Es un pago entre otras personas: no mueve ninguna de tus cuentas.'}
          {' '}Si cambias el monto, el pago se vuelve a repartir entre las deudas, de la más antigua a la más nueva.
        </p>
        <div className="modal-actions flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={!canSave}>{saving ? 'Guardando…' : 'Guardar cambios'}</Button>
        </div>
      </form>
    </Modal>
  )
}
