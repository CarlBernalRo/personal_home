import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Calculator, CalendarCog, CalendarX2, Check, Landmark, Pencil, ReceiptText, Tag, Trash2, TrendingDown, TrendingUp, X, Zap } from 'lucide-react'
import { AppIcon } from '@/components/ui/AppIcon'
import { FactGrid, InfoNote, PaymentHero, dueText } from '@/components/ui/PaymentDetail'
import { STATUS_META, entryStatusKey, entryStatusLabel } from '@/components/fixed/status'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { MoneyInput } from '@/components/ui/MoneyInput'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { IconActionButton } from '@/components/ui/IconActionButton'
import { Select } from '@/components/ui/Select'
import { NotesCard, PaymentComment } from '@/components/fixed/NotesCard'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { AttachmentPicker } from '@/components/pending/AttachmentPicker'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/hooks/useAuth'
import { removeAttachment, saveAttachment, withAttachment } from '@/lib/attachments'
import { addFixedExpensePayments, deleteFixedExpensePayment, deleteFixedExpense, archiveFixedExpense, updateFixedExpensePayment, getHousehold, getHouseholdDebts, addHouseholdDebtsBatch } from '@/lib/firestore'
import { payLinkedFixed, syncFixedHouseholdShares } from '@/lib/fixedHousehold'
import { crossOptions, deleteRecipientPayment, payFixedByCrossing, type CrossOption } from '@/lib/fixedRecipient'
import { useMyHouseholds } from '@/hooks/useMyHouseholds'
import { GitMerge, Heart } from 'lucide-react'
import { useDisplayName } from '@/hooks/useDisplayName'
import { Users } from 'lucide-react'
import { FIXED_EXPENSE_CATEGORIES, formatCOP, paymentKey, amountFor, effectiveDue, monthKey, type MonthEntry, type OwedLine } from '@/shared'
import type { SalaryState } from '@/hooks/useSalary'
import { TagChip } from '@/components/ui/TagPicker'
import { useTags } from '@/hooks/useTags'
import { tagsOf, householdBalances, isNettedHousehold } from '@/shared'

/** The tags of a fixed expense, under its amount (its payments carry them). */
function FixedTags({ fe }: { fe: any }) {
  const { tags } = useTags()
  const mine = tagsOf(fe.tagIds, tags)
  if (mine.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-t2">Etiquetas:</span>
      {mine.map((t) => <TagChip key={t.id} tag={t} size="sm" />)}
    </div>
  )
}

const paySchema = z.object({
  paymentDate: z.string().min(1, 'Fecha requerida'),
})
type PayForm = z.infer<typeof paySchema>

const monthLabelOf = (m: string) => {
  const [y, mm] = m.split('-').map(Number)
  return format(new Date(y, mm - 1, 1), 'MMM yyyy', { locale: es })
}

interface Props {
  /** The fixed expense of a period that was picked (null = closed). */
  entry: MonthEntry<any> | null
  onClose: () => void
  expenses: any[]
  paymentIndex: Map<string, any>
  salary: SalaryState
  /** Something was paid, corrected or removed: read the fixed expenses again. */
  onChanged: () => Promise<void> | void
  /** Change a scheduled (one-off) expense in its own dialog. */
  onEditScheduled: (fe: any) => void
}

/**
 * The dialog of one fixed expense in a period: pay what is owed (one or several months at once, from an account,
 * with a comment and a receipt), or, once paid, see the payment, correct it or remove it.
 */
