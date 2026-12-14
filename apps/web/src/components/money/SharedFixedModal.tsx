import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { CalendarClock, Calculator, ReceiptText, Tag, Users } from 'lucide-react'
import { AppIcon } from '@/components/ui/AppIcon'
import { FactGrid, InfoNote, PaymentHero, dueText } from '@/components/ui/PaymentDetail'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { Avatar } from '@/components/ui/Avatar'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { STATUS_META, entryStatusKey } from '@/components/fixed/status'
import { FIXED_EXPENSE_CATEGORIES, amountFor, formatCOP } from '@/shared'
import type { TimelineEntry } from './MoneyTimeline'
import { useAuth } from '@/hooks/useAuth'

/**
 * A fixed expense a family member shared, read only and laid out like the user's own fixed expense dialog: its state,
 * what was paid and when (or what is due), the estimate and the category. It is theirs to pay and manage.
 */
export function SharedFixedModal({ entry, onClose }: { entry: TimelineEntry | null; onClose: () => void }) {
  const { user } = useAuth()
  if (!entry?.owner) return <Modal open={false} onClose={onClose} title="">{null}</Modal>
  const owner = entry.owner
  const sk = entryStatusKey(entry)
  const cat = FIXED_EXPENSE_CATEGORIES.find((c) => c.id === entry.fe.category)
  const pay = entry.owed.length === 0 ? entry.payment : null
  const [y, m] = entry.hostMonth.split('-').map(Number)
  const title = `${entry.fe.concept} · ${format(new Date(y, m - 1, 1), 'MMM yyyy', { locale: es })}`

  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-4">
        <PaymentHero
          tone={STATUS_META[sk].dot}
          icon={cat ? <AppIcon name={cat.icon} size={26} /> : <ReceiptText size={26} />}
          badge={<span className={clsx('inline-block rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider border', STATUS_META[sk].chip)}>{STATUS_META[sk].label}</span>}
          aside={<>
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-rose-300"><Avatar name={owner.name} photoURL={owner.photo} size={26} /> Gasto de {owner.name}</span>
            {(pay as any)?.attachmentId && <AttachmentButton action attachmentId={(pay as any).attachmentId} />}
          </>}
          label={!pay ? 'Por pagar' : pay.paidBy === user?.uid ? 'Lo pagaste tú' : pay.paidBy ? `Pagó ${pay.paidByName ?? 'otra persona'}` : `Pagó ${owner.name}`}
          figure={formatCOP(pay ? pay.paidAmount : entry.total)}
          caption={pay
            ? `El ${format(pay.paymentDate instanceof Date ? pay.paymentDate : new Date(pay.paymentDate as any), "d 'de' MMMM yyyy", { locale: es })}`
            : entry.due ? `${dueText(entry.due)} · ${format(entry.due, "d 'de' MMMM", { locale: es })}` : 'Sin fecha de vencimiento'}
        />
        <FactGrid facts={[
          { label: 'Estimado', value: <span className="font-mono">{formatCOP(amountFor(entry.fe, entry.hostMonth))}</span>, icon: <Calculator size={17} /> },
          !!cat && { label: 'Categoría', value: cat.label, icon: <Tag size={17} />, color: cat.color },
          !pay && !!entry.due && { label: 'Vencimiento', value: <span className="capitalize">{format(entry.due, "EEEE d 'de' MMMM", { locale: es })}</span>, icon: <CalendarClock size={17} />, color: STATUS_META[sk].dot },
        ]} />
        <InfoNote icon={<Users size={15} />}>{pay?.paidBy === user?.uid
          ? `Salió de tu cuenta y en el grupo ${owner.name} te debe su parte.`
          : (entry.fe.payableBy ?? []).includes(user?.uid)
            ? `Lo dividen en el grupo: lo puede pagar ${owner.name} o tú, desde tu cuenta.`
            : `${owner.name} te lo comparte desde su familia: lo paga y lo administra en su app, y no se cuenta en tu dinero.`}</InfoNote>
        <div className="modal-actions flex gap-2 pt-2"><Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cerrar</Button></div>
      </div>
    </Modal>
  )
}
