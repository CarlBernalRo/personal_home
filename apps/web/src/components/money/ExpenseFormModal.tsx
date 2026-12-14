import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { ObservationField } from '@/components/ui/ObservationField'
import { AttachmentPicker } from '@/components/pending/AttachmentPicker'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/hooks/useAuth'
import { withAttachment } from '@/lib/attachments'
import { PERSONAL_CATEGORIES } from '@/shared'
import type { SalaryState } from '@/hooks/useSalary'
import { TagPicker } from '@/components/ui/TagPicker'
import { Disclosure } from '@/components/ui/Disclosure'
import { recentOnes } from './recentOnes'

const schema = z.object({
  description: z.string().min(1, 'Descripción requerida'),
  amount:      z.coerce.number().positive('Monto debe ser mayor a 0'),
  category:    z.string().min(1),
  date:        z.string().min(1, 'Fecha requerida'),
})
type FormData = z.infer<typeof schema>

const CATEGORY_OPTIONS = PERSONAL_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))

/** A spend being corrected: what the form starts from. */
export interface EditableSpend {
  id: string
  description: string
  amount: number
  category: string
  date: Date
  accountId?: string
  notes?: string
  tagIds?: string[]
  /** Registered against an occasional expense: the title says so. */
  occasional?: boolean
}

interface Props {
  open: boolean
  onClose: () => void
  /** The spend being corrected (null = a new additional spend). */
  editing: EditableSpend | null
  salary: SalaryState
}

/** New additional spend, or the correction of one already registered (additional or occasional). */
export function ExpenseFormModal({ open, onClose, editing, salary }: Props) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [accountId, setAccountId] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [tagIds, setTagIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(schema) as any,
    defaultValues: { date: format(new Date(), 'yyyy-MM-dd'), category: 'otro' },
  })

  useEffect(() => {
    if (!open) return
    setFile(null)
    if (editing) {
      reset({ description: editing.description, amount: editing.amount, category: editing.category || 'otro', date: format(editing.date, 'yyyy-MM-dd') })
      setAccountId(editing.accountId ?? '')
      setNotes(editing.notes ?? '')
      setTagIds(editing.tagIds ?? [])
    } else {
      reset({ date: format(new Date(), 'yyyy-MM-dd'), category: 'otro', description: '', amount: undefined as any })
      setAccountId(salary.pickAccount())
      setNotes('')
      setTagIds([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  // what was spent on before: a tap fills the description and its category; typing one of them picks its category too
  const recent = recentOnes(salary.personal ?? [], (e: any) => e.description, (e: any) => e.date)
  const typed = (watch('description') ?? '').trim().toLowerCase()
  const match = typed ? recent.find((r) => r.name.toLowerCase() === typed) : undefined
  useEffect(() => {
    if (!editing && match) setValue('category', match.item.category || 'otro')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match?.name])
  const suggestions = typed ? recent.filter((r) => r.name.toLowerCase().includes(typed) && r.name.toLowerCase() !== typed).slice(0, 4) : recent.slice(0, 5)

  async function onSubmit(data: FormData) {
    setSaving(true)
    try {
      const values = {
        description: data.description.trim(),
        amount:      data.amount,
        category:    data.category,
        date:        new Date(data.date + 'T12:00:00'),
        accountId,
        notes,
        tagIds,
      }
      if (editing) {
        await salary.editPersonalExpense(editing.id, values, { amount: editing.amount, accountId: editing.accountId })
      } else {
        await withAttachment(user!.uid, file, (attachmentId) => salary.addPersonalExpense({ ...values, attachmentId }))
      }
      salary.rememberAccount(accountId)
      onClose()
      showToast(editing ? 'Gasto actualizado' : 'Gasto adicional guardado', editing ? 'edit' : 'success')
    } catch {
      showToast('Error al guardar el gasto', 'error')
    } finally {
      setSaving(false)
    }
  }

  const title = editing ? (editing.occasional ? 'Editar gasto ocasional' : 'Editar gasto adicional') : 'Nuevo gasto adicional'

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Input label="Monto (COP)" money placeholder="0" autoFocus={!editing} {...register('amount')} error={errors.amount?.message} />
        <div className="space-y-1.5">
          <Input label="¿En qué?" placeholder="ej. Almuerzo, un juego, Uber…" autoComplete="off" {...register('description')} error={errors.description?.message} />
          {!editing && suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Usados antes">
              {suggestions.map((r) => (
                <button key={r.name} type="button" onClick={() => { setValue('description', r.name, { shouldValidate: true }); setValue('category', r.item.category || 'otro'); if (r.item.accountId) setAccountId(r.item.accountId) }}
                  className="rounded-full border border-white/10 bg-[#1f2445] px-2.5 py-1 text-[11px] font-semibold text-[#d3dde3] transition hover:border-brand-400/50 hover:text-white">
                  {r.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <Select label="Categoría" options={CATEGORY_OPTIONS} {...register('category')} />
        <Input label="Fecha" type="date" {...register('date')} error={errors.date?.message} />
        <AccountSelect label="¿De qué cuenta sale el dinero?" accounts={salary.accounts} value={accountId} onChange={setAccountId} outflow={Number(watch('amount')) || 0} />
        <Disclosure id="expense-more" variant="inline" title={editing?.occasional ? 'Más detalles (observación)' : 'Más detalles (observación, etiquetas, comprobante)'}>
          <ObservationField value={notes} onChange={setNotes} />
          {!editing?.occasional && <TagPicker value={tagIds} onChange={setTagIds} />}
          {editing?.occasional && <p className="text-[10px] text-[#cfd9e0]">Las etiquetas de un gasto ocasional vienen del ocasional al que pertenece (se cambian en su configuración).</p>}
          {!editing && <AttachmentPicker file={file} onChange={setFile} />}
        </Disclosure>
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={saving} notched>
            {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar gasto adicional'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
