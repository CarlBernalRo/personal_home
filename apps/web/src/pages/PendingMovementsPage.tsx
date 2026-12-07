import { useMemo, useState } from 'react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarClock, CheckCheck, CheckCircle2, Heart, Home, Inbox, Layers, Loader2, MessageSquare, Send, ShoppingBag, Trash2, Wallet } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { AccountSelect } from '@/components/ui/AccountSelect'
import { TagPicker } from '@/components/ui/TagPicker'
import { syncFixedHouseholdShares } from '@/lib/fixedHousehold'
import { CurvedScrollContainer } from '@/components/ui/CurvedScrollContainer'
import { SkeletonBlock, SkeletonList } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { dateGroup, type DateGroup } from '@/components/notifications/meta'
import { useSalary } from '@/hooks/useSalary'
import { PENDING_CHANGED, usePendingMovements } from '@/hooks/usePendingMovements'
import { confirmPaymentReceipt, confirmPendingMovement, discardPendingMovement } from '@/lib/firestore'
import { useAuth } from '@/hooks/useAuth'
import type { PendingReceipt } from '@/hooks/usePendingReceipts'
import { PendingContributionsCard } from '@/components/household/PendingContributionsCard'
import { HOUSEHOLD_DEBT_CATEGORIES, PERSONAL_CATEGORIES, formatCOP } from '@/shared'
import type { PendingMovement, PendingKind } from '@/shared'
import { useLayoutStore } from '@/store/layout'
import { useFamily } from '@/hooks/useFamily'
import { useDisplayName } from '@/hooks/useDisplayName'
import { forwardToFamily } from '@/lib/family'
import { Avatar } from '@/components/ui/Avatar'
import { KindChip, PendingShell } from '@/components/pending/PendingShell'

type Filter = 'all' | PendingKind | 'receipt' | 'contribution'
type Account = { id: string; name: string; balance: number }

