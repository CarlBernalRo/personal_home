import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { AttachmentPicker } from '@/components/pending/AttachmentPicker'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/hooks/useAuth'
import { Disclosure } from '@/components/ui/Disclosure'
import { recentOnes } from './recentOnes'
import { withAttachment } from '@/lib/attachments'
import type { SalaryState } from '@/hooks/useSalary'

const incomeSchema = z.object({
  // the salary needs no concept (it is "Sueldo")
  concept: z.string(),
  amount:  z.coerce.number().positive('El monto debe ser mayor a 0'),
  date:    z.string().min(1),
})
type IncomeForm = z.infer<typeof incomeSchema>

/** An income already registered, to correct it. */
export interface EditableIncome {
  id: string
  kind: 'extra' | 'salary'
  concept: string
  amount: number
  date: Date
  accountId?: string
  attachmentId?: string
}

/** An income that came from a group payment: its amount is the payment's, so it is corrected from the group. */
const fromGroup = (concept: string) => /^Pago recibido de /.test(concept)

/**
 * A new income: a one-off one, or the salary — the pay day still due, or the next one when it arrived ahead of time (it
 * then stands for that pay day: the app does not ask for it again and the new period starts the day it came in).
 * With `editing`, the same form corrects one already registered (its account follows the change).
 */
