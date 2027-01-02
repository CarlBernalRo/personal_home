import { arrayUnion, collection, deleteField, doc, getDoc, increment, query, serverTimestamp, Timestamp, where } from 'firebase/firestore'
import { db } from './firebase'
import { listenSynced } from './sync'
import { deleteDoc, setDoc, updateDoc, writeBatch } from './writes'
import { createNotification, getAllFixedExpensePayments, getFixedExpenses, getHousehold, getHouseholdDebts } from './firestore'
import { getFamily } from './family'
import { householdBalances, isNettedHousehold, type CrossFixedRef, type FixedRecipient, type PaymentCross, type PaymentToFamily } from '@/shared'

/**
 * Fixed expenses whose payment is money for a family member (`recipient`), and paying one by crossing it with what that
 * person owes in a household.
 *
 * - Every payment's cash part (what left the owner's account) reaches the recipient as a pending income with the same
 *   receipt, like a transfer to a family member. This is kept in step whatever way the payment came in (the app,
 *   Telegram, an automatic debit): `syncFixedRecipients` creates what is missing and follows a corrected amount.
 * - The crossed part moves no money: an abono in the household lowers what the recipient owes, and the payment carries
 *   `crossed`. If that abono goes away (the recipient disagreed, or someone removed it in the group), the owner's app
 *   gives the payment its crossed part back (`syncFixedCrosses`): the expense is owed again, and the debt is as before.
 */

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
/** Money in notification texts: never masked (the "hide balances" switch is only for what is on screen). */
const cop = (n: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n)
const toDate = (d: any): Date => (d instanceof Date ? d : d?.toDate ? d.toDate() : new Date(d))

/** What left the owner's account in a payment (the rest was crossed with a debt). */
export const cashPart = (p: { paidAmount: number; crossed?: { amount: number } | null }) => Math.max(0, p.paidAmount - (p.crossed?.amount ?? 0))

// ── The recipient's income ───────────────────────────────────────────────────────────────────────────────────────

const pendingIdOf = (paymentId: string, again = false) => `fxr_${paymentId}${again ? `_${Date.now().toString(36)}` : ''}`

/** The recipient's pending income for `amount` of a payment. False when it already existed (the rules refuse it again). */
async function sendToRecipient(fe: any, p: any, r: FixedRecipient, amount: number, fromName: string, pendingId: string): Promise<boolean> {
  // the receipt goes with it, so both see the same proof
  if (p.attachmentId) await updateDoc(doc(db, 'attachments', p.attachmentId), { sharedWith: arrayUnion(r.uid) }).catch(() => {})
  try {
    await setDoc(doc(db, 'pendingMovements', pendingId), {
      userId: r.uid,
      kind: 'income',
      amount,
      date: Timestamp.fromDate(toDate(p.paymentDate)),
      concept: `${fe.concept} · de ${fromName}`,
      ...(p.notes?.trim() ? { comment: p.notes.trim() } : {}),
      ...(p.attachmentId ? { attachmentId: p.attachmentId } : {}),
      source: 'family',
      fromUid: fe.userId,
      fromName,
      familyId: r.familyId,
      status: 'pending',
      createdAt: serverTimestamp(),
    })
  } catch {
    return false
  }
  await createNotification({
    userId: r.uid, zone: 'familia', severity: 'info',
    title: `${fromName} te envió ${fe.concept}`,
    body: `${cop(amount)} de ${monthLabel(p.month)}. Confirma en qué cuenta te llegó y queda registrado como ingreso.`,
    link: '/pendientes', fromUid: fe.userId,
  } as any).catch(() => {})
  return true
}

/** The recipient's income that is still waiting goes away. False when it can't (they already confirmed it, or it's gone). */
async function withdraw(pendingId: string): Promise<boolean> {
  try { await deleteDoc(doc(db, 'pendingMovements', pendingId)); return true } catch { return false }
}

let running: Promise<void> | null = null

/**
 * Brings the recipients' side of every payment in line with the payments: a payment (from the month the recipient was
 * set) whose cash part they haven't got yet is sent; a corrected amount replaces the income that was still waiting, or,
 * when they had confirmed it already, tells them what changed. Safe to run any number of times, also at once.
 */
export function syncFixedRecipients(uid: string): Promise<void> {
  if (!running) running = runRecipients(uid).finally(() => { running = null })
  return running
}

