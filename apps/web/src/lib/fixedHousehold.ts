import { collection, query, where } from 'firebase/firestore'
import { db } from './firebase'
import { readSynced } from './sync'
import { addFixedExpensePayments, createHouseholdExpense, deleteHouseholdExpense, getAllFixedExpensePayments, getFixedExpenses, getHousehold } from './firestore'
import { HOUSEHOLD_DEBT_CATEGORIES, type FixedHouseholdLink } from '@/shared'
import { syncFixedCrosses, syncFixedRecipients } from './fixedRecipient'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const toDate = (d: any): Date => (d instanceof Date ? d : d?.toDate ? d.toDate() : new Date(d))
/** A fixed expense's category, as a household category when there is one of the same kind. */
const householdCategory = (cat: string | undefined) => (HOUSEHOLD_DEBT_CATEGORIES.some((c) => c.id === cat) ? (cat as string) : 'otro')

let running: Promise<void> | null = null

/** The household expense one month's payment becomes: paid by whoever paid it, split as the link says. */
function shareOf(fe: any, link: FixedHouseholdLink, members: string[], p: { month: string; paidAmount: number; paymentDate: any; payer: string; registeredBy: string; accountId?: string; attachmentId?: string }) {
  const shares = link.shares.filter((s) => members.includes(s.memberId))
  return {
    householdId: link.householdId,
    description: `${fe.concept} · ${monthLabel(p.month)}`,
    amount: p.paidAmount,
    category: householdCategory(fe.category),
    date: toDate(p.paymentDate),
    splitMode: link.splitMode,
    dueDate: null,
    notes: 'Gasto fijo compartido: se registra solo con cada pago.',
    registeredBy: p.registeredBy,
    ...(p.accountId ? { registeredByAccountId: p.accountId } : {}),
    ...(p.attachmentId ? { attachmentId: p.attachmentId } : {}),
    shareInputs: shares.map((s) => (link.splitMode === 'percentage' ? { memberId: s.memberId, percentage: s.percentage ?? 0 } : { memberId: s.memberId })),
    payers: [{ memberId: p.payer, amount: p.paidAmount }],
  }
}
/** Who put the money into a household expense made from a fixed payment. */
const payerOf = (x: any): string | undefined => x?.contributions?.[0]?.memberId

/**
 * Someone of the household split other than the owner pays months of the owner's fixed expense, with the same flow as
 * any payment: the money leaves the account they pick (as their "Aporte a …" in their own history), the owner's fixed
 * expense shows it paid without touching the owner's money, and in the household the owner owes them their part.
 */
export async function payLinkedFixed(input: {
  fe: any
  lines: { occMonth: string; amount: number }[]
  paymentDate: Date
  payer: string
  payerName: string
  accountId?: string
  notes?: string
  attachmentId?: string
}) {
  const { fe, payer } = input
  const link = fe.household as FixedHouseholdLink | undefined
  if (!link?.householdId || !(fe.payableBy ?? []).includes(payer)) throw new Error('Este gasto no lo puedes pagar tú')
  const hh = await getHousehold(link.householdId)
  const members = ((hh?.members as string[] | undefined) ?? [])
  if (!hh || !members.includes(payer)) throw new Error('Ya no perteneces al grupo de este gasto')
  const guestIds = (hh.guestIds as string[] | undefined) ?? []
  // the owner's record first: if the household part failed, the owner's app would still bring it in step
  await addFixedExpensePayments(input.lines.map((l) => ({
    fixedExpenseId: fe.id, userId: fe.userId, concept: fe.concept, paidAmount: l.amount, month: l.occMonth,
    paymentDate: input.paymentDate, notes: input.notes?.trim() ?? '', paidBy: payer, paidByName: input.payerName,
    ...(fe.sharedWith?.length ? { sharedWith: fe.sharedWith } : {}),
    ...(input.attachmentId ? { attachmentId: input.attachmentId } : {}),
  })))
  for (const l of input.lines) {
    if (l.occMonth < link.from) continue
    await createHouseholdExpense(
      shareOf(fe, link, members, { month: l.occMonth, paidAmount: l.amount, paymentDate: input.paymentDate, payer, registeredBy: payer, accountId: input.accountId, attachmentId: input.attachmentId }),
      guestIds,
      { id: `fx_${fe.id}_${l.occMonth}`, fixedLink: { fixedExpenseId: fe.id, month: l.occMonth, userId: fe.userId } },
    )
  }
}