export function IncomeFormModal({ open, onClose, salary, editing = null }: { open: boolean; onClose: () => void; salary: SalaryState; editing?: EditableIncome | null }) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [account, setAccount] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [dropReceipt, setDropReceipt] = useState(false)
  const [saving, setSaving] = useState(false)
  const [kind, setKind] = useState<'extra' | 'salary'>('extra')
  // the pay day a salary registered now stands for: the one already due, else the next one
  const payDay = !editing && salary.schedule ? salary.pending ?? salary.upcoming ?? null : null
  const lockedAmount = !!editing && fromGroup(editing.concept)
  const form = useForm<IncomeForm>({ resolver: zodResolver(incomeSchema), defaultValues: { date: format(new Date(), 'yyyy-MM-dd') } })

  useEffect(() => {
    if (!open) return
    if (editing) {
      form.reset({ concept: editing.kind === 'salary' ? '' : editing.concept, amount: editing.amount as any, date: format(editing.date, 'yyyy-MM-dd') })
      setKind(editing.kind)
      setAccount(editing.accountId ?? '')
    } else {
      form.reset({ concept: '', amount: undefined as any, date: format(new Date(), 'yyyy-MM-dd') })
      setKind('extra')
      setAccount(salary.depositAccountId || salary.accounts[0]?.id || '')
    }
    setFile(null)
    setDropReceipt(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id])

  const recent = recentOnes(salary.allExtras ?? [], (e: any) => e.concept, (e: any) => e.date).slice(0, 5)

  async function onSubmit(data: IncomeForm) {
    if (!user) return
    setSaving(true)
    try {
      const date = new Date(data.date + 'T12:00:00')
      if (editing) {
        if (editing.kind !== 'salary' && !data.concept.trim()) { form.setError('concept', { message: 'Concepto requerido' }); return }
        const amount = lockedAmount ? editing.amount : data.amount
        await withAttachment(user.uid, file, (newId) => salary.editIncome(editing.id, {
          ...(editing.kind === 'salary' ? {} : { concept: data.concept.trim() }),
          amount, date, accountId: account,
          // a new receipt replaces the old one; "quitar" takes it away; otherwise it stays as it was
          ...(newId ? { attachmentId: newId } : dropReceipt ? { attachmentId: null } : {}),
        }))
        onClose()
        showToast('Ingreso corregido', 'success')
        return
      }
      if (kind === 'salary' && payDay) {
        await withAttachment(user.uid, file, (attachmentId) => salary.confirm(payDay, data.amount, account, attachmentId, date))
        onClose()
        showToast('Salario registrado', 'success')
        return
      }
      if (!data.concept.trim()) { form.setError('concept', { message: 'Concepto requerido' }); return }
      await withAttachment(user.uid, file, (attachmentId) => salary.addExtra(data.concept.trim(), data.amount, date, account, attachmentId))
      onClose()
      showToast('Ingreso agregado', 'success')
    } catch {
      showToast('Error al guardar el ingreso', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? (editing.kind === 'salary' ? 'Corregir salario' : 'Corregir ingreso') : 'Nuevo ingreso'}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {payDay && (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 p-1" role="radiogroup" aria-label="Tipo de ingreso">
            {([['extra', 'Ingreso adicional'], ['salary', 'Mi salario']] as const).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k}
                onClick={() => { setKind(k); if (k === 'salary' && !form.getValues('amount')) form.setValue('amount', payDay.amount as any) }}
                className={clsx('rounded-lg px-3 py-2 text-sm font-semibold transition', kind === k ? 'bg-brand-500/20 text-brand-200' : 'text-t2 hover:text-white')}>
                {label}
              </button>
            ))}
          </div>
        )}
        {kind === 'salary' && payDay && (
          <p className="rounded-lg border border-brand-400/30 bg-brand-500/[0.08] px-3 py-2 text-xs leading-snug text-t2">
            Es el pago de salario del <b className="text-white">{format(payDay.date, "d 'de' MMMM", { locale: es })}</b>.
            {new Date(form.watch('date') + 'T12:00:00').getTime() < payDay.date.getTime() && ' Como llegó antes, la app no te lo volverá a pedir ese día y el nuevo período empieza en la fecha en que llegó.'}
          </p>
        )}
        <Input label="Monto (COP)" money placeholder="0" autoFocus={!editing} readOnly={lockedAmount} {...form.register('amount')} error={form.formState.errors.amount?.message} />
        {lockedAmount && (
          <p className="-mt-2 text-[11px] leading-snug text-t3">Este ingreso viene de un pago en un grupo: el monto se corrige desde el grupo, en el pago, para que la deuda y tu cuenta sigan cuadrando.</p>
        )}
        {editing && !lockedAmount && (
          <p className="-mt-2 text-[11px] leading-snug text-t3">Al guardar, la cuenta se ajusta sola: deja de contar lo anterior y cuenta lo nuevo.</p>
        )}
        {kind === 'extra' && <div className="space-y-1.5">
          <Input label="Concepto" placeholder="ej. Proyecto freelance, bono, venta…" autoComplete="off" {...form.register('concept')} error={form.formState.errors.concept?.message} />
          {!editing && recent.length > 0 && !form.watch('concept') && (
            <div className="flex flex-wrap gap-1.5" aria-label="Usados antes">
              {recent.map((r) => (
                <button key={r.name} type="button" onClick={() => form.setValue('concept', r.name, { shouldValidate: true })} className="rounded-full border border-white/10 bg-s2 px-2.5 py-1 text-[11px] font-semibold text-t2 transition hover:border-brand-400/50 hover:text-white">
                  {r.name}
                </button>
              ))}
            </div>
          )}
        </div>}
        <Input label={kind === 'salary' ? 'Fecha en que llegó' : 'Fecha'} type="date" {...form.register('date')} />
        <AccountSelect label="¿A qué cuenta llegó?" accounts={salary.accounts} value={account} onChange={setAccount} noneLabel="Sin sumar a una cuenta" />
        <Disclosure id="income-more" variant="inline" title={editing?.attachmentId ? 'Comprobante (ya tiene uno)' : 'Más detalles (comprobante)'}>
          {editing?.attachmentId && !file && (
            <label className="mb-2 flex items-center gap-2 text-xs text-t2">
              <input type="checkbox" checked={dropReceipt} onChange={(e) => setDropReceipt(e.target.checked)} />
              Quitar el comprobante que tiene
            </label>
          )}
          <AttachmentPicker file={file} onChange={setFile} />
          {editing?.attachmentId && <p className="mt-1 text-[11px] text-t3">Si eliges otro archivo, reemplaza al que tiene.</p>}
        </Disclosure>
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={saving} notched>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : kind === 'salary' ? 'Registrar salario' : 'Guardar ingreso'}</Button>
        </div>
      </form>
    </Modal>
  )
}
