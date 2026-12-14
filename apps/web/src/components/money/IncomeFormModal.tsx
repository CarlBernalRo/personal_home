import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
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
  concept: z.string().min(1, 'Concepto requerido'),
  amount:  z.coerce.number().positive('El monto debe ser mayor a 0'),
  date:    z.string().min(1),
})
type IncomeForm = z.infer<typeof incomeSchema>

/** A one-off income (the salary is confirmed from its own card): it adds to the chosen account and to its period. */
export function IncomeFormModal({ open, onClose, salary }: { open: boolean; onClose: () => void; salary: SalaryState }) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [account, setAccount] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const form = useForm<IncomeForm>({ resolver: zodResolver(incomeSchema), defaultValues: { date: format(new Date(), 'yyyy-MM-dd') } })

  useEffect(() => {
    if (!open) return
    form.reset({ concept: '', amount: undefined as any, date: format(new Date(), 'yyyy-MM-dd') })
    setAccount(salary.depositAccountId || salary.accounts[0]?.id || '')
    setFile(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const recent = recentOnes(salary.allExtras ?? [], (e: any) => e.concept, (e: any) => e.date).slice(0, 5)

  async function onSubmit(data: IncomeForm) {
    if (!user) return
    setSaving(true)
    try {
      const date = new Date(data.date + 'T12:00:00')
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
    <Modal open={open} onClose={onClose} title="Nuevo ingreso">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <Input label="Monto (COP)" money placeholder="0" autoFocus {...form.register('amount')} error={form.formState.errors.amount?.message} />
        <div className="space-y-1.5">
          <Input label="Concepto" placeholder="ej. Proyecto freelance, bono, venta…" autoComplete="off" {...form.register('concept')} error={form.formState.errors.concept?.message} />
          {recent.length > 0 && !form.watch('concept') && (
            <div className="flex flex-wrap gap-1.5" aria-label="Usados antes">
              {recent.map((r) => (
                <button key={r.name} type="button" onClick={() => form.setValue('concept', r.name, { shouldValidate: true })} className="rounded-full border border-white/10 bg-[#1f2445] px-2.5 py-1 text-[11px] font-semibold text-[#d3dde3] transition hover:border-brand-400/50 hover:text-white">
                  {r.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <Input label="Fecha" type="date" {...form.register('date')} />
        <AccountSelect label="¿A qué cuenta llegó?" accounts={salary.accounts} value={account} onChange={setAccount} noneLabel="Sin sumar a una cuenta" />
        <Disclosure id="income-more" variant="inline" title="Más detalles (comprobante)">
          <AttachmentPicker file={file} onChange={setFile} />
        </Disclosure>
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={saving} notched>{saving ? 'Guardando…' : 'Guardar ingreso'}</Button>
        </div>
      </form>
    </Modal>
  )
}