async function runRecipients(uid: string) {
  const expenses = ((await getFixedExpenses(uid)) as any[]).filter((e) => (e.recipient as FixedRecipient | undefined)?.uid)
  if (expenses.length === 0) return
  const payments = (await getAllFixedExpensePayments(uid)) as any[] // the device's copy unless payments changed (lib/sync.ts)
  const families = new Map<string, Awaited<ReturnType<typeof getFamily>>>()

  for (const fe of expenses) {
    const r = fe.recipient as FixedRecipient
    try {
      if (!families.has(r.familyId)) families.set(r.familyId, await getFamily(r.familyId))
      const fam = families.get(r.familyId)
      // both must still be in that family (the rules check it too)
      if (!fam || !fam.members.includes(uid) || !fam.members.includes(r.uid)) continue
      const fromName = fam.memberNames[uid] || 'Un familiar'

      for (const p of payments.filter((x) => x.fixedExpenseId === fe.id && x.month >= r.from)) {
        // paid by someone else of a household split: that money was never the owner's
        if (p.paidBy && p.paidBy !== uid) continue
        const cash = cashPart(p)
        const sent = p.toFamily as PaymentToFamily | undefined
        if (!sent) {
          if (cash <= 0) continue
          // registered before the recipient was set: it stays as it was
          if (r.since && p.createdAt instanceof Date && p.createdAt.getTime() < new Date(r.since).getTime()) continue
          const pendingId = pendingIdOf(p.id)
          await sendToRecipient(fe, p, r, cash, fromName, pendingId)
          await updateDoc(doc(db, 'fixedExpensePayments', p.id), { toFamily: { uid: r.uid, name: r.name, pendingId, amount: cash } })
          continue
        }
        if (sent.amount === cash) continue
        // the amount changed: replace what is still waiting, or tell them
        if (await withdraw(sent.pendingId)) {
          const pendingId = pendingIdOf(p.id, true)
          if (cash > 0) await sendToRecipient(fe, p, r, cash, fromName, pendingId)
          await updateDoc(doc(db, 'fixedExpensePayments', p.id), cash > 0 ? { toFamily: { ...sent, pendingId, amount: cash } } : { toFamily: deleteField() })
        } else {
          await createNotification({
            userId: r.uid, zone: 'familia', severity: 'warning',
            title: `${fromName} corrigió ${fe.concept}`,
            body: `El pago de ${monthLabel(p.month)} que ya confirmaste era de ${cop(sent.amount)} y ahora es de ${cop(cash)}. Ajusta tu ingreso si hace falta.`,
            link: '/dinero?tipo=income', fromUid: uid,
          } as any).catch(() => {})
          await updateDoc(doc(db, 'fixedExpensePayments', p.id), { toFamily: { ...sent, amount: cash } })
        }
      }
    } catch (e) {
      console.error(`No se pudo enviar "${fe.concept}" a ${r.name}:`, e)
    }
  }
}

// ── Crossing a payment with what the recipient owes ──────────────────────────────────────────────────────────────

/** A household where the recipient owes the owner: how much, net of what the owner owes them there. */
export interface CrossOption {
  householdId: string
  householdName: string
  owed: number
}

/**
 * Where `debtor` owes `me` right now, household by household (only those both are in, not archived, and whose balance is
 * person to person: a household settled by a plan has no debt between two people to cross).
 */
export async function crossOptions(me: string, debtor: string, households: { id: string; name: string; members: string[]; archived?: boolean }[]): Promise<CrossOption[]> {
  const both = households.filter((h) => !h.archived && h.members.includes(me) && h.members.includes(debtor))
  const out = await Promise.all(both.map(async (h): Promise<CrossOption | null> => {
    try {
      const [hh, debts] = await Promise.all([getHousehold(h.id), getHouseholdDebts(h.id)])
      if (!hh || isNettedHousehold(hh)) return null
      const members = (hh.members as string[] | undefined) ?? h.members
      const pair = householdBalances(debts as any[], members).pairs.find((x) => x.from === debtor && x.to === me)
      return pair && pair.amount > 0 ? { householdId: h.id, householdName: h.name, owed: pair.amount } : null
    } catch {
      return null
    }
  }))
  return out.filter((x): x is CrossOption => !!x).sort((a, b) => b.owed - a.owed)
}

/**
 * Pays one month of a fixed expense meant for its recipient, `cross.amount` of it by crossing it with what they owe in a
 * household and the rest (if any) from `accountId`. One write: the payment, the abono in the household and the account.
 * The rest reaches the recipient as income by `syncFixedRecipients`; the crossing, as a notice they can disagree with.
 */
