import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarClock, CheckCheck, CheckCircle2, GitMerge, Heart, Home, Inbox, Layers, Loader2, MessageSquare, Send, ShoppingBag, Trash2, Wallet } from 'lucide-react'
import { clsx } from 'clsx'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { TagPicker } from '@/components/ui/TagPicker'
import { syncFixedHouseholdShares } from '@/lib/fixedHousehold'
import { SkeletonList } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { dateGroup, type DateGroup } from '@/components/notifications/meta'
import { useSalary } from '@/hooks/useSalary'
import { PENDING_CHANGED, usePendingMovements } from '@/hooks/usePendingMovements'
import { confirmPaymentReceipt, confirmPendingMovement, discardPendingMovement } from '@/lib/firestore'
import { useAuth } from '@/hooks/useAuth'
import type { PendingReceipt } from '@/hooks/usePendingReceipts'
import type { PendingCross } from '@/hooks/usePendingCrosses'
import { acceptCross, disputeCross } from '@/lib/fixedRecipient'
import { PendingContributionsCard } from '@/components/household/PendingContributionsCard'
import { HOUSEHOLD_DEBT_CATEGORIES, PERSONAL_CATEGORIES, formatCOP } from '@/shared'
import type { PendingMovement, PendingKind } from '@/shared'
import { useFamily } from '@/hooks/useFamily'
import { useDisplayName } from '@/hooks/useDisplayName'
import { forwardToFamily } from '@/lib/family'
import { Avatar } from '@/components/ui/Avatar'
import { KindChip, PendingShell } from '@/components/pending/PendingShell'

type Filter = 'all' | PendingKind | 'receipt' | 'contribution' | 'cross'
type Account = { id: string; name: string; balance: number }