export function FixedPaymentModal({ entry, onClose, expenses, paymentIndex, salary, onChanged, onEditScheduled }: Props) {
  const { user } = useAuth()
  const myName = useDisplayName()
  const { showToast } = useToast()
  const ask = useConfirm()
  const accounts = salary.accounts
  const today = new Date()
  const currentMonth = monthKey(today)
  const payForm = useForm<PayForm>({ resolver: zodResolver(paySchema) as any })

  const [saving, setSaving] = useState(false)
  const [selected, setSelected] = useState<{ fe: any; month: string; owed: OwedLine[] } | null>(null)
  const [lines, setLines] = useState<OwedLine[]>([])
  const [checked, setChecked] = useState<string[]>([])
  const [lineError, setLineError] = useState<string | null>(null)
  const [editPay, setEditPay] = useState<{ amount: string; date: string; accountId: string; comment: string } | null>(null)
  const [savingPay, setSavingPay] = useState(false)
  const [accountId, setAccountId] = useState('')
  const [comment, setComment] = useState('')
  const [payFile, setPayFile] = useState<File | null>(null)
  const [editFile, setEditFile] = useState<File | null>(null)
  const [dropAttachment, setDropAttachment] = useState(false)

  // a new pick prepares the form: what is owed, all of it checked, today's date and the usual account
  useEffect(() => {
    if (!entry) { setSelected(null); return }
    const { fe, hostMonth, owed } = entry
    if (owed.length > 0) {
      const due = effectiveDue(fe, hostMonth)
      const defaultDate = hostMonth <= currentMonth || !due ? today : due
      payForm.reset({ paymentDate: format(defaultDate, 'yyyy-MM-dd') })
      setLines(owed.map((l) => ({ ...l })))
      setChecked(owed.map((l) => l.occMonth))
      setLineError(null)
      setComment('')
      setPayFile(null)
      setAccountId(salary.pickAccount(fe.accountId))
    }
    setSelected({ fe, month: hostMonth, owed })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry])

  const close = () => { setSelected(null); onClose() }
  // after any change to a payment: reload, and keep a household it is shared with in step (its share is created,
  // redone or removed there)
  const load = async () => {
    await onChanged()
    if (user) syncFixedHouseholdShares(user.uid).catch(() => {})
  }
  const setProgramming = ({ editing }: { editing: any }) => onEditScheduled(editing)

  // For a scheduled (one-off) expense: change the schedule itself, or remove it
  const scheduledIcons = selected?.fe.oneTime ? (
    <>
      <span className="w-px h-6 bg-white/15 first:hidden" aria-hidden="true" />
      <IconActionButton icon={CalendarCog} tone="edit" label="Editar el gasto programado: concepto, fecha, monto o cuenta" onClick={() => { const fe = selected.fe; close(); setProgramming({ editing: fe }) }} />
      <IconActionButton icon={CalendarX2} tone="danger" label="Eliminar el gasto programado (si ya lo pagaste, el pago se conserva)" onClick={() => deleteScheduled(selected.fe)} />
    </>
  ) : null

  // closing or switching payment leaves the correction form
  useEffect(() => { setEditPay(null) }, [selected])

  const selectedPayment = selected ? paymentIndex.get(paymentKey(selected.fe.id, selected.month)) : undefined

  // My fixed expense split in a group: what each other person's part of this payment is, and whether money they already
  // gave me (a saldo a favor in the group) covers it — or whether they paid me their part outside the app just now.
  const [group, setGroup] = useState<{ id: string; name: string; people: { uid: string; name: string; credit: number }[] } | null>(null)
  const [prepaid, setPrepaid] = useState<string[]>([])
  const [prepaidAccount, setPrepaidAccount] = useState('')
  useEffect(() => {
    setGroup(null); setPrepaid([])
    const link = selected?.fe.household as { householdId: string } | undefined
    if (!selected || !user || selected.fe.userId !== user.uid || !link?.householdId) return
    let live = true
    Promise.all([getHousehold(link.householdId), getHouseholdDebts(link.householdId)]).then(([hh, debts]) => {
      if (!live || !hh) return
      const members = (hh.members as string[] | undefined) ?? []
      const names = (hh.memberNames as Record<string, string> | undefined) ?? {}
      const netted = isNettedHousehold(hh)
      const pairs = netted ? [] : householdBalances(debts as any[], members).pairs
      const shareIds = ((selected.fe.household as any).shares as { memberId: string }[] | undefined)?.map((x) => x.memberId) ?? members
      setGroup({
        id: link.householdId, name: (hh.name as string) ?? 'el grupo',
        people: shareIds.filter((uid) => uid !== user.uid && members.includes(uid)).map((uid) => ({
          uid, name: names[uid] || 'Integrante',
          // money they gave me beyond what they owed me: it pays their next part by itself
          credit: pairs.find((pp) => pp.from === user.uid && pp.to === uid)?.overpaid ?? 0,
        })),
      })
      setPrepaidAccount(salary.pickAccount(selected.fe.accountId))
    }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.fe.id, user?.uid])
  /** One person's part of what is being paid now (every checked month). */
  const partOf = (uid: string) => {
    const link = selected?.fe.household as { splitMode?: string; shares?: { memberId: string; percentage?: number }[] } | undefined
    const shares = link?.shares ?? []
    const total = lines.filter((l) => checked.includes(l.occMonth)).reduce((sum, l) => sum + l.amount, 0)
    if (link?.splitMode === 'percentage') return Math.round(total * ((shares.find((x) => x.memberId === uid)?.percentage ?? 0) / 100))
    return shares.length > 0 ? Math.round(total / shares.length) : 0
  }

  // My fixed expense whose payment is money for a family member: it can be paid by crossing it with what they owe me in
  // a group instead of transferring. Where they owe me is read when the dialog opens.
  const myHouseholds = useMyHouseholds()
  const recipient = selected && user && selected.fe.userId === user.uid ? (selected.fe.recipient as { uid: string; name: string } | null | undefined) ?? null : null
  const [crossOpts, setCrossOpts] = useState<CrossOption[] | null>(null)
  const [payHow, setPayHow] = useState<'account' | 'cross'>('account')
  const [crossHousehold, setCrossHousehold] = useState('')
  const [crossAmount, setCrossAmount] = useState(0)
  const householdsKey = myHouseholds.map((h) => `${h.id}:${h.members.length}`).join(',')
  useEffect(() => {
    setCrossOpts(null); setPayHow('account'); setCrossHousehold('')
    if (!recipient || !user || selected?.owed.length === 0) return
    let live = true
    crossOptions(user.uid, recipient.uid, myHouseholds).then((opts) => {
      if (!live) return
      setCrossOpts(opts)
      setCrossHousehold(opts[0]?.householdId ?? '')
    }).catch(() => { if (live) setCrossOpts([]) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.fe.id, selected?.month, recipient?.uid, householdsKey])
  const crossPick = crossOpts?.find((o) => o.householdId === crossHousehold) ?? null
  const checkedLines = lines.filter((l) => checked.includes(l.occMonth))
  const crossTotal = checkedLines.reduce((sum, l) => sum + l.amount, 0)
  const crossMax = crossPick ? Math.min(crossPick.owed, crossTotal) : 0
  // a new household or month selection starts from the most that can be crossed
  useEffect(() => { setCrossAmount(crossMax) }, [crossMax])
  const crossing = payHow === 'cross' && !!crossPick
  const crossRest = crossing ? Math.max(0, crossTotal - crossAmount) : crossTotal

  // someone else's fixed expense that is split with me in a household: I pay it with the same flow, from my account
  const owner = selected && user && selected.fe.userId !== user.uid ? ((entry as any)?.owner?.name as string | undefined) ?? 'su dueño' : null

  async function onPay(data: PayForm) {
    if (!user || !selected) return
    const toPay = lines.filter((l) => checked.includes(l.occMonth))
    if (toPay.length === 0) {
      setLineError('Selecciona al menos un pago')
      return
    }
    if (toPay.some((l) => !(l.amount > 0))) {
      setLineError('Escribe cuánto pagaste (mayor a 0)')
      return
    }
    setSaving(true)
    try {
      const [y, m, d] = data.paymentDate.split('-').map(Number)
      if (owner) {
        await withAttachment(user.uid, payFile, (attachmentId) => payLinkedFixed({
          fe: selected.fe, lines: toPay, paymentDate: new Date(y, m - 1, d), payer: user.uid, payerName: myName || 'Integrante',
          accountId: accountId || undefined, notes: comment, attachmentId,
        }), [selected.fe.userId, ...(selected.fe.sharedWith ?? [])])
        salary.rememberAccount(accountId)
        close()
        await onChanged()
        showToast(toPay.length > 1 ? `${toPay.length} pagos registrados` : 'Pago registrado', 'success')
        return
      }
      // crossed with what the recipient owes me in a group: no money moves for that part (one month at a time)
      if (crossing && crossPick) {
        if (toPay.length !== 1) { setLineError('Para cruzar, marca un solo mes'); return }
        if (!(crossAmount > 0) || crossAmount > crossMax) { setLineError(`Puedes cruzar hasta ${formatCOP(crossMax)}`); return }
        await withAttachment(user.uid, payFile, (attachmentId) => payFixedByCrossing({
          fe: selected.fe, month: toPay[0].occMonth, amount: toPay[0].amount, paymentDate: new Date(y, m - 1, d),
          cross: { householdId: crossPick.householdId, householdName: crossPick.householdName, amount: crossAmount },
          accountId: accountId || undefined, notes: comment, attachmentId, me: user.uid, myName: myName || 'Un familiar',
        }), [recipient!.uid, ...(selected.fe.sharedWith ?? [])])
        if (crossRest > 0) salary.rememberAccount(accountId)
        close()
        await load()
        showToast(crossRest > 0 ? `Cruzaste ${formatCOP(crossAmount)} y ${formatCOP(crossRest)} salieron de tu cuenta` : `Pago cruzado: ${recipient!.name} te debe ${formatCOP(crossAmount)} menos`, 'success')
        return
      }
      // One payment per owed month, so each month keeps its own history
      // one picture for the whole payment: every month paid in it points to the same copy
      await withAttachment(user.uid, payFile, (attachmentId) => addFixedExpensePayments(toPay.map((l) => ({
        fixedExpenseId: selected.fe.id,
        userId:         user.uid,
        concept:        selected.fe.concept,
        paidAmount:     l.amount,
        ...(accountId ? { accountId } : {}),
        month:          l.occMonth,
        paymentDate:    new Date(y, m - 1, d),
        notes:          comment.trim(),
        ...(selected.fe.sharedWith?.length ? { sharedWith: selected.fe.sharedWith } : {}),
        ...(attachmentId ? { attachmentId } : {}),
      }))), selected.fe.sharedWith ?? [])
      // they had already paid me their part: it goes in as money received (an income into the account it came to) and,
      // not tied to a debt, the group applies it to the part this payment creates for them
      const paidBack = group ? group.people.filter((pp) => prepaid.includes(pp.uid)).map((pp) => ({ pp, amount: Math.max(0, partOf(pp.uid) - pp.credit) })).filter((x) => x.amount > 0) : []
      for (const { pp, amount } of paidBack) {
        await addHouseholdDebtsBatch([{
          householdId: group!.id, concept: `Abono: ${selected.fe.concept}`, tipo: 'Abono', amount, debtor: pp.uid, creditor: user.uid,
          paymentId: crypto.randomUUID(), accountId: null, receiptStatus: null, category: 'otro', date: new Date(y, m - 1, d, 12),
          registeredBy: user.uid, estado: '', saldaId: null, notas: 'Ya había pagado su parte del gasto fijo', cruzado: false, receivedByMe: true,
        } as any], { userId: user.uid, fromName: pp.name, accountId: prepaidAccount || null })
      }
      salary.rememberAccount(accountId)
      close()
      await load()
      const sent = recipient && recipient.uid ? `: a ${recipient.name} le llegó para confirmar` : ''
      showToast(`${toPay.length > 1 ? `${toPay.length} pagos registrados` : 'Pago registrado'}${sent}`, 'success')
    } catch {
      showToast('Error al registrar pago', 'error')
    } finally {
      setSaving(false)
    }
  }

  // A scheduled payment can be removed from its own dialog. One already paid is archived (its payment keeps showing in
  // the history); one never paid has no history to lose, so it is deleted.
  async function deleteScheduled(fe: any) {
    const wasPaid = [...paymentIndex.keys()].some((k) => k.startsWith(`${fe.id}|`))
    const ok = await ask(
      wasPaid
        ? `¿Archivar el gasto programado "${fe.concept}"? El pago que ya registraste sigue en tu historial; puedes reactivarlo desde Archivados.`
        : `¿Eliminar el gasto programado "${fe.concept}"? Todavía no tiene pagos.`,
      { title: wasPaid ? 'Archivar gasto programado' : 'Eliminar gasto programado', confirmLabel: wasPaid ? 'Archivar' : 'Eliminar' },
    )
    if (!ok) return
    try {
      if (wasPaid) await archiveFixedExpense(fe.id)
      else await deleteFixedExpense(fe.id)
      close()
      await load()
      showToast(wasPaid ? 'Gasto programado archivado' : 'Gasto programado eliminado', wasPaid ? 'success' : 'delete')
    } catch {
      showToast('No se pudo quitar el gasto programado', 'error')
    }
  }

  // The payment is real (stored) unless it is an automatic debit that has not been stored yet
  const paidByOther = !!(selectedPayment as any)?.paidBy && (selectedPayment as any).paidBy !== user?.uid
  const canEditPayment = !!selectedPayment && !paidByOther && !String((selectedPayment as any).id ?? '').startsWith('auto|')

  function startEditPayment() {
    if (!selectedPayment) return
    setEditFile(null)
    setDropAttachment(false)
    const when = selectedPayment.paymentDate instanceof Date ? selectedPayment.paymentDate : new Date(selectedPayment.paymentDate)
    setEditPay({ amount: String(selectedPayment.paidAmount), date: format(when, 'yyyy-MM-dd'), accountId: ((selectedPayment as any).accountId as string | undefined) ?? '', comment: (selectedPayment as any).notes ?? '' })
  }

  async function saveEditPayment() {
    if (!selectedPayment || !editPay) return
    // a crossed payment keeps its amount and account: they are tied to the debt it crossed (to change them, delete it
    // and pay again)
    const crossedNow = !!(selectedPayment as any).crossed
    const amount = crossedNow ? selectedPayment.paidAmount : Number(editPay.amount)
    if (crossedNow) editPay.accountId = ((selectedPayment as any).accountId as string | undefined) ?? ''
    if (!(amount > 0)) { showToast('Escribe un monto mayor a 0', 'error'); return }
    if (!editPay.date) { showToast('Elige la fecha de pago', 'error'); return }
    const [y, m, d] = editPay.date.split('-').map(Number)
    setSavingPay(true)
    const oldAttachment = (selectedPayment as any).attachmentId as string | undefined
    let newAttachment: string | undefined
    try {
      if (editFile) newAttachment = await saveAttachment(user!.uid, editFile, selected?.fe.sharedWith ?? [])
      await updateFixedExpensePayment(
        (selectedPayment as any).id,
        { paidAmount: amount, paymentDate: new Date(y, m - 1, d), accountId: editPay.accountId || undefined, notes: editPay.comment.trim(), attachmentId: newAttachment ?? (dropAttachment ? null : undefined) },
        { paidAmount: selectedPayment.paidAmount, accountId: (selectedPayment as any).accountId },
      )
      if (oldAttachment && (newAttachment || dropAttachment)) await removeAttachment(oldAttachment)
      setEditPay(null)
      close()
      await load()
      showToast('Pago corregido', 'edit')
    } catch {
      await removeAttachment(newAttachment)
      showToast('No se pudo corregir el pago', 'error')
    } finally {
      setSavingPay(false)
    }
  }

  async function handleUnpay() {
    if (!selectedPayment || (selectedPayment as any).auto) return
    if (paidByOther && !(await ask(`Este pago lo hizo ${(selectedPayment as any).paidByName ?? 'otra persona del grupo'} con su dinero. Si lo eliminas, vuelve a quedar pendiente y se quita del grupo; esa persona tendrá que revisar su aporte.`, { title: 'Eliminar pago', confirmLabel: 'Eliminar' }))) return
    const sp = selectedPayment as any
    if (sp.crossed || sp.toFamily) {
      const who = sp.crossed?.withName ?? sp.toFamily?.name ?? 'tu familiar'
      const parts = [
        sp.crossed && `se deshace el cruce: en ${sp.crossed.householdName} ${who} vuelve a deberte ${formatCOP(sp.crossed.amount)}`,
        sp.toFamily && `a ${who} se le quita el ingreso de ${formatCOP(sp.toFamily.amount)} si aún no lo confirmó (si ya lo confirmó, le avisamos)`,
      ].filter(Boolean)
      if (!(await ask(`Si lo eliminas, vuelve a quedar pendiente, ${parts.join(' y ')}.`, { title: 'Eliminar pago', confirmLabel: 'Eliminar' }))) return
      try {
        const accId = sp.accountId as string | undefined
        await deleteRecipientPayment(sp, accId && accounts.some((a) => a.id === accId) ? accId : undefined, myName || 'Un familiar', selected?.fe.concept ?? sp.concept)
        close()
        await load()
        showToast('Pago eliminado', 'delete')
      } catch {
        showToast('Error al eliminar el pago', 'error')
      }
      return
    }
    try {
      const accId = (selectedPayment as any).accountId as string | undefined
      // The money goes back to the account it came out of, if that account still exists
      await deleteFixedExpensePayment(
        selectedPayment.id,
        accId && accounts.some((a) => a.id === accId) ? { accountId: accId, amount: selectedPayment.paidAmount } : undefined,
      )
      close()
      await load()
      showToast('Pago eliminado', 'delete')
    } catch {
      showToast('Error al eliminar el pago', 'error')
    }
  }

  const category = FIXED_EXPENSE_CATEGORIES.find((c) => c.id === selected?.fe.category)
  const heroIcon = category ? <AppIcon name={category.icon} size={26} /> : <ReceiptText size={26} />
  const statusKey = entry ? entryStatusKey(entry) : 'pending'
  const statusChip = (key: typeof statusKey) => <span className={clsx('inline-block rounded-md border px-2 py-1 text-[11px] font-bold', STATUS_META[key].chip)}>{STATUS_META[key].label}</span>
  const toPayTotal = lines.filter((l) => checked.includes(l.occMonth)).reduce((sum, l) => sum + l.amount, 0)

  return (
      <Modal
        open={!!selected}
        onClose={close}
        title={selected ? `${selected.fe.concept} · ${monthLabelOf(selected.month)}` : ''}
      >
        {selected && selected.owed.length === 0 && selectedPayment ? (
          <div className="space-y-4">
            {(() => {
              const auto = !!(selectedPayment as any).auto
              const crossedPay = (selectedPayment as any).crossed as { amount: number } | undefined
              const heroKey = auto ? 'auto' : crossedPay ? 'crossed' : 'paid'
              const paidOn = selectedPayment.paymentDate instanceof Date ? selectedPayment.paymentDate : new Date(selectedPayment.paymentDate)
              return (
                <PaymentHero
                  tone={STATUS_META[heroKey].dot}
                  icon={heroIcon}
                  badge={entry && heroKey === 'crossed'
                    ? <span className={clsx('inline-block rounded-md border px-2 py-1 text-[11px] font-bold', STATUS_META.crossed.chip)}>{entryStatusLabel(entry)}</span>
                    : statusChip(heroKey)}
                  aside={<>
                    {!editPay && (selectedPayment as any).attachmentId && <AttachmentButton action attachmentId={(selectedPayment as any).attachmentId} />}
                    {canEditPayment && !editPay && <IconActionButton icon={Pencil} tone="edit" label="Editar este pago: corregir monto, fecha o cuenta" onClick={startEditPayment} />}
                    {!auto && !editPay && <IconActionButton icon={Trash2} tone="danger" label="Eliminar este pago: vuelve a quedar pendiente y la cuenta recupera el dinero" onClick={handleUnpay} />}
                    {scheduledIcons}
                  </>}
                  label={paidByOther ? `Pagó ${(selectedPayment as any).paidByName ?? 'otra persona'}` : crossedPay ? (crossedPay.amount >= selectedPayment.paidAmount ? 'Pagaste cruzando con una deuda' : 'Pagaste, en parte cruzando con una deuda') : 'Pagaste'}
                  figure={formatCOP(selectedPayment.paidAmount)}
                  caption={<span className="inline-flex items-center gap-1"><Check size={13} aria-hidden="true" /> El {format(paidOn, "d 'de' MMMM yyyy", { locale: es })}</span>}
                />
              )
            })()}
            {(selectedPayment as any).auto && (
              <InfoNote icon={<Zap size={15} />} tone="#22d3ee">Este gasto se debita automáticamente de tu cuenta: se marcó como pagado el día de pago.</InfoNote>
            )}
            {editPay ? (
              <div className="space-y-3 rounded-xl border border-brand-400/30 bg-brand-500/5 p-3">
                <p className="text-xs font-semibold text-brand-200">Corregir este pago</p>
                {(selectedPayment as any).crossed ? (
                  <>
                    <Input label="Fecha de pago" type="date" value={editPay.date} onChange={(e) => setEditPay({ ...editPay, date: e.target.value })} />
                    <p className="text-[11px] leading-snug text-t2">Este pago se cruzó con una deuda del grupo: el monto y la cuenta no se pueden corregir aquí. Si están mal, elimina el pago (el cruce se deshace) y vuelve a registrarlo.</p>
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input label="Monto pagado (COP)" money value={editPay.amount} onChange={(e) => setEditPay({ ...editPay, amount: e.target.value })} />
                      <Input label="Fecha de pago" type="date" value={editPay.date} onChange={(e) => setEditPay({ ...editPay, date: e.target.value })} />
                    </div>
                    <AccountSelect label="Cuenta de la que salió" accounts={accounts} value={editPay.accountId} onChange={(id) => setEditPay({ ...editPay, accountId: id })} noneLabel="Sin cuenta" />
                  </>
                )}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-t2 block">Comentario del pago</label>
                  <textarea
                    value={editPay.comment}
                    onChange={(e) => setEditPay({ ...editPay, comment: e.target.value })}
                    rows={2}
                    maxLength={500}
                    placeholder="Opcional"
                    className="w-full bg-s2 border border-white/10 rounded-xl px-3 py-2 text-sm text-t1 placeholder-t2 outline-none focus:border-brand-400 transition resize-y"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-t2 block">Comprobante</label>
                  {(selectedPayment as any).attachmentId && !editFile && (
                    dropAttachment ? (
                      <p className="flex items-center gap-2 text-xs text-amber-300">
                        Se quitará el comprobante actual.
                        <button type="button" onClick={() => setDropAttachment(false)} className="font-semibold underline">Deshacer</button>
                      </p>
                    ) : (
                      <div className="flex items-center gap-3">
                        <AttachmentButton attachmentId={(selectedPayment as any).attachmentId} label="Ver comprobante actual" />
                        <button type="button" onClick={() => setDropAttachment(true)} className="text-xs font-semibold text-rose-300 hover:text-rose-200">Quitar</button>
                      </div>
                    )
                  )}
                  <AttachmentPicker file={editFile} onChange={setEditFile} />
                  {(selectedPayment as any).attachmentId && editFile && <p className="text-[10px] text-t2">Reemplazará al comprobante actual.</p>}
                </div>
                <p className="text-[10px] text-t2">El saldo de las cuentas se ajusta solo: si cambias el monto o la cuenta, la anterior recupera lo que corresponde y la nueva lo paga.</p>
                <div className="flex items-center justify-end gap-2">
                  <IconActionButton icon={X} tone="warning" label="Cancelar: no cambiar el pago" onClick={() => setEditPay(null)} disabled={savingPay} />
                  <IconActionButton icon={Check} tone="success" label={savingPay ? 'Guardando…' : 'Guardar la corrección del pago'} onClick={saveEditPayment} disabled={savingPay} />
                </div>
              </div>
            ) : null}
            {(() => {
              const estimate = amountFor(selected.fe, selected.month)
              const diff = selectedPayment.paidAmount - estimate
              const accId = (selectedPayment as any).accountId as string | undefined
              const acc = accounts.find((a) => a.id === accId)
              return (
                <FactGrid facts={[
                  { label: 'Estimado', value: <span className="font-mono">{formatCOP(estimate)}</span>, icon: <Calculator size={17} /> },
                  estimate > 0 && {
                    label: 'Frente al estimado',
                    value: diff === 0 ? 'Igual' : <span className="font-mono">{formatCOP(Math.abs(diff))} {diff > 0 ? 'de más' : 'de menos'}</span>,
                    icon: diff > 0 ? <TrendingUp size={17} /> : <TrendingDown size={17} />,
                    color: diff > 0 ? '#f59e0b' : '#22c55e',
                  },
                  paidByOther && { label: 'Lo pagó', value: `${(selectedPayment as any).paidByName ?? 'Otra persona del grupo'}, con su dinero`, icon: <Users size={17} />, color: '#f472b6' },
                  !!(selectedPayment as any).crossed && {
                    label: 'Cruzado',
                    value: `${formatCOP((selectedPayment as any).crossed.amount)} con la deuda de ${(selectedPayment as any).crossed.withName} en ${(selectedPayment as any).crossed.householdName}: sin mover plata`,
                    icon: <GitMerge size={17} />, color: '#ffb020',
                  },
                  !!accId && { label: (selectedPayment as any).crossed ? 'El resto salió de' : 'Pagado desde', value: acc?.name ?? 'Una cuenta que ya no existe', icon: <Landmark size={17} />, color: (acc as any)?.color },
                  !!(selectedPayment as any).toFamily && {
                    label: `Para ${(selectedPayment as any).toFamily.name}`,
                    value: `Le llegaron ${formatCOP((selectedPayment as any).toFamily.amount)} para confirmar como ingreso`,
                    icon: <Heart size={17} />, color: '#ff7ab6',
                  },
                  !!category && { label: 'Categoría', value: category.label, icon: <Tag size={17} />, color: category.color },
                ]} />
              )
            })()}
            <FixedTags fe={expenses.find((e) => e.id === selected.fe.id) ?? selected.fe} />
            <NotesCard notes={(expenses.find((e) => e.id === selected.fe.id) ?? selected.fe).notes} />
            {!editPay && <PaymentComment comment={(selectedPayment as any).notes} />}
            <div className="modal-actions flex gap-2 pt-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={close}>Cerrar</Button>
            </div>
          </div>
        ) : selected ? (
          <form onSubmit={payForm.handleSubmit(onPay)} className="space-y-4">
            <PaymentHero
              tone={STATUS_META[statusKey].dot}
              icon={heroIcon}
              badge={statusChip(statusKey)}
              aside={owner ? undefined : scheduledIcons ?? undefined}
              label="Total a pagar"
              figure={formatCOP(toPayTotal)}
              caption={[entry?.due ? `${dueText(entry.due)} · ${format(entry.due, "d 'de' MMMM", { locale: es })}` : '', category?.label ?? ''].filter(Boolean).join(' · ')}
            />
            <div className="space-y-2">
              <p className="text-xs text-t2">
                {lines.length > 1 ? 'Marca los pagos que vas a registrar como pagados:' : 'Se registrará este pago:'}
              </p>
              {lines.map((l) => {
                const isChecked = checked.includes(l.occMonth)
                return (
                  <label
                    key={l.occMonth}
                    className={clsx(
                      'flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border cursor-pointer select-none transition',
                      isChecked ? 'bg-brand-500/10 border-brand-500/40' : 'bg-s2 border-white/10',
                    )}
                  >
                    <span className="flex items-center gap-2.5 text-sm text-t1 capitalize">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setLineError(null)
                          setChecked((prev) => prev.includes(l.occMonth) ? prev.filter((m) => m !== l.occMonth) : [...prev, l.occMonth])
                        }}
                      />
                      {monthLabelOf(l.occMonth)}
                    </span>
                    {/* only an expense configured with a variable amount lets you type what was really paid */}
                    {selected.fe.isVariable ? (
                      <MoneyInput
                        aria-label={`Valor pagado de ${monthLabelOf(l.occMonth)}`}
                        placeholder="0"
                        value={l.amount || ''}
                        onChange={(e) => {
                          setLineError(null)
                          const amount = Number(e.target.value) || 0
                          setLines((prev) => prev.map((x) => (x.occMonth === l.occMonth ? { ...x, amount } : x)))
                        }}
                        className="w-32 rounded-lg border border-brand-500/30 bg-s1 px-2.5 py-1.5 text-right text-sm font-mono tabular-nums text-white outline-none focus:border-brand-500"
                      />
                    ) : (
                      <span className="font-mono text-sm tabular-nums">{formatCOP(l.amount)}</span>
                    )}
                  </label>
                )
              })}
              {lines.length > 1 && <p className="text-xs text-t3 font-mono flex justify-between border-t border-white/10 pt-2">
                <span>Total a pagar</span>
                <strong className="text-t1">
                  {formatCOP(toPayTotal)}
                </strong>
              </p>}
              {selected.fe.isVariable && (
                <p className="text-[11px] text-amber-200/90">Monto variable: escribe lo que realmente pagaste en cada mes (el estimado de este mes es {formatCOP(amountFor(selected.fe, selected.month))}).</p>
              )}
              {lineError && <p className="text-xs text-red-400">{lineError}</p>}
            </div>
            {!owner && group && group.people.length > 0 && (
              <div className="space-y-2 rounded-xl border border-line bg-s2 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-t1"><Users size={14} /> La parte de los demás · {group.name}</p>
                {group.people.map((pp) => {
                  const part = partOf(pp.uid)
                  const covered = pp.credit >= part && part > 0
                  const on = prepaid.includes(pp.uid)
                  return (
                    <div key={pp.uid} className="space-y-1.5">
                      {covered ? (
                        <p className="text-[11px] leading-snug text-pos"><Check size={12} className="mr-1 inline" />{pp.name} ya te dio {formatCOP(pp.credit)} de más: su parte de {formatCOP(part)} queda pagada sola.</p>
                      ) : (
                        <>
                          <p className="text-[11px] leading-snug text-t2">
                            Pagas todo y en el grupo {pp.name} te queda debiendo <strong className="font-mono text-t1">{formatCOP(part - pp.credit)}</strong>{pp.credit > 0 ? ` (ya tenía ${formatCOP(pp.credit)} a favor)` : ''}.
                          </p>
                          <label className="flex cursor-pointer items-center gap-2 text-xs text-t1">
                            <input type="checkbox" checked={on} onChange={() => setPrepaid((prev) => (on ? prev.filter((x) => x !== pp.uid) : [...prev, pp.uid]))} />
                            {pp.name} ya me pagó su parte
                          </label>
                        </>
                      )}
                    </div>
                  )
                })}
                {prepaid.length > 0 && (
                  <div className="space-y-1 border-t border-line pt-2">
                    <AccountSelect label="¿A qué cuenta te llegó lo que te pagaron?" accounts={salary.accounts} value={prepaidAccount} onChange={setPrepaidAccount} noneLabel="Sin sumar a una cuenta" />
                    <p className="text-[11px] leading-snug text-t2">Se suma como ingreso a esa cuenta y en el grupo su parte queda pagada.</p>
                  </div>
                )}
              </div>
            )}
            {owner && (
              <InfoNote icon={<Users size={15} />} tone="#f472b6">
                Es un gasto fijo de {owner} que dividen en el grupo. Al pagarlo sale de tu cuenta, a {owner} le queda como pagado y en el grupo te debe su parte.
              </InfoNote>
            )}
            {recipient && (
              <div className="space-y-2.5 rounded-xl border border-line bg-s2 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-t1"><Heart size={14} className="text-hot-fg" aria-hidden="true" /> Este pago es para {recipient.name}</p>
                <div role="radiogroup" aria-label="Cómo lo pagas" className="space-y-1.5">
                  <label className={clsx('flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition', payHow === 'account' ? 'border-acc bg-s3' : 'border-line bg-s1')}>
                    <input type="radio" name="payHow" className="mt-0.5" checked={payHow === 'account'} onChange={() => { setPayHow('account'); setLineError(null) }} />
                    <span>
                      <span className="block text-sm font-semibold text-t1">Transferencia desde mi cuenta</span>
                      <span className="block text-[11px] text-t2">A {recipient.name} le llega como ingreso para confirmar, con el comprobante.</span>
                    </span>
                  </label>
                  <label className={clsx('flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition', !crossOpts?.length ? 'cursor-not-allowed opacity-60' : 'cursor-pointer', payHow === 'cross' ? 'border-acc bg-s3' : 'border-line bg-s1')}>
                    <input type="radio" name="payHow" className="mt-0.5" disabled={!crossOpts?.length} checked={payHow === 'cross'} onChange={() => { setPayHow('cross'); setLineError(null) }} />
                    <span>
                      <span className="block text-sm font-semibold text-t1">Cruzar con lo que {recipient.name} me debe</span>
                      <span className="block text-[11px] text-t2">
                        {crossOpts === null ? 'Revisando tus grupos…'
                          : crossOpts.length === 0 ? `${recipient.name} no te debe nada en los grupos que comparten.`
                            : crossOpts.length === 1 ? `Te debe ${formatCOP(crossOpts[0].owed)} en ${crossOpts[0].householdName}.`
                              : `Te debe en ${crossOpts.length} grupos.`}
                      </span>
                    </span>
                  </label>
                </div>
                {crossing && crossPick && (
                  <div className="space-y-2 rounded-lg border border-line bg-s1 p-3">
                    {crossOpts!.length > 1 && (
                      <Select
                        label="¿Con la deuda de qué grupo?"
                        value={crossHousehold}
                        onChange={(e) => setCrossHousehold(e.target.value)}
                        options={crossOpts!.map((o) => ({ value: o.householdId, label: `${o.householdName} · te debe ${formatCOP(o.owed)}` }))}
                      />
                    )}
                    {checkedLines.length !== 1 ? (
                      <p className="text-[11px] text-warn">Para cruzar, marca un solo mes.</p>
                    ) : (
                      <>
                        <div className="space-y-1">
                          <label className="block text-xs font-semibold text-t2" htmlFor="cross-amount">Monto a cruzar</label>
                          <MoneyInput
                            id="cross-amount"
                            value={crossAmount || ''}
                            onChange={(e) => { setLineError(null); setCrossAmount(Math.min(crossMax, Math.max(0, Number(e.target.value) || 0))) }}
                            className="w-full rounded-lg border border-line bg-s2 px-3 py-2 text-right text-sm font-mono tabular-nums text-t1 outline-none focus:border-acc"
                          />
                          <p className="text-[11px] text-t2">Máximo {formatCOP(crossMax)}.</p>
                        </div>
                        <dl className="space-y-1 border-t border-line pt-2 text-xs">
                          <div className="flex justify-between gap-3"><dt className="text-t2">Se cruza</dt><dd className="font-mono font-bold text-t1">{formatCOP(crossAmount)}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-t2">Sale de tus cuentas</dt><dd className="font-mono font-bold text-t1">{formatCOP(crossRest)}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-t2">{recipient.name} te sigue debiendo en {crossPick.householdName}</dt><dd className="font-mono font-bold text-warn">{formatCOP(Math.max(0, crossPick.owed - crossAmount))}</dd></div>
                        </dl>
                        <p className="text-[11px] leading-snug text-t2">
                          Por lo cruzado no se mueve plata: el pago queda registrado y la deuda de {recipient.name} baja lo mismo. A {recipient.name} le llega un aviso y, si no está de acuerdo, el cruce se deshace.
                          {crossRest > 0 && ` Los ${formatCOP(crossRest)} restantes salen de la cuenta que elijas y le llegan para confirmar.`}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            {crossing && crossRest === 0 ? null : accounts.length > 0 ? (
              <div className="space-y-1">
                <Select
                  label={crossing ? `¿De qué cuenta salen los ${formatCOP(crossRest)} restantes?` : '¿De qué cuenta sale el dinero?'}
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  options={[
                    ...accounts.map((a) => ({ value: a.id as string, label: `${a.name} · ${formatCOP(a.balance as number)}` })),
                    { value: '', label: 'Sin descontar de una cuenta' },
                  ]}
                />
                {(() => {
                  const acc = accounts.find((a) => a.id === accountId)
                  const total = crossing ? crossRest : lines.filter((l) => checked.includes(l.occMonth)).reduce((sum, l) => sum + l.amount, 0)
                  if (!acc) return null
                  // a cuenta hija spends the money of its parent account
                  const parent = acc.parentId ? accounts.find((x: any) => x.id === acc.parentId) : undefined
                  if (parent) return parent.balance < total
                    ? <p className="text-[11px] text-red-300">{parent.name} tiene {formatCOP(parent.balance)} y el pago es de {formatCOP(total)}: quedaría en negativo.</p>
                    : <p className="text-[11px] text-t2">Sale del dinero de {parent.name} (le quedarán {formatCOP(parent.balance - total)}) y queda anotado aparte en {acc.name}.</p>
                  return acc.balance < total
                    ? <p className="text-[11px] text-red-300">Esta cuenta tiene {formatCOP(acc.balance)} y el pago es de {formatCOP(total)}: quedaría en negativo.</p>
                    : <p className="text-[11px] text-t2">Le quedarán {formatCOP(acc.balance - total)}.</p>
                })()}
              </div>
            ) : (
              <p className="text-[11px] text-t2">Agrega tus cuentas en Finanzas para elegir de cuál sale cada pago.</p>
            )}
            <Input
              label="Fecha de pago"
              type="date"
              {...payForm.register('paymentDate')}
              error={payForm.formState.errors.paymentDate?.message}
            />
            <FixedTags fe={expenses.find((e) => e.id === selected.fe.id) ?? selected.fe} />
            <NotesCard notes={(expenses.find((e) => e.id === selected.fe.id) ?? selected.fe).notes} />
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-t2 block">Comentario del pago <span className="font-normal text-t2">(opcional)</span></label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="ej. pagué con retraso, referencia del recibo…"
                className="w-full bg-s2 border border-white/10 rounded-xl px-3 py-2 text-sm text-t1 placeholder-t2 outline-none focus:border-brand-400 transition resize-y"
              />
            </div>
            <AttachmentPicker file={payFile} onChange={setPayFile} />
            <div className="modal-actions flex gap-2 pt-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={close}>Cancelar</Button>
              <Button type="submit" className="flex-1" disabled={saving} notched>{saving ? 'Confirmando…' : crossing ? `Cruzar ${formatCOP(crossAmount)}` : checked.length > 1 ? 'Pagar seleccionados' : 'Confirmar pago'}</Button>
            </div>
          </form>
        ) : null}
      </Modal>
  )
}
