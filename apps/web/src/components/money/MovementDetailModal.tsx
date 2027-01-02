import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ArrowRight, Banknote, Info, Landmark, MessageSquare, Pencil, Tag, Trash2 } from 'lucide-react'
import { FactGrid, InfoNote, PaymentHero } from '@/components/ui/PaymentDetail'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { IconActionButton } from '@/components/ui/IconActionButton'
import { NoteSheet } from '@/components/fixed/NotesCard'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import type { AccountLite } from '@/components/ui/AccountChip'
import { formatCOP } from '@/shared'
import { flowKind, type FlowItem } from './MoneyTimeline'
import { TagChip } from '@/components/ui/TagPicker'
import { useTags } from '@/hooks/useTags'
import { tagsOf } from '@/shared'

interface Props {
  item: FlowItem | null
  onClose: () => void
  accounts: AccountLite[]
}

/**
 * The detail of a movement that isn't a fixed expense, laid out like the fixed expense's own dialog: the kind with
 * its edit/delete actions on top, the amount and date, the details in grey, the observation, Cerrar. The receipt is one more action on top.
 */
export function MovementDetailModal({ item, onClose, accounts }: Props) {
  const { tags } = useTags()
  if (!item) return <Modal open={false} onClose={onClose} title="">{null}</Modal>
  const kind = flowKind(item.kind)
  const Icon = kind.icon
  const acc = accounts.find((a) => a.id === item.accountId)
  const to = item.toAccountId ? accounts.find((a) => a.id === item.toAccountId) : undefined
  const isTransfer = item.kind === 'transfer'
  const incoming = item.amount > 0 && !isTransfer

  const kindLabel = item.history ? `${kind.single} · anterior, no cuenta` : item.cash ? `${kind.single} · efectivo` : kind.single
  const tone = item.history ? '#94a3b8' : kind.color
  const accountColor = (acc as { color?: string } | undefined)?.color
  const accountName = acc ? acc.name : item.cash ? 'Efectivo (sin cuenta)' : item.accountId ? 'Una cuenta que ya no existe' : 'Sin cuenta'

  // where a movement that isn't managed here is managed
  const elsewhere = item.kind === 'household'
    ? { text: 'Los abonos se corrigen y eliminan desde el grupo.', to: '/hogar', label: 'Ir a Cuentas compartidas' }
    : isTransfer
      ? { text: 'Los traslados se hacen desde Finanzas.', to: '/finanzas', label: 'Ir a Finanzas' }
      : null

  const run = (fn?: () => void) => () => { onClose(); fn?.() }
  const title = `${item.concept} · ${format(item.date, 'MMM yyyy', { locale: es })}`

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-4">
        <PaymentHero
          tone={tone}
          icon={<Icon size={26} />}
          badge={<span className="inline-block rounded-md border px-2 py-1 text-[11px] font-bold" style={{ color: tone, borderColor: `${tone}66`, backgroundColor: `${tone}1f` }}>{kindLabel}</span>}
          aside={<>
            {item.attachmentId && <AttachmentButton action attachmentId={item.attachmentId} />}
            {item.onEdit && <IconActionButton icon={Pencil} tone="edit" label={item.kind === 'income' ? 'Corregir: concepto, monto, fecha, cuenta o comprobante' : 'Editar: corregir descripción, monto, fecha, categoría o cuenta'} onClick={run(item.onEdit)} />}
            {item.onDelete && <IconActionButton icon={Trash2} tone="danger" label={item.kind === 'adjustment' ? 'Deshacer este descuadre: la cuenta vuelve al saldo que tenía antes' : incoming ? 'Eliminar este ingreso: la cuenta deja de contarlo' : 'Eliminar este gasto: la cuenta recupera el dinero'} onClick={run(item.onDelete)} />}
          </>}
          label={isTransfer ? 'Se trasladó' : incoming ? 'Entró' : 'Salió'}
          figure={`${isTransfer ? '' : incoming ? '+' : '−'}${formatCOP(Math.abs(item.amount))}`}
          caption={<span className="inline-block first-letter:uppercase">{format(item.date, "EEEE d 'de' MMMM yyyy", { locale: es })}</span>}
        />

        <FactGrid facts={[
          !!item.sub && item.sub !== kind.single && { label: item.kind === 'household' ? 'Grupo' : item.kind === 'income' ? 'Tipo' : isTransfer ? 'Detalle' : 'Categoría', value: item.sub, icon: <Tag size={17} />, color: tone },
          isTransfer
            ? { label: 'Movimiento', value: <span className="inline-flex flex-wrap items-center gap-1.5">{acc?.name ?? 'Una cuenta'} <ArrowRight size={13} aria-label="a" /> {to?.name ?? 'otra cuenta'}</span>, icon: <Landmark size={17} />, color: accountColor, wide: true }
            : { label: incoming ? 'Llegó a' : 'Pagado desde', value: accountName, icon: item.cash ? <Banknote size={17} /> : <Landmark size={17} />, color: accountColor },
        ]} />

        {item.cash && <InfoNote icon={<Info size={15} />}>Registrado sin cuenta: queda en tu historial, pero no se suma ni se resta de tus cuentas, del resumen ni de la proyección.</InfoNote>}
        {item.history && <InfoNote icon={<Info size={15} />}>Registro de antes de que los gastos se contaran en tu dinero: se muestra como historial.</InfoNote>}

        {tagsOf(item.tagIds, tags).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-t2">Etiquetas:</span>
            {tagsOf(item.tagIds, tags).map((t) => <TagChip key={t.id} tag={t} size="sm" />)}
          </div>
        )}
        {item.notes?.trim() && <NoteSheet title="Observación" tone="sky" icon={<MessageSquare size={12} />}>{item.notes.trim()}</NoteSheet>}

        {elsewhere && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-t2">
            {elsewhere.text}
            <Link to={elsewhere.to} onClick={onClose} className="inline-flex items-center gap-1 font-semibold text-brand-300 hover:text-brand-200">
              {elsewhere.label} <ArrowRight size={12} aria-hidden="true" />
            </Link>
          </p>
        )}

        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cerrar</Button>
        </div>
      </div>
    </Modal>
  )
}