const KIND = {
  income: { label: 'Ingreso', plural: 'Ingresos', icon: Wallet, border: 'border-l-emerald-400', iconBox: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', chip: 'text-emerald-300', sign: '+' },
  fixed: { label: 'Gasto fijo', plural: 'Gastos fijos', icon: CalendarClock, border: 'border-l-sky-400', iconBox: 'border-sky-400/30 bg-sky-400/10 text-sky-300', chip: 'text-sky-300', sign: '-' },
  occasional: { label: 'Gasto adicional', plural: 'Gastos adicionales', icon: ShoppingBag, border: 'border-l-amber-400', iconBox: 'border-amber-400/30 bg-amber-400/10 text-amber-300', chip: 'text-amber-300', sign: '-' },
  contribution: { label: 'Aporte a gasto compartido', plural: 'Aportes por confirmar', icon: Home, border: 'border-l-sky-400', iconBox: 'border-sky-400/30 bg-sky-400/10 text-sky-300', chip: 'text-sky-300', sign: '-' },
  cross: { label: 'Cruce con tu deuda', plural: 'Cruces con tus deudas', icon: GitMerge, border: 'border-l-amber-400', iconBox: 'border-amber-400/30 bg-amber-400/10 text-amber-300', chip: 'text-amber-300', sign: '-' },
  receipt: { label: 'Pago recibido', plural: 'Pagos recibidos', icon: Home, border: 'border-l-emerald-400', iconBox: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', chip: 'text-emerald-300', sign: '+' },
  abono: { label: 'Abono al grupo', plural: 'Abonos al grupo', icon: Home, border: 'border-l-violet-400', iconBox: 'border-violet-400/30 bg-violet-400/10 text-violet-300', chip: 'text-violet-300', sign: '-' },
  received: { label: 'Pago en el grupo', plural: 'Pagos en el grupo', icon: Home, border: 'border-l-emerald-400', iconBox: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', chip: 'text-emerald-300', sign: '+' },
  shared: { label: 'Gasto compartido', plural: 'Gastos compartidos', icon: Home, border: 'border-l-violet-400', iconBox: 'border-violet-400/30 bg-violet-400/10 text-violet-300', chip: 'text-violet-300', sign: '-' },
} as const

const COLOR: Record<keyof typeof KIND, string> = {
  income: '#34d399', fixed: '#38bdf8', occasional: '#fbbf24', contribution: '#38bdf8', cross: '#ffb020', receipt: '#34d399', abono: '#a78bfa', received: '#34d399', shared: '#a78bfa',
}

const FILTERS: { id: Filter; label: string; icon: typeof Layers }[] = [
  { id: 'all', label: 'Todos', icon: Layers },
  { id: 'income', label: KIND.income.plural, icon: Wallet },
  { id: 'fixed', label: KIND.fixed.plural, icon: CalendarClock },
  { id: 'occasional', label: KIND.occasional.plural, icon: ShoppingBag },
  { id: 'abono', label: KIND.abono.plural, icon: Home },
  { id: 'received', label: KIND.received.plural, icon: Home },
  { id: 'shared', label: KIND.shared.plural, icon: Home },
  { id: 'receipt', label: KIND.receipt.plural, icon: Home },
  { id: 'contribution', label: KIND.contribution.plural, icon: Home },
  { id: 'cross', label: KIND.cross.plural, icon: GitMerge },
]

const GROUPS: DateGroup[] = ['Hoy', 'Esta semana', 'Antes']
const dateOf = (d: unknown) => (d instanceof Date ? d : new Date(d as string))

const EMPTY_TEXT: Record<Filter, string> = {
  all: 'Envía una captura de un pago o ingreso al bot de Telegram y aparecerá aquí para que lo confirmes.',
  income: 'No hay ingresos por confirmar.',
  fixed: 'No hay gastos fijos por confirmar.',
  occasional: 'No hay gastos adicionales por confirmar.',
  abono: 'No hay abonos al grupo por confirmar.',
  received: 'No hay pagos en el grupo por confirmar.',
  shared: 'No hay gastos compartidos por confirmar.',
  receipt: 'Cuando alguien del grupo te pague, aparecerá aquí para que confirmes en qué cuenta lo recibiste.',
  contribution: 'Cuando alguien registre que pusiste dinero en un gasto compartido, aparecerá aquí para que lo confirmes o lo rechaces.',
  cross: 'Cuando alguien de tu familia cruce un pago para ti con lo que le debes en un grupo, aparecerá aquí para que lo revises.',
}

/** One movement prepared in Telegram: its details, the account it will move, and Confirmar / Descartar. */
function PendingCard({ pm, accounts, onDone }: { pm: PendingMovement; accounts: Account[]; onDone: () => void }) {
  const { showToast } = useToast()
  const ask = useConfirm()
  // null = not touched: the account chosen in Telegram (which may only be known once the accounts load). '' is a real choice: none.
  const [chosen, setAccountId] = useState<string | null>(null)
  const fromTelegram = !!pm.accountId && accounts.some((a) => a.id === pm.accountId)
  const accountId = chosen ?? (fromTelegram ? (pm.accountId as string) : '')
  // untouched: pass nothing, so the movement keeps the account it came with
  const confirmWith = chosen === null ? undefined : chosen
  const [busy, setBusy] = useState<'confirm' | 'discard' | null>(null)
  // a spend sent from Telegram can be a transfer to a family member: they get it as a pending income
  const { family } = useFamily()
  const { user } = useAuth()
  const myName = useDisplayName() || 'Un familiar'
  const relatives = family ? family.members.filter((u) => u !== user?.uid) : []
  const canForward = pm.kind === 'occasional' && pm.source !== 'family' && !pm.familyTransfer && relatives.length > 0
  const [forwardTo, setForwardTo] = useState<string | null>(null)
  // a spend of its own (no budget) can carry tags: the ones chosen in Telegram come preselected and can be changed here
  const canTag = pm.kind === 'occasional' && !pm.budgetId
  const [tagIds, setTagIds] = useState<string[]>(pm.tagIds ?? [])
  const k = KIND[pm.kind]
  const Icon = k.icon
  const category = pm.category ? (pm.kind === 'shared' ? HOUSEHOLD_DEBT_CATEGORIES : PERSONAL_CATEGORIES).find((c) => c.id === pm.category)?.label : null
  // a payment between two people of the household brings the user money only when it was paid to them
  const toMe = pm.kind === 'received' && (pm.creditorId ?? pm.userId) === pm.userId
  const moneyIn = pm.kind === 'income' || toMe
  // a shared expense moves the user's money only for the part they put in themselves; someone else's payment, none
  const myPart = pm.kind === 'shared' ? (pm.payers ?? []).find((p) => p.memberId === pm.userId)?.amount ?? 0 : pm.kind === 'received' && !toMe ? 0 : pm.amount
  const sign = moneyIn ? '+' : myPart > 0 ? '-' : ''

  async function confirm() {
    setBusy('confirm')
    try {
      // a movement whose family side was already sent (from Telegram) is only confirmed, never forwarded again
      if (forwardTo && family && user && !pm.familyTransfer) {
        await confirmPendingMovement({ ...pm, tagIds, category: 'transferencias', concept: pm.concept || `Transferencia a ${family.memberNames[forwardTo] ?? ''}` }, confirmWith)
        const sent = await forwardToFamily({ family, from: user.uid, fromName: myName, to: forwardTo, amount: pm.amount, date: dateOf(pm.date), notes: pm.comment, attachmentId: pm.attachmentId }, pm.id)
        showToast(sent ? `Transferencia registrada: a ${family.memberNames[forwardTo] ?? 'tu familiar'} le llegó para confirmarla` : 'Transferencia registrada (ya le había llegado a tu familiar)', 'success')
      } else {
        await confirmPendingMovement(canTag ? { ...pm, tagIds } : pm, confirmWith)
        // a fixed expense shared with a household gets its share registered there
        if (pm.kind === 'fixed') syncFixedHouseholdShares(pm.userId).catch(() => {})
        showToast(`${k.label} registrado`, 'success')
      }
      window.dispatchEvent(new Event(PENDING_CHANGED))
      onDone()
    } catch (e: any) {
      showToast(e?.message ?? 'No se pudo registrar', 'error')
    } finally { setBusy(null) }
  }

  async function discard() {
    if (!(await ask(`¿Descartar "${pm.concept || k.label}" de ${formatCOP(pm.amount)}? No se registrará.`, { title: 'Descartar movimiento', confirmLabel: 'Descartar' }))) return
    setBusy('discard')
    try {
      await discardPendingMovement(pm)
      showToast('Movimiento descartado', 'delete')
      window.dispatchEvent(new Event(PENDING_CHANGED))
      onDone()
    } catch { showToast('No se pudo descartar', 'error') } finally { setBusy(null) }
  }

  const color = COLOR[pm.kind]
  const when = dateOf(pm.date)
  return (
    <PendingShell
      ariaLabel={`${k.label}: ${pm.concept}`}
      color={color}
      Icon={Icon}
      title={pm.concept || 'Sin concepto'}
      amount={<>{sign}{formatCOP(pm.amount)}</>}
      amountTone={moneyIn ? 'text-emerald-300' : myPart > 0 ? 'text-rose-300' : 'text-t3'}
      meta={(
        <>
          <KindChip color={color}>{k.label}</KindChip>
          <time dateTime={when.toISOString()}>{format(when, "d 'de' MMM yyyy", { locale: es })}</time>
          {pm.kind === 'fixed' && pm.occMonth && <span>· pago de {format(new Date(`${pm.occMonth}-01T12:00:00`), 'MMMM yyyy', { locale: es })}</span>}
          {category && <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-t3">{category}</span>}
          {(pm.kind === 'received' || pm.kind === 'abono') && <span>· {pm.targetDebtId ? 'a una deuda elegida' : 'se reparte entre sus deudas, la más antigua primero'}</span>}
          {pm.source === 'family' && <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200"><Heart size={10} aria-hidden="true" /> De {pm.fromName ?? 'tu familia'} · familia</span>}
          {pm.attachmentId && <AttachmentButton compact attachmentId={pm.attachmentId} />}
        </>
      )}
      controls={myPart > 0 ? (
        <div className="space-y-1">
          <AccountSelect
            label={moneyIn ? 'Entra en la cuenta' : pm.kind === 'shared' ? `Sale tu parte (${formatCOP(myPart)}) de la cuenta` : 'Sale de la cuenta'}
            accounts={accounts}
            value={accountId}
            onChange={setAccountId}
            noneLabel="Sin cuenta (no mueve saldos)"
            outflow={moneyIn ? 0 : myPart}
          />
          {chosen === null && fromTelegram && <p className="flex items-center gap-1 text-[10px] text-sky-300/90"><Send size={10} aria-hidden="true" /> La elegiste en Telegram; cámbiala si quieres.</p>}
        </div>
      ) : undefined}
      actions={(
        <>
          <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={discard}>
            {busy === 'discard' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Descartar
          </Button>
          <Button type="button" size="sm" notched disabled={!!busy || forwardTo === ''} onClick={confirm}>
            {busy === 'confirm' ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Confirmar
          </Button>
        </>
      )}
    >
      {pm.source === 'family' && (
        <p className="rounded-lg border border-rose-400/20 bg-rose-500/[0.06] px-3 py-2 text-xs text-t3">
          {pm.kind === 'income'
            ? `${pm.fromName ?? 'Un familiar'} registró que te transfirió este dinero. Elige en qué cuenta te llegó y confírmalo: no tienes que registrarlo tú.`
            : `${pm.fromName ?? 'Un familiar'} registró que le transferiste este dinero. Elige de qué cuenta salió y confírmalo: no tienes que registrarlo tú.`}
        </p>
      )}
      {pm.familyTransfer && (
        <p className="inline-flex items-center gap-1.5 text-xs text-rose-200">
          <Heart size={12} aria-hidden="true" /> A {pm.familyTransfer.name} ya le llegó su parte para confirmarla{pm.familyTransfer.direction === 'out' ? ' como ingreso' : ' como gasto'}.
        </p>
      )}
      {pm.detail && <p className="text-xs text-t2">{pm.detail}</p>}
      {pm.comment && (
        <p className="flex items-start gap-2 rounded-lg border border-white/10 bg-s1 px-3 py-2 text-xs italic text-t3">
          <MessageSquare size={12} className="mt-0.5 flex-shrink-0 text-t2" aria-hidden="true" /> {pm.comment}
        </p>
      )}
      {canForward && (
        <div className="space-y-2 rounded-xl border border-white/10 bg-s1 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-t3">
            <input type="checkbox" checked={forwardTo !== null} onChange={(e) => setForwardTo(e.target.checked ? (relatives.length === 1 ? relatives[0] : '') : null)} />
            <Heart size={12} className="text-rose-300" aria-hidden="true" /> Es una transferencia a un familiar
          </label>
          {forwardTo !== null && (
            <div className="flex flex-wrap gap-1.5">
              {relatives.map((u) => (
                <button key={u} type="button" onClick={() => setForwardTo(u)} aria-pressed={forwardTo === u}
                  className={clsx('inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition', forwardTo === u ? 'border-brand-400 bg-brand-500/15 text-white' : 'border-white/10 text-t2 hover:text-white')}>
                  <Avatar name={family!.memberNames[u] ?? '?'} photoURL={family!.memberPhotos[u]} size={16} /> {family!.memberNames[u] ?? 'Integrante'}
                </button>
              ))}
              <p className="basis-full text-[10px] text-t2">Le llega como ingreso por confirmar, con esta misma captura.</p>
            </div>
          )}
        </div>
      )}
      {canTag && <TagPicker value={tagIds} onChange={setTagIds} />}
    </PendingShell>
  )
}

/** Someone in the household paid you: confirming records it as your income in the account you pick, and that account's balance goes up. */
function ReceiptCard({ r, accounts, onDone }: { r: PendingReceipt; accounts: (Account & { isDefault?: boolean })[]; onDone: () => void }) {
  const { user } = useAuth()
  const { showToast } = useToast()
  // null = not touched yet: the default account (which may load after the card appears). '' is a real choice: no account.
  const [accountId, setAccountId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const effectiveAccount = accountId ?? ((accounts.find((a) => a.isDefault) ?? accounts[0])?.id ?? '')

  async function confirm() {
    if (!user) return
    setBusy(true)
    try {
      await confirmPaymentReceipt({ householdId: r.householdId, paymentId: r.paymentId, userId: user.uid, accountId: effectiveAccount || undefined, fromName: r.fromName })
      showToast(`Recibiste ${formatCOP(r.amount)}: quedó como ingreso${effectiveAccount ? ' en tu cuenta' : ''}`, 'success')
      window.dispatchEvent(new Event(PENDING_CHANGED))
      onDone()
    } catch (e: any) {
      showToast(e?.message ?? 'No se pudo confirmar el pago', 'error')
    } finally { setBusy(false) }
  }

  const k = KIND.receipt
  return (
    <PendingShell
      ariaLabel={`Pago recibido de ${r.fromName}`}
      color={COLOR.receipt}
      Icon={k.icon}
      title={`${r.fromName} te pagó`}
      amount={<>+{formatCOP(r.amount)}</>}
      amountTone="text-emerald-300"
      meta={(
        <>
          <KindChip color={COLOR.receipt}>{k.label}</KindChip>
          <span>{r.householdName}</span>
          <time dateTime={r.date.toISOString()}>· {format(r.date, "d 'de' MMM yyyy", { locale: es })}</time>
          {r.attachmentId && <AttachmentButton compact attachmentId={r.attachmentId} />}
        </>
      )}
      controls={<AccountSelect label="Entra en la cuenta" accounts={accounts} value={effectiveAccount} onChange={setAccountId} noneLabel="No sumarlo a una cuenta" outflow={-r.amount} />}
      actions={(
        <Button type="button" size="sm" notched disabled={busy} onClick={confirm}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Confirmar recibido
        </Button>
      )}
    >
      {r.registeredBy && <p className="text-xs text-t2">Lo registró {r.registeredBy} a nombre de {r.fromName}.</p>}
      <ul className="space-y-1 rounded-lg border border-white/10 bg-s1 px-3 py-2">
        {r.lines.map((l, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate text-t3">{l.concept}</span>
            <span className="flex-shrink-0 font-mono text-t1">{formatCOP(l.amount)}</span>
          </li>
        ))}
      </ul>
    </PendingShell>
  )
}

/**
 * Someone paid a fixed expense meant for me by crossing it with what I owe them in a group: no money moved and my debt
 * went down. I only look at it; disagreeing undoes it (I owe what I owed before, and their expense is owed again).
 */
function CrossCard({ x }: { x: PendingCross }) {
  const { user } = useAuth()
  const myName = useDisplayName() || 'Tu familiar'
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const [disputing, setDisputing] = useState(false)
  const [reason, setReason] = useState('')
  const c = x.crossFixed
  const k = KIND.cross
  const month = format(new Date(Number(c.month.slice(0, 4)), Number(c.month.slice(5, 7)) - 1, 1), 'MMMM yyyy', { locale: es })

  async function ok() {
    setBusy(true)
    try {
      await acceptCross(x.id)
      window.dispatchEvent(new Event(PENDING_CHANGED))
    } catch {
      showToast('No se pudo guardar', 'error')
    } finally { setBusy(false) }
  }
  async function undo() {
    if (!user) return
    setBusy(true)
    try {
      await disputeCross({ id: x.id, amount: x.amount, householdId: x.householdId, crossFixed: c }, user.uid, myName, reason)
      showToast(`Cruce deshecho: le avisamos a ${c.ownerName}`, 'success')
      window.dispatchEvent(new Event(PENDING_CHANGED))
    } catch {
      showToast('No se pudo deshacer el cruce', 'error')
      setBusy(false)
    }
  }

  return (
    <PendingShell
      ariaLabel={`Cruce de ${c.concept} con tu deuda`}
      color={COLOR.cross}
      Icon={k.icon}
      title={`${c.ownerName} cruzó ${c.concept} con lo que le debes`}
      amount={<>{formatCOP(x.amount)}</>}
      amountTone="text-amber-300"
      meta={(
        <>
          <KindChip color={COLOR.cross}>{k.label}</KindChip>
          <span>{x.householdName}</span>
          <time dateTime={x.date.toISOString()}>· {format(x.date, "d 'de' MMM yyyy", { locale: es })}</time>
        </>
      )}
      actions={disputing ? (
        <>
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setDisputing(false)}>Volver</Button>
          <Button type="button" size="sm" disabled={busy} onClick={undo}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <GitMerge size={14} />} Deshacer el cruce
          </Button>
        </>
      ) : (
        <>
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setDisputing(true)}>No estoy de acuerdo</Button>
          <Button type="button" size="sm" notched disabled={busy} onClick={ok}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Entendido
          </Button>
        </>
      )}
    >
      <p className="text-xs text-t2">
        {c.concept} de {month} era un pago de {c.ownerName} para ti. En vez de transferirte, lo cruzó con tu deuda en {x.householdName}: no se movió plata y ninguna de tus cuentas cambia.
      </p>
      <p className="text-xs text-t2">En el grupo le debes <strong className="font-mono text-t1">{formatCOP(x.amount)}</strong> menos.</p>
      {disputing && (
        <div className="space-y-1.5 rounded-lg border border-line bg-s1 p-3">
          <p className="text-xs text-t1">Si lo deshaces, en {x.householdName} vuelves a deberle a {c.ownerName} los {formatCOP(x.amount)}, y a {c.ownerName} esa parte de {c.concept} le vuelve a quedar por pagar. Le avisamos.</p>
          <label className="block text-xs font-semibold text-t2" htmlFor={`why-${x.id}`}>Motivo (opcional)</label>
          <textarea
            id={`why-${x.id}`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="ej. el monto no es ese, prefiero que me transfieras…"
            className="w-full rounded-xl border border-line bg-s2 px-3 py-2 text-sm text-t1 placeholder-t2 outline-none focus:border-acc resize-y"
          />
        </div>
      )}
    </PendingShell>
  )
}

/** The movements prepared in Telegram: each one is confirmed (it becomes a real record) or discarded here. */
export default function PendingMovementsPage() {
  const { items, receipts, contributions, crosses, counts, loading, refresh } = usePendingMovements()
  const { showToast } = useToast()
  const ask = useConfirm()
  const { profile } = useAuth()
  const tgLinked = !!(profile as any)?.telegramChatId
  const salary = useSalary()
  const accounts = salary.accounts as Account[]
  const [filter, setFilter] = useState<Filter>('all')
  const [bulk, setBulk] = useState(false)

  const visible = useMemo(
    () => items.filter((p) => filter === 'all' || p.kind === filter).sort((a, b) => dateOf(b.createdAt).getTime() - dateOf(a.createdAt).getTime()),
    [items, filter],
  )
  const grouped = useMemo(() => {
    const out: Record<DateGroup, PendingMovement[]> = { Hoy: [], 'Esta semana': [], Antes: [] }
    for (const p of visible) out[dateGroup(dateOf(p.createdAt))].push(p)
    return out
  }, [visible])

  const countOf = (f: Filter) => (f === 'all' ? counts.total : counts[f])
  const visibleReceipts = filter === 'all' || filter === 'receipt' ? receipts : []
  const visibleContributions = filter === 'all' || filter === 'contribution' ? contributions : []
  const visibleCrosses = filter === 'all' || filter === 'cross' ? crosses : []

  // every visible one, with the account chosen in Telegram; the ones that fail stay in the list
  async function confirmAll() {
    const ok = await ask(`Se registrarán ${visible.length} movimiento${visible.length === 1 ? '' : 's'} con la cuenta que elegiste en Telegram. ¿Continuar?`, { title: 'Confirmar todos', confirmLabel: 'Registrar todos' })
    if (!ok) return
    setBulk(true)
    let done = 0
    const failed: string[] = []
    for (const pm of visible) {
      try { await confirmPendingMovement(pm); done++ } catch (e: any) { failed.push(`${pm.concept}: ${e?.message ?? 'error'}`) }
    }
    setBulk(false)
    window.dispatchEvent(new Event(PENDING_CHANGED))
    refresh()
    if (failed.length === 0) showToast(`${done} movimiento${done === 1 ? '' : 's'} registrado${done === 1 ? '' : 's'}`, 'success')
    else showToast(`${done} registrados; ${failed.length} no se pudieron registrar (${failed[0]})`, 'error')
  }

  const nothing = !loading && counts.total === 0 && receipts.length === 0 && contributions.length === 0 && crosses.length === 0
  const chips = FILTERS.filter(({ id }) => id === 'all' || countOf(id) > 0 || filter === id)

  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-4 fade-in text-t1">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-t1">Pendientes por confirmar</h1>
          <p className="mt-1 text-sm text-t2" aria-live="polite">
            {loading && counts.total === 0 ? 'Cargando…' : counts.total > 0 ? `${counts.total} ${counts.total === 1 ? 'movimiento espera' : 'movimientos esperan'} tu confirmación. Nada de esto está registrado todavía.` : 'Estás al día: no hay nada por confirmar.'}
          </p>
        </div>
        {!nothing && (
          <Button type="button" size="sm" disabled={visible.length === 0 || bulk} onClick={confirmAll}>
            {bulk ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />} Confirmar {filter === 'all' ? `todos (${visible.length})` : `los de este tipo (${visible.length})`}
          </Button>
        )}
      </header>

      {!nothing && chips.length > 1 && (
        <nav aria-label="Filtrar por tipo" className="chip-rail flex flex-wrap gap-1.5">
          {chips.map(({ id, label, icon: Icon }) => {
            const active = filter === id
            const count = countOf(id)
            const color = id === 'all' ? undefined : COLOR[id]
            return (
              <button key={id} type="button" onClick={() => setFilter(id)} aria-pressed={active}
                className={clsx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-acc',
                  active ? 'border-transparent bg-acc text-on' : 'border-line bg-s1 text-t2 hover:bg-s2 hover:text-t1')}>
                {color ? <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" /> : <Icon size={12} aria-hidden="true" />}
                {label}
                {count > 0 && <span className="font-mono text-[10px] opacity-70">{count > 99 ? '99+' : count}</span>}
              </button>
            )
          })}
        </nav>
      )}

      {loading && items.length === 0 && receipts.length === 0 && contributions.length === 0 ? (
        <SkeletonList count={3} />
      ) : nothing ? (
        // nothing waiting: say how things get here, so the page teaches instead of sitting empty
        <div className="overflow-hidden rounded-3xl border border-line bg-s1 shadow-card">
          <div className="flex items-center gap-4 px-6 py-6 text-on" style={{ background: 'var(--grad-hero)' }}>
            <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-on/20"><CheckCircle2 size={24} aria-hidden="true" /></span>
            <div>
              <p className="font-display text-base font-bold">Todo confirmado</p>
              <p className="text-sm text-on/85">Cuando registres algo desde Telegram o te llegue un pago del grupo, aparecerá aquí para que lo revises.</p>
            </div>
          </div>
          <ol className="grid gap-px bg-line sm:grid-cols-3">
            {[
              { icon: Send, t: 'Lo envías', d: 'Una captura del comprobante, una nota de voz o una frase al bot de Telegram.' },
              { icon: Inbox, t: 'Llega aquí', d: 'Con el monto, la fecha y la cuenta que el bot entendió, listo para revisar.' },
              { icon: CheckCheck, t: 'Lo confirmas', d: 'Solo al confirmar se registra el gasto o ingreso y se mueve el saldo.' },
            ].map(({ icon: Icon, t, d }) => (
              <li key={t} className="flex gap-3 bg-s1 px-5 py-4">
                <Icon size={18} className="mt-0.5 flex-shrink-0 text-acc-fg" aria-hidden="true" />
                <span><span className="block text-sm font-bold text-t1">{t}</span><span className="block text-xs text-t2">{d}</span></span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3">
            <p className="text-xs text-t2">{tgLinked ? 'Tu bot de Telegram está vinculado.' : '¿Aún no tienes el bot vinculado?'}</p>
            <Link to="/perfil?tab=avisos" className="inline-flex items-center gap-1 text-xs font-bold text-acc-fg hover:underline"><MessageSquare size={13} aria-hidden="true" /> {tgLinked ? 'Ajustes de Telegram' : 'Vincular Telegram'}</Link>
          </div>
        </div>
      ) : visible.length === 0 && visibleReceipts.length === 0 && visibleContributions.length === 0 && visibleCrosses.length === 0 ? (
        <div className="rounded-3xl border border-line bg-s1 px-6 py-12 text-center">
          <Inbox size={30} className="mx-auto mb-3 text-t2" aria-hidden="true" />
          <p className="text-sm font-bold text-t1">{filter === 'all' ? 'No tienes nada pendiente' : `Sin ${KIND[filter].plural.toLowerCase()} pendientes`}</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-t2">{EMPTY_TEXT[filter]}</p>
        </div>
      ) : (
        <>
          {visibleContributions.length > 0 && (
            <PendingContributionsCard items={visibleContributions} accounts={accounts} onDone={refresh} />
          )}
          {visibleCrosses.length > 0 && (
            <section aria-label="Cruces con tus deudas" className="stagger space-y-3">
              <h2 className="flex items-center gap-2 font-display text-sm text-t1">Cruces con tus deudas <span className="rounded-full bg-s2 px-2 py-0.5 font-mono text-[11px] text-t2">{visibleCrosses.length}</span><span className="h-px flex-1 bg-line" /></h2>
              {visibleCrosses.map((x) => <CrossCard key={x.id} x={x} />)}
            </section>
          )}
          {visibleReceipts.length > 0 && (
            <section aria-label="Pagos recibidos del grupo" className="stagger space-y-3">
              <h2 className="flex items-center gap-2 font-display text-sm text-t1">Pagos recibidos del grupo <span className="rounded-full bg-s2 px-2 py-0.5 font-mono text-[11px] text-t2">{visibleReceipts.length}</span><span className="h-px flex-1 bg-line" /></h2>
              {visibleReceipts.map((r) => <ReceiptCard key={r.key} r={r} accounts={accounts as any} onDone={refresh} />)}
            </section>
          )}
          {GROUPS.filter((g) => grouped[g].length > 0).map((g) => (
            <section key={g} aria-label={g} className="stagger space-y-3">
              <h2 className="flex items-center gap-2 font-display text-sm text-t1">{g} <span className="rounded-full bg-s2 px-2 py-0.5 font-mono text-[11px] text-t2">{grouped[g].length}</span><span className="h-px flex-1 bg-line" /></h2>
              {grouped[g].map((pm) => <PendingCard key={pm.id} pm={pm} accounts={accounts} onDone={refresh} />)}
            </section>
          ))}
        </>
      )}
    </div>
  )
}