export async function payFixedByCrossing(input: {
  fe: any
  month: string
  amount: number
  paymentDate: Date
  cross: { householdId: string; householdName: string; amount: number }
  accountId?: string
  notes?: string
  attachmentId?: string
  me: string
  myName: string
}) {
  const { fe, cross } = input
  const r = fe.recipient as FixedRecipient | undefined
  if (!r?.uid) throw new Error('Este gasto no va a un familiar')
  if (!(cross.amount > 0) || cross.amount > input.amount) throw new Error('El monto a cruzar no es válido')
  const rest = input.amount - cross.amount
  const payRef = doc(collection(db, 'fixedExpensePayments'))
  const abonoRef = doc(collection(db, 'householdDebts'))
  const crossed: PaymentCross = { amount: cross.amount, householdId: cross.householdId, householdName: cross.householdName, with: r.uid, withName: r.name, abonoId: abonoRef.id }
  const ref: CrossFixedRef = { paymentId: payRef.id, fixedExpenseId: fe.id, concept: fe.concept, month: input.month, ownerId: input.me, ownerName: input.myName }
  const accountId = rest > 0 ? input.accountId : undefined

  const batch = writeBatch(db)
  batch.set(payRef, {
    fixedExpenseId: fe.id, userId: input.me, concept: fe.concept, paidAmount: input.amount, month: input.month,
    paymentDate: Timestamp.fromDate(input.paymentDate), notes: input.notes?.trim() ?? '',
    ...(accountId ? { accountId } : {}),
    ...(fe.sharedWith?.length ? { sharedWith: fe.sharedWith } : {}),
    ...(input.attachmentId ? { attachmentId: input.attachmentId } : {}),
    crossed,
    createdAt: serverTimestamp(),
  })
  const noon = new Date(input.paymentDate); noon.setHours(12, 0, 0, 0)
  batch.set(abonoRef, {
    householdId: cross.householdId, concept: `Cruce: ${fe.concept} · ${monthLabel(input.month)}`, tipo: 'Abono', amount: cross.amount,
    debtor: r.uid, creditor: input.me, paymentId: payRef.id, accountId: null, receiptStatus: null, category: 'otro',
    date: Timestamp.fromDate(noon), registeredBy: input.me, estado: '', saldaId: null,
    notas: `Cruzado con ${fe.concept} de ${monthLabel(input.month)}, que ${input.myName} te debía pagar: no se movió plata.`,
    cruzado: false, crossedAmount: 0, crossFixed: ref, crossReview: 'pending',
    createdAt: serverTimestamp(),
  })
  if (accountId) batch.update(doc(db, 'accounts', accountId), { balance: increment(-rest) })
  await batch.commit()

  await createNotification({
    userId: r.uid, zone: 'hogar', severity: 'info',
    title: `${input.myName} cruzó ${fe.concept} con lo que le debes`,
    body: `${cop(cross.amount)} de tu deuda en ${cross.householdName} se pagaron con ${fe.concept} de ${monthLabel(input.month)}: no se movió plata.${rest > 0 ? ` El resto, ${cop(rest)}, te llega para confirmar.` : ''} Si no estás de acuerdo, puedes deshacerlo en Pendientes.`,
    link: '/pendientes', fromUid: input.me,
  } as any).catch(() => {})
  return payRef.id
}

/**
 * Removes a payment of a fixed expense with everything that hangs on it: the crossing's abono in the household, the money
 * back into the account it left (only the cash part), and the recipient's income (withdrawn if still waiting, else they
 * are told). `refundTo` is the account when it still exists.
 */
export async function deleteRecipientPayment(p: any, refundTo: string | undefined, fromName: string, concept: string) {
  const crossed = p.crossed as PaymentCross | undefined
  const sent = p.toFamily as PaymentToFamily | undefined
  const batch = writeBatch(db)
  batch.delete(doc(db, 'fixedExpensePayments', p.id))
  const cash = cashPart(p)
  if (refundTo && cash > 0) batch.update(doc(db, 'accounts', refundTo), { balance: increment(cash) })
  if (crossed?.abonoId) {
    const abono = await getDoc(doc(db, 'householdDebts', crossed.abonoId)).catch(() => null)
    if (abono?.exists()) batch.delete(abono.ref)
  }
  await batch.commit()
  if (crossed) {
    await createNotification({
      userId: crossed.with, zone: 'hogar', severity: 'info',
      title: `${fromName} deshizo el cruce de ${concept}`,
      body: `Se borró el pago de ${monthLabel(p.month)}: en ${crossed.householdName} vuelves a deber los ${cop(crossed.amount)} que se habían cruzado.`,
      link: '/hogar', fromUid: p.userId,
    } as any).catch(() => {})
  }
  if (sent && !(await withdraw(sent.pendingId))) {
    await createNotification({
      userId: sent.uid, zone: 'familia', severity: 'warning',
      title: `${fromName} borró el pago de ${concept}`,
      body: `Ya habías confirmado los ${cop(sent.amount)} de ${monthLabel(p.month)} como ingreso. Si no te llegaron, bórralo de tus ingresos.`,
      link: '/dinero?tipo=income', fromUid: p.userId,
    } as any).catch(() => {})
  }
}

