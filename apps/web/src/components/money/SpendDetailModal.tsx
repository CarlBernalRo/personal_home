import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { Calculator, Check, Landmark, MessageSquare, Pencil, Receipt, Repeat, ShoppingBag, Tag, Trash2, Users } from 'lucide-react'
import { AppIcon } from '@/components/ui/AppIcon'
import { Button } from '@/components/ui/Button'
import { IconActionButton } from '@/components/ui/IconActionButton'
import { Modal } from '@/components/ui/Modal'
import { FactGrid, InfoNote, PaymentHero } from '@/components/ui/PaymentDetail'
import { TagChip } from '@/components/ui/TagPicker'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { NoteSheet } from '@/components/fixed/NotesCard'
import { SERIES } from '@/components/dashboard/shared'
import { useTags } from '@/hooks/useTags'
import type { SalaryState } from '@/hooks/useSalary'
import { PERSONAL_CATEGORIES, formatCOP, tagsOf } from '@/shared'

interface Props {
  /** The registered expense that was picked (null = closed). */
  spend: any | null
  salary: SalaryState
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
}

/**
 * A registered spend (additional or occasional), read the same way as a paid fixed expense: what it was, how much and
 * when, its data and receipt, with correcting and removing on top.
 */
export function SpendDetailModal({ spend, salary, onClose, onEdit, onDelete }: Props) {
  const { tags } = useTags()
  if (!spend) return null

  const date = spend.date instanceof Date ? spend.date : new Date(spend.date)
  const occasional = !!spend.variableBudgetId
  const transfer = spend.familyTransfer as { toName?: string } | undefined
  const budget = occasional ? salary.budgets.find((b) => b.id === spend.variableBudgetId) : undefined
  const category = PERSONAL_CATEGORIES.find((c) => c.id === spend.category)
  const account = salary.accounts.find((a) => a.id === spend.accountId)
  const tone = occasional ? SERIES.occasional : SERIES.additional
  const KindIcon = occasional ? Receipt : ShoppingBag
  const concept = spend.description || (occasional ? 'Gasto ocasional' : 'Gasto adicional')
  const mine = tagsOf(spend.tagIds ?? budget?.tagIds, tags)

  return (
    <Modal open onClose={onClose} title={`${concept} · ${format(date, 'MMM yyyy', { locale: es })}`}>
      <div className="space-y-4">
        <PaymentHero
          tone={tone}
          icon={category ? <AppIcon name={category.icon} size={26} /> : <KindIcon size={26} />}
          badge={<span className="inline-block rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-wider" style={{ borderColor: `${tone}66`, backgroundColor: `${tone}1f`, color: tone }}>{transfer ? 'Transferencia' : occasional ? 'Ocasional' : 'Adicional'}</span>}
          aside={<>
            {spend.attachmentId && <AttachmentButton action attachmentId={spend.attachmentId} />}
            {!transfer && <IconActionButton icon={Pencil} tone="edit" label="Editar este gasto: corregir monto, fecha, cuenta o categoría" onClick={onEdit} />}
            <IconActionButton icon={Trash2} tone="danger" label="Eliminar este gasto: la cuenta recupera el dinero" onClick={onDelete} />
          </>}
          label={transfer ? `Enviaste a ${transfer.toName ?? 'un familiar'}` : 'Gastaste'}
          figure={formatCOP(spend.amount)}
          caption={<span className="inline-flex items-center gap-1"><Check size={13} aria-hidden="true" /> El {format(date, "d 'de' MMMM yyyy", { locale: es })}</span>}
        />
        {transfer && (
          <InfoNote icon={<Users size={15} />} tone="#f472b6">
            Está ligada a lo que {transfer.toName ?? 'tu familiar'} confirma, por eso no se edita ni se mueve de fecha.
          </InfoNote>
        )}
        <FactGrid facts={[
          !!budget && { label: 'Del ocasional', value: budget.concept, icon: <Repeat size={17} />, color: tone },
          !!budget && budget.amount > 0 && { label: 'Estimado del ocasional', value: <span className="font-mono">{formatCOP(budget.amount)}</span>, icon: <Calculator size={17} /> },
          {
            label: 'Pagado desde',
            value: spend.accountId ? account?.name ?? 'Una cuenta que ya no existe' : salary.movesMoney(date, spend.accountId) ? 'Sin cuenta' : 'Efectivo: no descuenta de tus cuentas',
            icon: <Landmark size={17} />,
            color: (account as any)?.color,
          },
          !!category && { label: 'Categoría', value: category.label, icon: <Tag size={17} />, color: category.color },
        ]} />
        {mine.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[#d3dde3]">Etiquetas:</span>
            {mine.map((t) => <TagChip key={t.id} tag={t} size="sm" />)}
          </div>
        )}
        {spend.notes?.trim() && <NoteSheet title="Observación" tone="sky" icon={<MessageSquare size={12} />}>{spend.notes.trim()}</NoteSheet>}
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cerrar</Button>
        </div>
      </div>
    </Modal>
  )
}