const KIND = {
  income: { label: 'Ingreso', plural: 'Ingresos', icon: Wallet, border: 'border-l-emerald-400', iconBox: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', chip: 'text-emerald-300', sign: '+' },
  fixed: { label: 'Gasto fijo', plural: 'Gastos fijos', icon: CalendarClock, border: 'border-l-sky-400', iconBox: 'border-sky-400/30 bg-sky-400/10 text-sky-300', chip: 'text-sky-300', sign: '-' },
  occasional: { label: 'Gasto adicional', plural: 'Gastos adicionales', icon: ShoppingBag, border: 'border-l-amber-400', iconBox: 'border-amber-400/30 bg-amber-400/10 text-amber-300', chip: 'text-amber-300', sign: '-' },
  contribution: { label: 'Aporte a gasto compartido', plural: 'Aportes por confirmar', icon: Home, border: 'border-l-sky-400', iconBox: 'border-sky-400/30 bg-sky-400/10 text-sky-300', chip: 'text-sky-300', sign: '-' },
  receipt: { label: 'Pago recibido', plural: 'Pagos recibidos', icon: Home, border: 'border-l-emerald-400', iconBox: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', chip: 'text-emerald-300', sign: '+' },
  abono: { label: 'Abono al grupo', plural: 'Abonos al grupo', icon: Home, border: 'border-l-violet-400', iconBox: 'border-violet-400/30 bg-violet-400/10 text-violet-300', chip: 'text-violet-300', sign: '-' },
  received: { label: 'Pago en el grupo', plural: 'Pagos en el grupo', icon: Home, border: 'border-l-emerald-400', iconBox: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', chip: 'text-emerald-300', sign: '+' },
  shared: { label: 'Gasto compartido', plural: 'Gastos compartidos', icon: Home, border: 'border-l-violet-400', iconBox: 'border-violet-400/30 bg-violet-400/10 text-violet-300', chip: 'text-violet-300', sign: '-' },
} as const

const COLOR: Record<keyof typeof KIND, string> = {
  income: '#34d399', fixed: '#38bdf8', occasional: '#fbbf24', contribution: '#38bdf8', receipt: '#34d399', abono: '#a78bfa', received: '#34d399', shared: '#a78bfa',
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
      amountTone={moneyIn ? 'text-emerald-300' : myPart > 0 ? 'text-rose-300' : 'text-[#c7ccd1]'}
      meta={(
        <>
          <KindChip color={color}>{k.label}</KindChip>
          <time dateTime={when.toISOString()}>{format(when, "d 'de' MMM yyyy", { locale: es })}</time>
          {pm.kind === 'fixed' && pm.occMonth && <span>· pago de {format(new Date(`${pm.occMonth}-01T12:00:00`), 'MMMM yyyy', { locale: es })}</span>}
          {category && <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#c7ccd1]">{category}</span>}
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
        <p className="rounded-lg border border-rose-400/20 bg-rose-500/[0.06] px-3 py-2 text-xs text-[#c7ccd1]">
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
      {pm.detail && <p className="text-xs text-[#d3dde3]">{pm.detail}</p>}
      {pm.comment && (
        <p className="flex items-start gap-2 rounded-lg border border-white/10 bg-[#181c36] px-3 py-2 text-xs italic text-[#c7ccd1]">
          <MessageSquare size={12} className="mt-0.5 flex-shrink-0 text-[#cfd9e0]" aria-hidden="true" /> {pm.comment}
        </p>
      )}
      {canForward && (
        <div className="space-y-2 rounded-xl border border-white/10 bg-[#181c36] p-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#c7ccd1]">
            <input type="checkbox" checked={forwardTo !== null} onChange={(e) => setForwardTo(e.target.checked ? (relatives.length === 1 ? relatives[0] : '') : null)} />
            <Heart size={12} className="text-rose-300" aria-hidden="true" /> Es una transferencia a un familiar
          </label>
          {forwardTo !== null && (
            <div className="flex flex-wrap gap-1.5">
              {relatives.map((u) => (
                <button key={u} type="button" onClick={() => setForwardTo(u)} aria-pressed={forwardTo === u}
                  className={clsx('inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition', forwardTo === u ? 'border-brand-400 bg-brand-500/15 text-white' : 'border-white/10 text-[#d3dde3] hover:text-white')}>
                  <Avatar name={family!.memberNames[u] ?? '?'} photoURL={family!.memberPhotos[u]} size={16} /> {family!.memberNames[u] ?? 'Integrante'}
                </button>
              ))}
              <p className="basis-full text-[10px] text-[#cfd9e0]">Le llega como ingreso por confirmar, con esta misma captura.</p>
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
      {r.registeredBy && <p className="text-xs text-[#d3dde3]">Lo registró {r.registeredBy} a nombre de {r.fromName}.</p>}
      <ul className="space-y-1 rounded-lg border border-white/10 bg-[#181c36] px-3 py-2">
        {r.lines.map((l, i) => (
          <li key={i} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate text-[#c7ccd1]">{l.concept}</span>
            <span className="flex-shrink-0 font-mono text-[#f0fae8]">{formatCOP(l.amount)}</span>
          </li>
        ))}
      </ul>
    </PendingShell>
  )
}

/** The movements prepared in Telegram: each one is confirmed (it becomes a real record) or discarded here. */
export default function PendingMovementsPage() {
  const leftCollapsed = useLayoutStore((s) => s.leftCollapsed)
  const { items, receipts, contributions, counts, loading, refresh } = usePendingMovements()
  const { showToast } = useToast()
  const ask = useConfirm()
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

  return (
    <div className="flex flex-col gap-5 fade-in text-[#f3f5f6] lg:flex-row lg:h-full lg:min-h-0">
      <CurvedScrollContainer
        className={clsx('lg:w-[32%] lg:min-w-[300px] lg:max-w-[420px] lg:flex-shrink-0 lg:min-h-0 app-pane rounded-3xl border border-white/[0.14] glass-panel', leftCollapsed && 'lg:hidden')}
        contentClassName="max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6"
        corners="both"
        borderRadius={24}
        offset={7}
        variant="plain"
        themeColor="brand"
      >
        <div className="max-lg:hidden">
          <div className="mb-1 inline-flex items-center gap-1.5 border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 notch-sm">
            <Send size={11} className="text-brand-400" />
            <span className="font-pixel text-[8px] uppercase tracking-widest text-brand-400">Telegram</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Pendientes</h1>
          <p className="mt-1 text-xs text-[#cfd9e0]" aria-live="polite">
            {loading && counts.total === 0 ? 'Cargando…' : counts.total > 0 ? `${counts.total} por confirmar` : 'Estás al día'}
          </p>
        </div>

        {loading && counts.total === 0 ? <SkeletonBlock figure lines={1} /> : (
        <div className="space-y-3 lg:rounded-2xl lg:border lg:border-white/10 lg:bg-[#1f2445] lg:p-4">
          <div className="flex items-end gap-2 max-lg:hidden">
            <span className="font-mono text-4xl font-bold leading-none tabular-nums text-[#f3f5f6]"><AnimatedNumber value={counts.total} format={String} sensitive={false} fromZero duration={900} /></span>
            <span className="pb-0.5 text-sm text-[#d3dde3]">{counts.total === 1 ? 'movimiento por confirmar' : 'movimientos por confirmar'}</span>
          </div>
          <Button type="button" size="sm" notched className="w-full" disabled={visible.length === 0 || bulk} onClick={confirmAll}>
            {bulk ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />} Confirmar {filter === 'all' ? `todos (${visible.length})` : `los de este tipo (${visible.length})`}
          </Button>
          <p className="max-lg:hidden text-[11px] leading-snug text-[#cfd9e0]">Cada uno se registra con la cuenta que elegiste en Telegram.</p>
        </div>
        )}

        <nav aria-label="Filtrar por tipo" className="chip-rail flex flex-wrap gap-1.5">
          {FILTERS.filter(({ id }) => id === 'all' || countOf(id) > 0 || filter === id).map(({ id, label, icon: Icon }) => {
            const active = filter === id
            const count = countOf(id)
            const color = id === 'all' ? undefined : COLOR[id]
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                aria-pressed={active}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400',
                  active ? 'border-white/40 bg-white/10 text-white' : 'border-white/10 bg-[#1f2445] text-[#d3dde3] hover:text-white',
                )}
              >
                {color ? <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" /> : <Icon size={12} aria-hidden="true" />}
                {label}
                {count > 0 && <span className="font-mono text-[10px] opacity-70">{count > 99 ? '99+' : count}</span>}
              </button>
            )
          })}
        </nav>

        <p className="text-[11px] leading-relaxed text-[#cfd9e0]">
          Nada de esto está registrado todavía. Al confirmar se crea el ingreso o gasto y se mueve el saldo de la cuenta.
        </p>
      </CurvedScrollContainer>

      <CurvedScrollContainer
        className="lg:flex-1 lg:min-h-0"
        contentClassName="max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6"
        corners="both"
        borderRadius={24}
        offset={7}
        variant="plain"
        themeColor="brand"
      >
        {loading && items.length === 0 && receipts.length === 0 && contributions.length === 0 ? (
          <SkeletonList count={3} />
        ) : visible.length === 0 && visibleReceipts.length === 0 && visibleContributions.length === 0 ? (
          <div className="notch border border-white/10 bg-[#181c36] px-6 py-12 text-center">
            <Inbox size={34} className="mx-auto mb-3 text-[#cfd9e0]" aria-hidden="true" />
            <p className="text-sm font-bold text-[#f0fae8]">{filter === 'all' ? 'No tienes nada pendiente' : `Sin ${KIND[filter].plural.toLowerCase()} pendientes`}</p>
            <p className="mx-auto mt-1 max-w-sm text-xs text-[#cfd9e0]">{EMPTY_TEXT[filter]}</p>
          </div>
        ) : (
          <>
          {visibleContributions.length > 0 && (
            <PendingContributionsCard items={visibleContributions} accounts={accounts} onDone={refresh} />
          )}
          {visibleReceipts.length > 0 && (
            <section aria-label="Pagos recibidos del grupo" className="stagger space-y-3">
              <h2 className="flex items-center gap-2 font-pixel text-[9px] uppercase tracking-widest text-brand-400">Pagos recibidos del grupo <span className="font-mono normal-case tracking-normal text-[#cfd9e0]">{visibleReceipts.length}</span><span className="h-px flex-1 bg-white/10" /></h2>
              {visibleReceipts.map((r) => <ReceiptCard key={r.key} r={r} accounts={accounts as any} onDone={refresh} />)}
            </section>
          )}
          {GROUPS.filter((g) => grouped[g].length > 0).map((g) => (
            <section key={g} aria-label={g} className="stagger space-y-3">
              <h2 className="flex items-center gap-2 font-pixel text-[9px] uppercase tracking-widest text-brand-400">{g} <span className="font-mono normal-case tracking-normal text-[#cfd9e0]">{grouped[g].length}</span><span className="h-px flex-1 bg-white/10" /></h2>
              {grouped[g].map((pm) => <PendingCard key={pm.id} pm={pm} accounts={accounts} onDone={refresh} />)}
            </section>
          ))}
          </>
        )}
      </CurvedScrollContainer>
    </div>
  )
}