let crossing: Promise<void> | null = null

/**
 * Keeps crossed payments in step with their abono in the household: an abono that no longer exists (the recipient
 * disagreed, or it was removed in the group) gives the payment its crossed part back — it is owed again, or only its
 * cash part stays paid — and an abono whose amount was corrected in the group resizes the crossing with it.
 */
export function syncFixedCrosses(uid: string): Promise<void> {
  if (!crossing) crossing = runCrosses(uid).finally(() => { crossing = null })
  return crossing
}

async function runCrosses(uid: string) {
  const payments = ((await getAllFixedExpensePayments(uid)) as any[]).filter((p) => p.crossed?.abonoId)
  let changed = false
  for (const p of payments) {
    const crossed = p.crossed as PaymentCross
    try {
      const abono = await getDoc(doc(db, 'householdDebts', crossed.abonoId))
      const cash = cashPart(p)
      if (abono.exists()) {
        const now = Number(abono.data().amount) || 0
        if (now === crossed.amount) continue
        await updateDoc(doc(db, 'fixedExpensePayments', p.id), { paidAmount: cash + now, crossed: { ...crossed, amount: now } })
        changed = true
        continue
      }
      // nothing of it was money: the month is owed again. Else what was paid in money stays, as a payment of that amount.
      if (cash <= 0) await deleteDoc(doc(db, 'fixedExpensePayments', p.id))
      else await updateDoc(doc(db, 'fixedExpensePayments', p.id), { paidAmount: cash, crossed: deleteField() })
      changed = true
    } catch (e) {
      // not readable (left the household): leave it as it is
      console.error(`No se pudo revisar el cruce de "${p.concept}":`, e)
    }
  }
  // the screens that show fixed payments read them again (the same event automatic debits use)
  if (changed && typeof window !== 'undefined') window.dispatchEvent(new Event('fixed-data-changed'))
}

// ── The recipient's side of a crossing ───────────────────────────────────────────────────────────────────────────

/** Crossings on my debts I haven't looked at yet, across my households, live (one query per household: the rules). */
export function subscribeCrossReviews(householdIds: string[], uid: string, onRows: (rows: any[]) => void) {
  const byHousehold = new Map<string, any[]>()
  const emit = () => onRows([...byHousehold.values()].flat())
  const stops = householdIds.map((hid) => listenSynced(
    `crosses:${hid}`, [`hh.${hid}`],
    query(collection(db, 'householdDebts'), where('householdId', '==', hid), where('debtor', '==', uid), where('crossReview', '==', 'pending')),
    (snap) => { byHousehold.set(hid, snap.docs.map((d) => ({ id: d.id, ...d.data(), date: toDate(d.data().date) }))); emit() },
    () => { byHousehold.delete(hid); emit() },
  ))
  return () => stops.forEach((stop) => stop())
}

/** I saw the crossing and it's fine. */
export async function acceptCross(abonoId: string) {
  await updateDoc(doc(db, 'householdDebts', abonoId), { crossReview: 'seen' })
}

/**
 * I don't agree with the crossing: its abono goes away, so in the household I owe what I owed before, and the owner is
 * told why. Their app gives their payment its crossed part back (see syncFixedCrosses): the expense is owed again.
 */
export async function disputeCross(abono: { id: string; amount: number; householdId: string; crossFixed: CrossFixedRef }, myUid: string, myName: string, reason: string) {
  await deleteDoc(doc(db, 'householdDebts', abono.id))
  const c = abono.crossFixed
  const why = reason.trim()
  await createNotification({
    userId: c.ownerId, zone: 'fijos', severity: 'warning',
    title: `${myName} no está de acuerdo con el cruce de ${c.concept}`,
    body: `El cruce de ${cop(abono.amount)} se deshizo: esa parte de ${c.concept} de ${monthLabel(c.month)} vuelve a quedar por pagar y en el grupo ${myName} te debe lo de antes.${why ? ` Motivo: «${why}».` : ''}`,
    link: '/dinero', fromUid: myUid,
  } as any).catch(() => {})
}