/**
 * Fixed expenses shared with a household: every payment of theirs (from the month the link starts) is a shared expense in
 * that household, paid by the expense's owner, split as the link says — so the others owe their part, exactly as if it
 * had been registered by hand. Kept in step whatever way the payment came in (the app, Telegram, an automatic debit made
 * by the server): missing ones are created, a corrected amount is redone, and a deleted payment takes its share away
 * (the abonos already made on it stay, as money that really moved). Safe to run any number of times, also at once.
 */
export function syncFixedHouseholdShares(uid: string): Promise<void> {
  // crossed payments first (a crossing undone changes the amount the household shares), then what reaches a recipient
  if (!running) running = syncFixedCrosses(uid).catch(() => {}).then(() => run(uid)).catch((e) => console.error(e)).then(() => syncFixedRecipients(uid)).finally(() => { running = null })
  return running
}

async function run(uid: string) {
  const expenses = (await getFixedExpenses(uid)) as any[]
  const linked = expenses.filter((e) => (e.household as FixedHouseholdLink | undefined)?.householdId)
  if (linked.length === 0) return
  const payments = (await getAllFixedExpensePayments(uid)) as any[]

  for (const fe of linked) {
    const link = fe.household as FixedHouseholdLink
    try {
      const hh = await getHousehold(link.householdId)
      const members = ((hh?.members as string[] | undefined) ?? [])
      if (!hh || !members.includes(uid)) continue
      const guestIds = (hh.guestIds as string[] | undefined) ?? []
      // only people still in the household take part
      if (!link.shares.some((s) => members.includes(s.memberId))) continue

      // from the device unless the household changed (creating a share is idempotent: fixed ids)
      const existing = (await readSynced(`fxshares:${link.householdId}:${fe.id}`, [`hh.${link.householdId}`], query(
        collection(db, 'householdExpenses'),
        where('householdId', '==', link.householdId),
        where('fixedLink.fixedExpenseId', '==', fe.id),
      ))).docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
      const byMonth = new Map<string, any>(existing.map((x) => [x.fixedLink?.month as string, x]))

      for (const p of payments.filter((x) => x.fixedExpenseId === fe.id && x.month >= link.from)) {
        const current = byMonth.get(p.month)
        byMonth.delete(p.month)
        // paid by someone else of the split: that person's app made the share (and took the money from their account)
        const payer = (p.paidBy as string | undefined) ?? uid
        if (!members.includes(payer)) continue
        if (current && current.amount === p.paidAmount && payerOf(current) === payer) continue
        // a corrected amount: the share is redone (under a new id, so the cleanup of the old one can't touch it)
        if (current) await deleteHouseholdExpense(current.id, link.householdId, { keepPayments: true })
        await createHouseholdExpense(
          shareOf(fe, link, members, { month: p.month, paidAmount: p.paidAmount, paymentDate: p.paymentDate, payer, registeredBy: uid }),
          guestIds, {
            id: current ? `fx_${fe.id}_${p.month}_${Date.now().toString(36)}` : `fx_${fe.id}_${p.month}`,
            fixedLink: { fixedExpenseId: fe.id, month: p.month, userId: uid },
          })
      }

      // shares whose payment no longer exists
      for (const stale of byMonth.values()) await deleteHouseholdExpense(stale.id, link.householdId, { keepPayments: true })
    } catch (e) {
      console.error(`No se pudo compartir "${fe.concept}" con su grupo:`, e)
    }
  }
}
