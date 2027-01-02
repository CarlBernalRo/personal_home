import {
  collection, doc, getDocs, getDoc, query, where, orderBy, Timestamp, serverTimestamp, arrayUnion, arrayRemove, increment, deleteField,
} from 'firebase/firestore'
import { addDoc, updateDoc, deleteDoc, setDoc, writeBatch, runTransaction } from './writes'
import { db, auth } from './firebase'
import { listenSynced, listenSyncedDoc, readSynced, readSyncedDoc } from './sync'
import type {
  NewExpense, NewAccount, NewAccountTransfer, NewAccountAdjustment, NewSavingsGoal,
  NewFixedExpense, NewFixedExpensePayment,
  NewIncome, NewHouseholdDebt, NewHouseholdExpense, ExpenseShareRecord, ExpenseContribution, ExpenseContributionEdge,
  CrossingAllocation, NewStoredNotification, NewHouseholdInvite, PendingMovement,
} from '@/shared'
import { householdDebtsWithCredit, isNettedHousehold, withPockets } from '@/shared'
import { resolveExpenseShares, planAbono, isPendingDebt, settleExpenseContributions, materializeReadyEdges } from '@/shared'

// ── Helpers ──────────────────────────────────────────────────────────────────

function toDate(ts: unknown): Date {
  if (ts instanceof Timestamp) return ts.toDate()
  if (ts instanceof Date)      return ts
  return new Date()
}

export function mapDoc<T>(snap: { id: string; data(): Record<string, unknown> }): T {
  const data = snap.data()
  const out: Record<string, unknown> = { id: snap.id }
  for (const key of Object.keys(data)) {
    out[key] = data[key] instanceof Timestamp ? toDate(data[key]) : data[key]
  }
  return out as T
}

// ── User profile ─────────────────────────────────────────────────────────────

export async function getUserProfile(uid: string) {
  const snap = await getDoc(doc(db, 'users', uid))
  if (!snap.exists()) return null
  return mapDoc<Record<string, unknown>>(snap)
}

export async function updateUserProfile(
  uid: string,
  data: { apodo?: string; [key: string]: unknown },
  householdId?: string,
) {
  await updateDoc(doc(db, 'users', uid), data)
  // Keep household memberNames in sync when apodo changes
  if (data.apodo !== undefined && householdId) {
    const hSnap = await getDoc(doc(db, 'households', householdId))
    if (hSnap.exists()) {
      const names = (hSnap.data().memberNames ?? {}) as Record<string, string>
      await updateDoc(hSnap.ref, { memberNames: { ...names, [uid]: data.apodo } })
    }
  }
}

// ── Variable Expenses ─────────────────────────────────────────────────────────

/** Registers a spend and, in the same write, lowers the balance of the account it came out of. */
export async function addExpense(expense: NewExpense) {
  const { accountId, ...rest } = expense
  const batch = writeBatch(db)
  batch.set(doc(collection(db, 'expenses')), {
    ...rest,
    ...(accountId ? { accountId } : {}),
    date:      Timestamp.fromDate(expense.date),
    createdAt: serverTimestamp(),
  })
  if (accountId) batch.update(doc(db, 'accounts', accountId), { balance: increment(-expense.amount) })
  await batch.commit()
}

export async function getExpenses(userId: string, fresh = false) {
  const q = query(
    collection(db, 'expenses'),
    where('userId', '==', userId),
    orderBy('date', 'desc'),
  )
  const snap = await (fresh ? getDocs(q) : readSynced('expenses', ['expenses'], q))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/**
 * Edits a spend and keeps the accounts right in the same write: when the amount changes the account it came
 * out of is charged the difference, and when the account changes the old one gets its money back and the new
 * one is charged.
 */
/** Only the date changes: amount and account stay, so no balance moves. */
export async function updateExpenseDate(id: string, date: Date) {
  await updateDoc(doc(db, 'expenses', id), { date: Timestamp.fromDate(date) })
}

export async function updateExpense(
  id: string,
  next: { description: string; amount: number; category: string; date: Date; accountId?: string; notes?: string; tagIds?: string[] },
  prev: { amount: number; accountId?: string },
) {
  const batch = writeBatch(db)
  batch.update(doc(db, 'expenses', id), {
    description: next.description,
    ...(next.notes !== undefined ? { notes: next.notes.trim() ? next.notes.trim() : deleteField() } : {}),
    amount: next.amount,
    category: next.category,
    date: Timestamp.fromDate(next.date),
    accountId: next.accountId ? next.accountId : deleteField(),
    ...(next.tagIds !== undefined ? { tagIds: next.tagIds.length ? next.tagIds : deleteField() } : {}),
  })
  // the previous account may have been deleted since: then there is nothing to give back
  const prevAccount = prev.accountId && (await getDoc(doc(db, 'accounts', prev.accountId))).exists() ? prev.accountId : undefined
  if (prevAccount && prevAccount === next.accountId) {
    if (prev.amount !== next.amount) batch.update(doc(db, 'accounts', prevAccount), { balance: increment(prev.amount - next.amount) })
  } else {
    if (prevAccount) batch.update(doc(db, 'accounts', prevAccount), { balance: increment(prev.amount) })
    if (next.accountId) batch.update(doc(db, 'accounts', next.accountId), { balance: increment(-next.amount) })
  }
  await batch.commit()
}

/** Deletes a spend; the account it came out of (when it still exists) gets that money back. */
export async function deleteExpense(id: string) {
  const ref = doc(db, 'expenses', id)
  const snap = await getDoc(ref)
  const accountId = snap.exists() ? (snap.data().accountId as string | undefined) : undefined
  const amount = snap.exists() ? (snap.data().amount as number) : 0
  // its receipt goes with it (nothing else points to it)
  const attachmentId = snap.exists() ? (snap.data().attachmentId as string | undefined) : undefined
  if (attachmentId) deleteDoc(doc(db, 'attachments', attachmentId)).catch(() => {})
  if (!accountId || !(await getDoc(doc(db, 'accounts', accountId))).exists()) return deleteDoc(ref)
  const batch = writeBatch(db)
  batch.delete(ref)
  batch.update(doc(db, 'accounts', accountId), { balance: increment(amount) })
  await batch.commit()
}

// ── Fixed Expenses ────────────────────────────────────────────────────────────

export async function addFixedExpense(data: NewFixedExpense) {
  return addDoc(collection(db, 'fixedExpenses'), {
    ...data,
    createdAt: serverTimestamp(),
  })
}

export async function getFixedExpenses(userId: string, fresh = false) {
  const q = query(
    collection(db, 'fixedExpenses'),
    where('userId', '==', userId),
    where('active', '==', true),
  )
  const snap = await (fresh ? getDocs(q) : readSynced('fixed', ['fixed'], q))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

export async function updateFixedExpense(id: string, data: Partial<NewFixedExpense>) {
  return updateDoc(doc(db, 'fixedExpenses', id), data)
}

/** Deletes the expense's configuration. Payments already registered are kept: they are real money movements. */
/** Only for an expense with no payment at all (archived ones with payments are kept: their history depends on them). */
export async function deleteFixedExpense(id: string) {
  return deleteDoc(doc(db, 'fixedExpenses', id))
}

/** Archives an expense: no more pending payments, alerts or automatic debits; its payments stay in the history. */
export async function archiveFixedExpense(id: string) {
  return updateDoc(doc(db, 'fixedExpenses', id), { archivedAt: serverTimestamp() })
}

export async function unarchiveFixedExpense(id: string) {
  return updateDoc(doc(db, 'fixedExpenses', id), { archivedAt: deleteField() })
}

/**
 * Payments whose expense was deleted (before archiving existed) show nowhere: everything reads a payment through its
 * expense. This brings the expense back, archived and with the same id, so those payments show and count again.
 * Built from what the payments themselves say (concept, amounts, dates); an existing but inactive one is reused.
 */
export async function restoreFixedExpenseHistory(userId: string, fixedExpenseId: string, payments: { concept?: string; paidAmount: number; month: string; paymentDate?: Date | string }[]) {
  const ref = doc(db, 'fixedExpenses', fixedExpenseId)
  // (looked for among all of the user's own, inactive ones included: reading a deleted one by id is not allowed)
  const mine = await getDocs(query(collection(db, 'fixedExpenses'), where('userId', '==', userId)))
  if (mine.docs.some((d) => d.id === fixedExpenseId)) return updateDoc(ref, { active: true, archivedAt: serverTimestamp() })
  const sorted = [...payments].sort((a, b) => a.month.localeCompare(b.month))
  const last = sorted[sorted.length - 1]
  const lastDate = last?.paymentDate ? new Date(last.paymentDate) : null
  return setDoc(ref, {
    userId,
    concept: last?.concept || 'Gasto fijo recuperado',
    estimatedAmount: last?.paidAmount ?? 0,
    paymentDay: lastDate && !isNaN(lastDate.getTime()) ? lastDate.getDate() : null,
    category: 'otro',
    isVariable: false,
    notes: 'Recuperado de pagos de un gasto eliminado.',
    frequency: 'fijo',
    active: true,
    startMonth: sorted[0]?.month,
    archivedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  })
}

// ── Fixed Expense Payments ────────────────────────────────────────────────────

export async function addFixedExpensePayment(data: NewFixedExpensePayment) {
  return addFixedExpensePayments([data])
}

/**
 * Registers payments and, in the same write, lowers the balance of the account each one came out of
 * (no account: nothing to lower). All or nothing, so a balance never drifts from its payments.
 */
export async function addFixedExpensePayments(items: NewFixedExpensePayment[]) {
  const batch = writeBatch(db)
  const spent = new Map<string, number>()
  for (const { accountId, ...rest } of items) {
    batch.set(doc(collection(db, 'fixedExpensePayments')), {
      ...rest,
      ...(accountId ? { accountId } : {}),
      paymentDate: Timestamp.fromDate(rest.paymentDate),
      createdAt:   serverTimestamp(),
    })
    if (accountId) spent.set(accountId, (spent.get(accountId) ?? 0) + rest.paidAmount)
  }
  spent.forEach((amount, id) => batch.update(doc(db, 'accounts', id), { balance: increment(-amount) }))
  await batch.commit()
}

export async function getFixedExpensePayments(userId: string, month: string) {
  const q = query(
    collection(db, 'fixedExpensePayments'),
    where('userId', '==', userId),
    where('month', '==', month),
  )
  const snap = await getDocs(q)
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/** Every payment ever registered by the user, for history/timeline views. */
export async function getAllFixedExpensePayments(userId: string, fresh = false) {
  const q = query(collection(db, 'fixedExpensePayments'), where('userId', '==', userId))
  const snap = await (fresh ? getDocs(q) : readSynced('fixedPayments', ['fixedPayments'], q))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/**
 * Stores the payments an automatic debit made by itself (they used to exist only on screen), lowering the
 * account each one came out of. The id is fixed per expense and month, so one occurrence is stored once.
 */
export async function materializeAutoPayments(items: (NewFixedExpensePayment & { accountId: string })[]) {
  // In a transaction: one that already exists (the server job, another tab) is skipped, so an account is never charged twice
  await runTransaction(db, async (tx) => {
    const refs = items.map((i) => doc(db, 'fixedExpensePayments', `auto_${i.fixedExpenseId}_${i.month}`))
    const existing = await Promise.all(refs.map((r) => tx.get(r)))
    const spent = new Map<string, number>()
    items.forEach(({ accountId, ...rest }, idx) => {
      if (existing[idx].exists()) return
      tx.set(refs[idx], {
        ...rest,
        accountId,
        auto: true,
        paymentDate: Timestamp.fromDate(rest.paymentDate),
        createdAt:   serverTimestamp(),
      })
      spent.set(accountId, (spent.get(accountId) ?? 0) + rest.paidAmount)
    })
    spent.forEach((amount, id) => tx.update(doc(db, 'accounts', id), { balance: increment(-amount) }))
  })
}

/**
 * Fixes a registered payment (amount, date, account) and keeps the accounts right in the same write: when the
 * amount changes the account it came out of is charged the difference, and when the account changes the old one
 * gets its money back and the new one is charged.
 */
export async function updateFixedExpensePayment(
  id: string,
  next: { paidAmount: number; paymentDate: Date; accountId?: string; notes?: string; /** undefined = leave as is; null = remove; string = replace */ attachmentId?: string | null },
  prev: { paidAmount: number; accountId?: string },
) {
  const batch = writeBatch(db)
  batch.update(doc(db, 'fixedExpensePayments', id), {
    ...(next.attachmentId === null ? { attachmentId: deleteField() } : next.attachmentId ? { attachmentId: next.attachmentId } : {}),
    paidAmount: next.paidAmount,
    paymentDate: Timestamp.fromDate(next.paymentDate),
    accountId: next.accountId ? next.accountId : deleteField(),
    // the payment's own comment (not the expense's annotations)
    ...(next.notes !== undefined ? { notes: next.notes } : {}),
  })
  // the previous account may have been deleted since: then there is nothing to give back
  const prevAccount = prev.accountId && (await getDoc(doc(db, 'accounts', prev.accountId))).exists() ? prev.accountId : undefined
  if (prevAccount && prevAccount === next.accountId) {
    if (prev.paidAmount !== next.paidAmount) batch.update(doc(db, 'accounts', prevAccount), { balance: increment(prev.paidAmount - next.paidAmount) })
  } else {
    if (prevAccount) batch.update(doc(db, 'accounts', prevAccount), { balance: increment(prev.paidAmount) })
    if (next.accountId) batch.update(doc(db, 'accounts', next.accountId), { balance: increment(-next.paidAmount) })
  }
  await batch.commit()
}

/** Deletes a payment; `refund` gives the money back to the account it came out of (when that account still exists). */
export async function deleteFixedExpensePayment(id: string, refund?: { accountId: string; amount: number }) {
  if (!refund) return deleteDoc(doc(db, 'fixedExpensePayments', id))
  const batch = writeBatch(db)
  batch.delete(doc(db, 'fixedExpensePayments', id))
  batch.update(doc(db, 'accounts', refund.accountId), { balance: increment(refund.amount) })
  await batch.commit()
}

// ── Income ────────────────────────────────────────────────────────────────────

/** Registers an income and, in the same write, raises the balance of the account it went into. */
export async function addIncome(data: NewIncome) {
  const { accountId, ...rest } = data
  const batch = writeBatch(db)
  batch.set(doc(collection(db, 'incomes')), {
    ...rest,
    ...(accountId ? { accountId } : {}),
    date:      Timestamp.fromDate(data.date),
    createdAt: serverTimestamp(),
  })
  if (accountId) batch.update(doc(db, 'accounts', accountId), { balance: increment(data.amount) })
  await batch.commit()
}

export async function getIncomes(userId: string, fresh = false) {
  const q = query(
    collection(db, 'incomes'),
    where('userId', '==', userId),
    orderBy('date', 'desc'),
  )
  const snap = await (fresh ? getDocs(q) : readSynced('incomes', ['incomes'], q))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/**
 * Corrects an income: concept, amount, date, the account it went into and its receipt. The accounts follow in the same
 * write — the one it was in gives back what it had counted, the one it is in now counts the new amount. A salary keeps
 * its month (the pay day it stands for); any other income moves to the month of its new date.
 */
export async function updateIncome(id: string, next: { concept?: string; amount: number; date: Date; accountId: string | null; attachmentId?: string | null }) {
  const ref = doc(db, 'incomes', id)
  const snap = await getDoc(ref)
  if (!snap.exists()) throw new Error('El ingreso ya no existe')
  const prev = snap.data()
  const prevAmount = Number(prev.amount) || 0
  const prevAccount = prev.accountId && (await getDoc(doc(db, 'accounts', prev.accountId))).exists() ? (prev.accountId as string) : undefined
  const batch = writeBatch(db)
  batch.update(ref, {
    amount: next.amount,
    date: Timestamp.fromDate(next.date),
    ...(prev.kind === 'salary' ? {} : { month: `${next.date.getFullYear()}-${String(next.date.getMonth() + 1).padStart(2, '0')}` }),
    ...(next.concept !== undefined && prev.kind !== 'salary' ? { concept: next.concept } : {}),
    accountId: next.accountId ?? deleteField(),
    ...(next.attachmentId !== undefined ? { attachmentId: next.attachmentId ?? deleteField() } : {}),
    updatedAt: serverTimestamp(),
  })
  if (prevAccount && prevAccount === next.accountId) {
    if (prevAmount !== next.amount) batch.update(doc(db, 'accounts', prevAccount), { balance: increment(next.amount - prevAmount) })
  } else {
    if (prevAccount) batch.update(doc(db, 'accounts', prevAccount), { balance: increment(-prevAmount) })
    if (next.accountId) batch.update(doc(db, 'accounts', next.accountId), { balance: increment(next.amount) })
  }
  await batch.commit()
  // a receipt that was replaced or taken away goes (nothing else points to it)
  const oldAttachment = prev.attachmentId as string | undefined
  if (oldAttachment && next.attachmentId !== undefined && next.attachmentId !== oldAttachment) deleteDoc(doc(db, 'attachments', oldAttachment)).catch(() => {})
}

/** Deletes an income; the account it went into (when it still exists) gives that money back. */
export async function deleteIncome(id: string) {
  const ref = doc(db, 'incomes', id)
  const snap = await getDoc(ref)
  const accountId = snap.exists() ? (snap.data().accountId as string | undefined) : undefined
  const amount = snap.exists() ? (snap.data().amount as number) : 0
  // its receipt goes with it (nothing else points to it)
  const attachmentId = snap.exists() ? (snap.data().attachmentId as string | undefined) : undefined
  if (attachmentId) deleteDoc(doc(db, 'attachments', attachmentId)).catch(() => {})
  if (!accountId || !(await getDoc(doc(db, 'accounts', accountId))).exists()) return deleteDoc(ref)
  const batch = writeBatch(db)
  batch.delete(ref)
  batch.update(doc(db, 'accounts', accountId), { balance: increment(-amount) })
  await batch.commit()
}

// ── Accounts ──────────────────────────────────────────────────────────────────

export async function addAccount(account: NewAccount) {
  const { parentId, ...rest } = account
  return addDoc(collection(db, 'accounts'), {
    ...rest,
    ...(parentId ? { parentId } : {}),
    createdAt: serverTimestamp(),
  })
}

export async function getAccounts(userId: string, fresh = false) {
  const q = query(collection(db, 'accounts'), where('userId', '==', userId))
  const snap = await (fresh ? getDocs(q) : readSynced('accounts', ['accounts'], q))
  // a parent account reports what the bank really holds (its own balance plus its pockets')
  return withPockets(snap.docs.map(d => mapDoc<Record<string, unknown>>(d) as Record<string, unknown> & { id: string; balance: number; parentId?: string }))
}

/** `previousBalance`: what the balance was; when `data.balance` differs, it was set by hand and that moment is kept. */
export async function updateAccount(id: string, data: Partial<NewAccount>, previousBalance?: number) {
  const byHand = data.balance !== undefined && previousBalance !== undefined && data.balance !== previousBalance
  // an empty parent takes the account out of the one it was inside
  const fields: Record<string, unknown> = { ...data }
  if ('parentId' in data && !data.parentId) fields.parentId = deleteField()
  return updateDoc(doc(db, 'accounts', id), { ...fields, ...(byHand ? { balanceSetAt: serverTimestamp() } : {}) })
}

export async function deleteAccount(id: string) {
  return deleteDoc(doc(db, 'accounts', id))
}

/** Creates the "Cuenta default" with `balance` unless the user already has one. Returns whether it was created. */
export async function ensureDefaultAccount(userId: string, balance: number) {
  const existing = await getAccounts(userId)
  if (existing.some((a) => a.isDefault)) return false
  const created = await addDoc(collection(db, 'accounts'), {
    userId,
    name: 'Cuenta default',
    type: 'checking',
    balance: Math.round(balance),
    currency: 'COP',
    color: '#52b69a',
    isDefault: true,
    createdAt: serverTimestamp(),
  })
  // The incomes registered so far (salaries and extra ones) belong to this account. Its opening balance
  // (the money on hand today) already includes them, so they are only tagged: no balance moves.
  const incomes = await getDocs(query(collection(db, 'incomes'), where('userId', '==', userId)))
  const untagged = incomes.docs.filter((d) => !d.data().accountId)
  for (let i = 0; i < untagged.length; i += 400) {
    const batch = writeBatch(db)
    untagged.slice(i, i + 400).forEach((d) => batch.update(d.ref, { accountId: created.id }))
    await batch.commit()
  }
  return true
}

/** Every move between accounts the user made. */
export async function getAccountTransfers(userId: string) {
  const snap = await getDocs(query(collection(db, 'accountTransfers'), where('userId', '==', userId)))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/**
 * A descuadre: matches an account to what the bank says. The difference is written down (with its cause, to study later)
 * and applied to the balance in the same write, so the balance never changes without a record saying why.
 */
export async function addAccountAdjustment(a: NewAccountAdjustment) {
  const difference = Math.round(a.bankBalance - a.appBalance)
  const ref = doc(collection(db, 'accountAdjustments'))
  const batch = writeBatch(db)
  batch.set(ref, { ...a, note: a.note.trim(), difference, date: Timestamp.fromDate(a.date), createdAt: serverTimestamp() })
  if (difference !== 0) batch.update(doc(db, 'accounts', a.accountId), { balance: increment(difference) })
  await batch.commit()
  return { id: ref.id, difference }
}

/** Undoes a descuadre: the record goes and its difference comes back out of the balance (when the account still exists). */
export async function deleteAccountAdjustment(id: string) {
  const snap = await getDoc(doc(db, 'accountAdjustments', id))
  if (!snap.exists()) return
  const { accountId, difference } = snap.data() as { accountId: string; difference: number }
  const batch = writeBatch(db)
  batch.delete(snap.ref)
  if (difference && (await getDoc(doc(db, 'accounts', accountId))).exists()) batch.update(doc(db, 'accounts', accountId), { balance: increment(-difference) })
  await batch.commit()
}

export async function getAccountAdjustments(userId: string) {
  const snap = await getDocs(query(collection(db, 'accountAdjustments'), where('userId', '==', userId)))
  return snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))
}

/** Moves money between two accounts of the user: both balances and the record of the move change together. */
export async function transferBetweenAccounts(t: NewAccountTransfer) {
  const batch = writeBatch(db)
  batch.update(doc(db, 'accounts', t.fromId), { balance: increment(-t.amount) })
  batch.update(doc(db, 'accounts', t.toId), { balance: increment(t.amount) })
  batch.set(doc(collection(db, 'accountTransfers')), {
    ...t,
    date: Timestamp.fromDate(t.date),
    createdAt: serverTimestamp(),
  })
  await batch.commit()
}

// ── Savings Goals ─────────────────────────────────────────────────────────────

export async function addSavingsGoal(goal: NewSavingsGoal) {
  return addDoc(collection(db, 'savingsGoals'), {
    ...goal,
    createdAt: serverTimestamp(),
  })
}

export async function getSavingsGoals(userId: string) {
  const q = query(collection(db, 'savingsGoals'), where('userId', '==', userId))
  const snap = await getDocs(q)
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

export async function updateSavingsGoal(id: string, data: Partial<NewSavingsGoal>) {
  return updateDoc(doc(db, 'savingsGoals', id), data)
}

export async function deleteSavingsGoal(id: string) {
  return deleteDoc(doc(db, 'savingsGoals', id))
}

// ── Household ─────────────────────────────────────────────────────────────────

function makeInviteCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase()
}

export async function createHousehold(userId: string, name: string, displayName?: string, photoURL?: string | null) {
  const code = makeInviteCode()
  const ref  = doc(collection(db, 'households'))
  await setDoc(ref, {
    name,
    members:      [userId],
    memberNames:  { [userId]: displayName ?? '' },
    memberPhotos: { [userId]: photoURL ?? null },
    createdBy:    userId,
    inviteCode:   code,
    createdAt:    serverTimestamp(),
  })
  await updateDoc(doc(db, 'users', userId), { householdIds: arrayUnion(ref.id) })
  return { id: ref.id, inviteCode: code }
}

export async function joinHousehold(userId: string, inviteCode: string, displayName?: string, photoURL?: string | null) {
  const q    = query(collection(db, 'households'), where('inviteCode', '==', inviteCode.toUpperCase()))
  const snap = await getDocs(q)
  if (snap.empty) throw new Error('Código de invitación inválido')
  const hDoc    = snap.docs[0]
  const members = (hDoc.data().members ?? []) as string[]
  if (!members.includes(userId)) {
    // only this person's own entries are written (arrayUnion + dotted fields), never a stale copy of the whole list:
    // two people joining at once, or a guest added meanwhile, can't wipe each other
    await updateDoc(hDoc.ref, {
      members:                     arrayUnion(userId),
      [`memberNames.${userId}`]:   displayName ?? '',
      [`memberPhotos.${userId}`]:  photoURL ?? null,
    })
  }
  await updateDoc(doc(db, 'users', userId), { householdIds: arrayUnion(hDoc.id) })
  return { id: hDoc.id }
}

/**
 * Adds a guest to the household — someone sharing an expense (e.g. a family trip) who has no account and never
 * logs in. Only `members`/`memberNames`/`guestIds` change: there is no `users/{id}` to touch, no invite to send.
 */
export async function addGuestMember(householdId: string, name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Escribe un nombre para el invitado')
  const guestId = `guest_${crypto.randomUUID()}`

  // Old records have no creditor and rely on "the only other member" — which stops being true the moment a guest
  // joins. Pin that creditor down on them first, while it is still unambiguous.
  const hh = await getDoc(doc(db, 'households', householdId))
  const members = ((hh.data()?.members as string[] | undefined) ?? [])
  const debts = await getDocs(query(collection(db, 'householdDebts'), where('householdId', '==', householdId)))
  const legacy = debts.docs.filter((d) => { const x = d.data(); return !x.creditor && !x.lender })
  for (let i = 0; i < legacy.length; i += 400) {
    const batch = writeBatch(db)
    for (const d of legacy.slice(i, i + 400)) {
      const others = members.filter((m) => m !== d.data().debtor)
      if (others.length === 1) batch.update(d.ref, { creditor: others[0] })
    }
    await batch.commit()
  }

  await updateDoc(doc(db, 'households', householdId), {
    members:     arrayUnion(guestId),
    guestIds:    arrayUnion(guestId),
    [`memberNames.${guestId}`]: trimmed,
  })
  return { id: guestId }
}

/** Removes a guest from the household's active member list. Their past debts stay on record, untouched. */
export async function removeGuestMember(householdId: string, guestId: string) {
  await updateDoc(doc(db, 'households', householdId), {
    members:  arrayRemove(guestId),
    guestIds: arrayRemove(guestId),
  })
}

export async function getHousehold(id: string) {
  const snap = await getDoc(doc(db, 'households', id))
  if (!snap.exists()) return null
  return mapDoc<Record<string, unknown>>(snap)
}

/**
 * @param repairForUid When given, any id that no longer resolves (the household was deleted, or this
 * user was dropped from it) is removed from that uid's own `householdIds` — e.g. after another member
 * deletes a shared household, everyone else's profile only gets cleaned up the next time they load it.
 */
export async function getHouseholds(ids: string[], repairForUid?: string) {
  if (ids.length === 0) return []
  // A stale/deleted id makes Firestore rules deny the read (permission-denied,
  // not "not found"), which would reject the whole Promise.all. Use allSettled
  // so one bad id doesn't wipe out every other household the user can see.
  const results = await Promise.allSettled(ids.map(async (id) => {
    const snap = await readSyncedDoc(`hh:${id}`, [`hh.${id}`], doc(db, 'households', id))
    return snap.exists() ? mapDoc<Record<string, unknown>>(snap) : null
  }))
  const households: Record<string, unknown>[] = []
  const stale: string[] = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value) households.push(r.value)
    else stale.push(ids[i])
  })
  if (repairForUid && stale.length > 0) {
    updateDoc(doc(db, 'users', repairForUid), { householdIds: arrayRemove(...stale) }).catch(() => { /* best effort */ })
  }
  return households
}

/**
 * Keeps the user's own Google photo in the households they belong to: a household only stored the photo the user
 * had when they created it or joined, so anyone added another way showed up with their initials. Only the user's
 * own entry is written, and only when it is missing or changed.
 */
export async function syncMemberPhotos(households: any[], uid: string, photoURL: string | null | undefined) {
  if (!photoURL) return
  await Promise.all(households
    .filter((h) => (h.members as string[] | undefined)?.includes(uid) && (h.memberPhotos as Record<string, string | null> | undefined)?.[uid] !== photoURL)
    .map((h) => updateDoc(doc(db, 'households', h.id), { [`memberPhotos.${uid}`]: photoURL }).catch(() => { /* a photo is never worth an error */ })))
}

/** Saves (or, with null, clears) the payment plan that was shared with everybody, so it stops being recalculated. */
export async function setSettlementPlan(id: string, plan: { atMs: number; payments: { from: string; to: string; amount: number }[] } | null) {
  // fixing a plan means the household pays crossed; clearing it (to recalculate) keeps that choice
  await updateDoc(doc(db, 'households', id), plan ? { settlementPlan: plan, payMode: 'plan' } : { settlementPlan: deleteField() })
}

/** Undoes crossing the accounts (only offered while nobody has paid since): debts are paid one by one again. */
export async function uncrossHousehold(id: string) {
  await updateDoc(doc(db, 'households', id), { settlementPlan: deleteField(), payMode: deleteField() })
}

export async function renameHousehold(id: string, name: string) {
  return updateDoc(doc(db, 'households', id), { name })
}

/**
 * Puts a household away (or brings it back) for everybody in it. An inactive household keeps all its records,
 * it just leaves the main list and the dashboard. Only a household with nothing left to pay can be put away;
 * the screen checks that before calling.
 */
export async function setHouseholdArchived(id: string, archived: boolean, uid: string) {
  return updateDoc(doc(db, 'households', id), archived
    ? { archivedAt: serverTimestamp(), archivedBy: uid }
    : { archivedAt: deleteField(), archivedBy: deleteField() })
}

export async function deleteHousehold(householdId: string, userId: string) {
  // The rules only let whoever created the household delete it. Checked first: otherwise the records below would be
  // wiped and the final delete refused, leaving a household that is empty for everyone.
  const hh = await getDoc(doc(db, 'households', householdId))
  if (hh.exists() && hh.data().createdBy !== userId) throw new Error('Solo quien creó el grupo puede eliminarlo')
  await updateDoc(doc(db, 'users', userId), { householdIds: arrayRemove(householdId) })
  const q    = query(collection(db, 'householdDebts'), where('householdId', '==', householdId))
  const snap = await getDocs(q)
  await Promise.all(snap.docs.map(d => deleteDoc(d.ref)))
  const crossQ = query(collection(db, 'householdCrossings'), where('householdId', '==', householdId))
  const crossSnap = await getDocs(crossQ)
  await Promise.all(crossSnap.docs.map(d => deleteDoc(d.ref)))
  const expQ = query(collection(db, 'householdExpenses'), where('householdId', '==', householdId))
  const expSnap = await getDocs(expQ)
  await Promise.all(expSnap.docs.map(d => deleteDoc(d.ref)))
  await deleteDoc(doc(db, 'households', householdId))
}

/** Extract household ids from profile — supports both legacy `householdId` and new `householdIds` */
export function getHouseholdIds(profile: Record<string, unknown> | null): string[] {
  if (!profile) return []
  const ids = profile.householdIds as string[] | undefined
  if (ids?.length) return ids
  // legacy single field
  const single = profile.householdId as string | undefined
  return single ? [single] : []
}

// ── Household Debts ───────────────────────────────────────────────────────────

// What is open on each debt is never stored: every reader works it out from the movements with the household engine
// (`householdBalances`), so a payment made one way can never leave a stored copy saying something else.

/**
 * Abonos that someone else just deleted touched money that is not theirs to fix: the account the abono came out of
 * (its registrant's) and the income it became (its receiver's). Neither can be reached from here, so each is told.
 */
async function noticeDeletedAbonos(rows: Record<string, unknown>[], deleter: string | undefined, householdId: string) {
  if (!deleter) return
  const real = (uid: unknown): uid is string => typeof uid === 'string' && uid !== deleter && !uid.startsWith('guest_')
  const registrants = new Map<string, number>()
  const receivers = new Map<string, number>()
  for (const r of rows) {
    if (r.tipo !== 'Abono') continue
    const amount = r.amount as number
    if (real(r.registeredBy) && r.accountId) registrants.set(r.registeredBy, (registrants.get(r.registeredBy) ?? 0) + amount)
    if (real(r.creditor) && r.receiptStatus === 'confirmed') receivers.set(r.creditor, (receivers.get(r.creditor) ?? 0) + amount)
  }
  const link = `/hogar?id=${householdId}`
  for (const [uid, amount] of registrants) {
    await notifyHouseholdMembers([uid], {
      fromUid: deleter, zone: 'hogar', severity: 'warning', link,
      title: 'Se eliminó un pago que registraste',
      body: `${formatCOPRaw(amount)} que salieron de tu cuenta. El dinero no regresó solo: revisa tu cuenta y ajústala si hace falta.`,
    }).catch(() => {})
  }
  for (const [uid, amount] of receivers) {
    await notifyHouseholdMembers([uid], {
      fromUid: deleter, zone: 'hogar', severity: 'warning', link,
      title: 'Se eliminó un pago que ya habías confirmado',
      body: `${formatCOPRaw(amount)}. Tu ingreso y el saldo de tu cuenta no se revierten solos: revísalos y bórralos si hace falta.`,
    }).catch(() => {})
  }
}

export async function addHouseholdDebt(data: NewHouseholdDebt) {
  // an abono paid from an account takes that money out of it, in the same write
  const ref = doc(collection(db, 'householdDebts'))
  const batch = writeBatch(db)
  batch.set(ref, {
    ...data,
    crossedAmount: 0,
    date:          Timestamp.fromDate(data.date),
    createdAt:     serverTimestamp(),
  })
  if (data.tipo === 'Abono' && data.accountId) batch.update(doc(db, 'accounts', data.accountId), { balance: increment(-data.amount) })
  await batch.commit()
  return ref
}

/**
 * Writes several debts/abonos in ONE batch — a payment spread over several debts (or several debtors) is all-or-nothing,
 * never half recorded. Same per-row semantics as `addHouseholdDebt`.
 */
export async function addHouseholdDebtsBatch(
  rows: (NewHouseholdDebt & { receivedByMe?: boolean })[],
  /** Rows marked `receivedByMe` are money paid TO the signed-in user by someone else: together they are one income of
   *  the user's, into `accountId` (it comes in, never out), and those abonos are already received. */
  received?: { userId: string; fromName: string; accountId: string | null },
) {
  if (rows.length === 0) return
  const batch = writeBatch(db)
  const incoming = rows.filter((r) => r.receivedByMe)
  const incomeRef = incoming.length > 0 && received ? doc(collection(db, 'incomes')) : null
  for (const { receivedByMe, ...data } of rows) {
    const toMe = !!receivedByMe && !!incomeRef
    batch.set(doc(collection(db, 'householdDebts')), {
      ...data,
      ...(toMe ? { accountId: null, receiptStatus: 'confirmed', receivedAccountId: received!.accountId, incomeId: incomeRef!.id, receivedAt: serverTimestamp() } : {}),
      crossedAmount: 0, date: Timestamp.fromDate(data.date), createdAt: serverTimestamp(),
    })
    if (!toMe && data.tipo === 'Abono' && data.accountId) batch.update(doc(db, 'accounts', data.accountId), { balance: increment(-data.amount) })
  }
  if (incomeRef && received) {
    const total = incoming.reduce((s, r) => s + r.amount, 0)
    const date = incoming[0].date
    batch.set(incomeRef, {
      userId: received.userId, concept: `Pago recibido de ${received.fromName}`, amount: total,
      month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, date: Timestamp.fromDate(date), kind: 'extra',
      ...(received.accountId ? { accountId: received.accountId } : {}), createdAt: serverTimestamp(),
    })
    if (received.accountId) batch.update(doc(db, 'accounts', received.accountId), { balance: increment(total) })
  }
  await batch.commit()
}

export async function getHouseholdDebts(householdId: string, fresh = false) {
  const q = query(
    collection(db, 'householdDebts'),
    where('householdId', '==', householdId),
    orderBy('date', 'desc'),
  )
  const snap = await (fresh ? getDocs(q) : readSynced(`debts:${householdId}`, [`hh.${householdId}`], q))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/**
 * Registers a loan between two members of a household as one debt per installment (one when it is a single
 * payment or has no agreed date). Each debt is what the borrower owes, so balances, abonos, crossings, due
 * dates and alerts work on it like on any other debt; `loanId` ties the installments together.
 */
export async function createHouseholdLoan(data: {
  householdId: string
  /** Who lent the money. */
  lender: string
  /** Who received it (the one who owes). */
  borrower: string
  concept: string
  date: Date
  registeredBy: string
  notes?: string
  installments: { number: number; of: number; amount: number; dueDate: Date | null }[]
}) {
  const batch = writeBatch(db)
  const loanId = doc(collection(db, 'householdDebts')).id
  for (const p of data.installments) {
    batch.set(doc(collection(db, 'householdDebts')), {
      householdId:  data.householdId,
      concept:      p.of > 1 ? `${data.concept} · cuota ${p.number}/${p.of}` : data.concept,
      tipo:         'Deuda',
      amount:       p.amount,
      debtor:       data.borrower,
      category:     'prestamo',
      date:         Timestamp.fromDate(data.date),
      registeredBy: data.registeredBy,
      estado:       '',
      saldaId:      null,
      notas:        data.notes ?? '',
      cruzado:      false,
      crossedAmount: 0,
      expenseId:    null,
      dueDate:      p.dueDate ? Timestamp.fromDate(p.dueDate) : null,
      loanId,
      lender:       data.lender,
      creditor:     data.lender,
      installment:  p.number,
      installments: p.of,
      createdAt:    serverTimestamp(),
    })
  }
  await batch.commit()
  return { loanId }
}

/** Deletes every installment of a loan (and the abonos that were applied to them). */
export async function deleteHouseholdLoan(loanId: string, householdId: string) {
  // the household is part of the query: the rules only allow reading a household's own debts
  const snap = await getDocs(query(collection(db, 'householdDebts'), where('householdId', '==', householdId), where('loanId', '==', loanId)))
  const ids = new Set(snap.docs.map((d) => d.id))
  const abonos = await getDocs(query(collection(db, 'householdDebts'), where('householdId', '==', householdId), where('tipo', '==', 'Abono')))
  const batch = writeBatch(db)
  snap.docs.forEach((d) => batch.delete(d.ref))
  const paid = abonos.docs.filter((d) => ids.has(d.data().saldaId))
  paid.forEach((d) => batch.delete(d.ref))
  await refundMyAbonos(batch, paid.map((d) => d.data()))
  await batch.commit()
  await noticeDeletedAbonos(paid.map((d) => d.data()), auth.currentUser?.uid, householdId)
}

/** Corrects a debt registered by hand (a loan installment): no account moves with a debt, so only the record changes. */
export async function correctHouseholdDebt(id: string, data: { concept: string; amount: number; date: Date; dueDate: Date | null; notas: string; attachmentId?: string | null }) {
  return updateDoc(doc(db, 'householdDebts', id), {
    concept: data.concept, amount: data.amount, date: Timestamp.fromDate(data.date), dueDate: data.dueDate ? Timestamp.fromDate(data.dueDate) : null, notas: data.notas,
    ...(data.attachmentId !== undefined ? { attachmentId: data.attachmentId ?? deleteField() } : {}),
  })
}

export async function updateHouseholdDebt(id: string, data: Partial<NewHouseholdDebt>) {
  const payload: Record<string, unknown> = { ...data }
  if (data.date) payload.date = Timestamp.fromDate(data.date)
  return updateDoc(doc(db, 'householdDebts', id), payload)
}

/**
 * Gives back to my accounts what the abonos I registered took out of them. Only my own accounts can be touched, and
 * one that no longer exists is skipped.
 */
async function refundMyAbonos(batch: ReturnType<typeof writeBatch>, abonos: { accountId?: unknown; amount?: unknown; registeredBy?: unknown; tipo?: unknown; creditor?: unknown; incomeId?: unknown; receivedAccountId?: unknown }[]) {
  const uid = auth.currentUser?.uid
  if (!uid) return
  const back = new Map<string, number>()
  // a payment I received and registered myself: the income it added to my account is taken back with it
  const incomes = new Map<string, { amount: number; accountId: string | null }>()
  for (const a of abonos) {
    if (a.tipo !== 'Abono' || a.registeredBy !== uid) continue
    if (a.accountId) back.set(a.accountId as string, (back.get(a.accountId as string) ?? 0) + (a.amount as number))
    else if (a.creditor === uid && a.incomeId) {
      const prev = incomes.get(a.incomeId as string) ?? { amount: 0, accountId: (a.receivedAccountId as string | null) ?? null }
      incomes.set(a.incomeId as string, { ...prev, amount: prev.amount + (a.amount as number) })
    }
  }
  for (const [accountId, amount] of back) {
    if ((await getDoc(doc(db, 'accounts', accountId))).exists()) batch.update(doc(db, 'accounts', accountId), { balance: increment(amount) })
  }
  for (const [incomeId, { amount, accountId }] of incomes) {
    const inc = await getDoc(doc(db, 'incomes', incomeId))
    if (inc.exists()) {
      const left = (inc.data().amount as number) - amount
      if (left > 0) batch.update(inc.ref, { amount: left })
      else batch.delete(inc.ref)
    }
    if (accountId && (await getDoc(doc(db, 'accounts', accountId))).exists()) batch.update(doc(db, 'accounts', accountId), { balance: increment(-amount) })
  }
}

const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/** Applies summed balance changes, one write per account (an account that no longer exists is skipped). */
async function applyAccountDeltas(batch: ReturnType<typeof writeBatch>, deltas: Map<string, number>) {
  for (const [accountId, delta] of deltas) {
    if (!delta) continue
    if ((await getDoc(doc(db, 'accounts', accountId))).exists()) batch.update(doc(db, 'accounts', accountId), { balance: increment(delta) })
  }
}

/**
 * Corrects a whole payment (every abono row it was split into) without changing what it paid: date, notes, receipt and
 * the account. When I paid it, the account is where it went out from; when it was money paid to me that I registered,
 * it is where it came in, and its income follows (date, month and account).
 */
export async function editHouseholdPayment(abonoIds: string[], data: { date: Date; notas: string; accountId?: string | null; attachmentId?: string | null }) {
  const uid = auth.currentUser?.uid
  const snaps = (await Promise.all(abonoIds.map((id) => getDoc(doc(db, 'householdDebts', id))))).filter((x) => x.exists())
  const batch = writeBatch(db)
  const deltas = new Map<string, number>()
  const add = (id: string | null | undefined, v: number) => { if (id) deltas.set(id, (deltas.get(id) ?? 0) + v) }
  const incomes = new Set<string>()
  for (const s of snaps) {
    const r = s.data()
    const patch: Record<string, unknown> = { date: Timestamp.fromDate(data.date), notas: data.notas }
    if (data.attachmentId !== undefined) patch.attachmentId = data.attachmentId ?? deleteField()
    const mine = r.registeredBy === uid
    if (mine && data.accountId !== undefined && r.debtor === uid) {
      // my payment: the money leaves the new account and the old one gets it back
      add(r.accountId as string | null, Number(r.amount)); add(data.accountId, -Number(r.amount))
      patch.accountId = data.accountId
    }
    if (mine && r.creditor === uid && r.incomeId) {
      incomes.add(r.incomeId as string)
      if (data.accountId !== undefined) {
        add(r.receivedAccountId as string | null, -Number(r.amount)); add(data.accountId, Number(r.amount))
        patch.receivedAccountId = data.accountId
      }
    }
    batch.update(s.ref, patch)
  }
  for (const id of incomes) {
    const inc = await getDoc(doc(db, 'incomes', id))
    if (inc.exists()) batch.update(inc.ref, {
      date: Timestamp.fromDate(data.date), month: monthOf(data.date),
      ...(data.accountId !== undefined ? { accountId: data.accountId ?? deleteField() } : {}),
    })
  }
  await applyAccountDeltas(batch, deltas)
  await batch.commit()
}

/**
 * Replaces a whole payment by a new version of it (another amount: it is split over the debts again), in ONE batch:
 * the old rows go, the money they took out of my account comes back (or the income they gave me goes), and the new rows
 * move the accounts as a new payment would. The payment keeps its id.
 */
export async function replaceHouseholdPayment(
  oldIds: string[],
  rows: (NewHouseholdDebt & { receivedByMe?: boolean })[],
  received?: { userId: string; fromName: string; accountId: string | null },
) {
  const uid = auth.currentUser?.uid
  const snaps = (await Promise.all(oldIds.map((id) => getDoc(doc(db, 'householdDebts', id))))).filter((x) => x.exists())
  const batch = writeBatch(db)
  const deltas = new Map<string, number>()
  const add = (id: string | null | undefined, v: number) => { if (id) deltas.set(id, (deltas.get(id) ?? 0) + v) }
  const oldIncomes = new Map<string, number>()
  for (const s of snaps) {
    const r = s.data()
    batch.delete(s.ref)
    if (r.tipo !== 'Abono' || r.registeredBy !== uid) continue
    if (r.accountId) add(r.accountId as string, Number(r.amount))
    else if (r.creditor === uid && r.incomeId) {
      oldIncomes.set(r.incomeId as string, (oldIncomes.get(r.incomeId as string) ?? 0) + Number(r.amount))
      add(r.receivedAccountId as string | null, -Number(r.amount))
    }
  }
  for (const [id, amount] of oldIncomes) {
    const inc = await getDoc(doc(db, 'incomes', id))
    if (!inc.exists()) continue
    const left = Number(inc.data().amount) - amount
    if (left > 0) batch.update(inc.ref, { amount: left }); else batch.delete(inc.ref)
  }
  const incoming = rows.filter((r) => r.receivedByMe)
  const incomeRef = incoming.length > 0 && received ? doc(collection(db, 'incomes')) : null
  for (const { receivedByMe, ...data } of rows) {
    const toMe = !!receivedByMe && !!incomeRef
    batch.set(doc(collection(db, 'householdDebts')), {
      ...data,
      ...(toMe ? { accountId: null, receiptStatus: 'confirmed', receivedAccountId: received!.accountId, incomeId: incomeRef!.id, receivedAt: serverTimestamp() } : {}),
      crossedAmount: 0, date: Timestamp.fromDate(data.date), createdAt: serverTimestamp(),
    })
    if (!toMe && data.tipo === 'Abono' && data.accountId) add(data.accountId, -data.amount)
  }
  if (incomeRef && received) {
    const total = incoming.reduce((sum, r) => sum + r.amount, 0)
    const date = incoming[0].date
    batch.set(incomeRef, {
      userId: received.userId, concept: `Pago recibido de ${received.fromName}`, amount: total, month: monthOf(date), date: Timestamp.fromDate(date),
      kind: 'extra', ...(received.accountId ? { accountId: received.accountId } : {}), createdAt: serverTimestamp(),
    })
    add(received.accountId, total)
  }
  await applyAccountDeltas(batch, deltas)
  await batch.commit()
}

/**
 * Deletes a whole payment: every abono row it was split into, in one batch. The money each one took out of the
 * registrant's account goes back; what it paid is owed again.
 */
export async function deleteHouseholdPayment(abonoIds: string[], householdId: string) {
  const snaps = await Promise.all(abonoIds.map((id) => getDoc(doc(db, 'householdDebts', id))))
  const rows = snaps.filter((s) => s.exists()).map((s) => s.data()!)
  const batch = writeBatch(db)
  abonoIds.forEach((id) => batch.delete(doc(db, 'householdDebts', id)))
  await refundMyAbonos(batch, rows)
  await batch.commit()
  await noticeDeletedAbonos(rows, auth.currentUser?.uid, householdId)
}

export async function deleteHouseholdDebt(id: string) {
  const snap = await getDoc(doc(db, 'householdDebts', id))
  const prev = snap.exists() ? snap.data() : null
  const batch = writeBatch(db)
  batch.delete(doc(db, 'householdDebts', id))
  if (prev) await refundMyAbonos(batch, [prev])
  await batch.commit()
  if (prev) await noticeDeletedAbonos([prev], auth.currentUser?.uid, prev.householdId as string)
}

// ── Household Crossings ───────────────────────────────────────────────────────

/**
 * Crosses one debt against one or more of the counterpart's pending debts in a
 * single atomic batch — e.g. I owe $600,000 and they owe $150,000 + $100,000
 * across two separate items: selecting both settles them fully and brings my
 * debt down to $350,000. One householdCrossings doc is written per allocation
 * (so each debt's own crossing history stays accurate), and debt1's
 * crossedAmount is bumped once by the combined total.
 */
/**
 * Everything but `crossedAmount` itself is read fresh inside the transaction below, which Firestore re-runs
 * automatically if any of those documents change before it commits — so two crossings submitted at nearly the
 * same moment against the same debt can never read the same stale `crossedAmount` and overwrite one another.
 */
export async function addHouseholdCrossing(data: {
  householdId: string
  debt1Id: string
  debt2PersonId: string
  allocations: CrossingAllocation[]
  initiatedBy: string
  notes: string
}) {
  if (data.allocations.length === 0) throw new Error('Selecciona al menos una deuda para cruzar')

  // what was already abonado to a debt (its abonos) no longer counts as owed, so it can't be crossed either —
  // transactions can't run queries, so this (slower-moving than crossedAmount) is read outside it
  const abonadoTo = async (debtId: string) => {
    const s = await getDocs(query(collection(db, 'householdDebts'), where('householdId', '==', data.householdId), where('saldaId', '==', debtId)))
    return s.docs.filter((d) => d.data().tipo === 'Abono').reduce((sum, d) => sum + (d.data().amount as number), 0)
  }
  const paidTo1 = await abonadoTo(data.debt1Id)
  const paid2 = await Promise.all(data.allocations.map((a) => abonadoTo(a.debtId)))
  const total = data.allocations.reduce((s, a) => s + a.amount, 0)

  await runTransaction(db, async (tx) => {
    const ref1 = doc(db, 'householdDebts', data.debt1Id)
    const refs2 = data.allocations.map((a) => doc(db, 'householdDebts', a.debtId))
    const snap1 = await tx.get(ref1)
    const snaps2 = await Promise.all(refs2.map((r) => tx.get(r)))

    if (!snap1.exists()) throw new Error('Deuda no encontrada')
    const d1   = snap1.data()
    const rem1 = (d1.amount as number) - ((d1.crossedAmount as number) || 0) - paidTo1
    if (total > rem1) throw new Error(`El cruce supera el saldo pendiente (${formatCOPRaw(rem1)})`)

    snaps2.forEach((snap2, i) => {
      const alloc = data.allocations[i]
      if (!snap2.exists()) throw new Error('Deuda contraparte no encontrada')
      const d2   = snap2.data()
      const rem2 = (d2.amount as number) - ((d2.crossedAmount as number) || 0) - paid2[i]
      if (alloc.amount > rem2) {
        throw new Error(`El cruce supera el saldo pendiente de "${d2.concept}" (${formatCOPRaw(rem2)})`)
      }

      tx.set(doc(collection(db, 'householdCrossings')), {
        householdId:   data.householdId,
        debt1Id:       data.debt1Id,
        debt2Id:       alloc.debtId,
        debt2PersonId: data.debt2PersonId,
        amount:        alloc.amount,
        initiatedBy:   data.initiatedBy,
        notes:         data.notes,
        createdAt:     serverTimestamp(),
      })

      const nc2 = ((d2.crossedAmount as number) || 0) + alloc.amount
      tx.update(snap2.ref, { crossedAmount: nc2, cruzado: nc2 >= (d2.amount as number) })
    })

    const nc1 = ((d1.crossedAmount as number) || 0) + total
    tx.update(snap1.ref, { crossedAmount: nc1, cruzado: nc1 >= (d1.amount as number) })
  })

}

function formatCOPRaw(n: number) {
  return `$${n.toLocaleString('es-CO')}`
}

export async function getHouseholdCrossings(householdId: string) {
  const q    = query(collection(db, 'householdCrossings'), where('householdId', '==', householdId))
  const snap = await getDocs(q)
  return snap.docs
    .map(d => mapDoc<Record<string, unknown>>(d))
    .sort((a, b) => {
      const ta = a.createdAt instanceof Date ? a.createdAt.getTime() : 0
      const tb = b.createdAt instanceof Date ? b.createdAt.getTime() : 0
      return tb - ta
    })
}

export async function getDebtCrossings(debtId: string) {
  // Crossings can reference this debt as debt1Id or debt2Id
  const [q1, q2] = await Promise.all([
    getDocs(query(collection(db, 'householdCrossings'), where('debt1Id', '==', debtId))),
    getDocs(query(collection(db, 'householdCrossings'), where('debt2Id', '==', debtId))),
  ])
  return [...q1.docs, ...q2.docs].map(d => mapDoc<Record<string, unknown>>(d))
}

// ── Household Expenses (gasto compartido → genera deudas automáticamente) ────

/**
 * Registers a shared expense with one or several payers (e.g. "Carlos compró un mueble de 800.000, 50/50" — one
 * payer — or a trip where Carlos, Ale and a guest each put in a different amount) and settles who ends up owing
 * whom with `settleExpenseContributions`. A payer who is a guest, or whoever is registering the expense, is taken
 * at their word right away — their debts are created in the same batch. Any *other* real member's declared
 * contribution starts `'pending'` on the expense itself: nobody owes them anything, and nothing of theirs is
 * touched, until they confirm it with `confirmExpenseContribution` — exactly the "don't debit until they confirm"
 * guarantee the rest of the app already gives Telegram-sourced movements.
 */
export async function createHouseholdExpense(
  data: NewHouseholdExpense,
  guestIds: string[] = [],
  /** `fixedLink`: it is the share of a fixed expense's payment (see `syncFixedHouseholdShares`); `id`: a fixed id. */
  opts: { id?: string; fixedLink?: { fixedExpenseId: string; month: string; userId: string } } = {},
) {
  if (data.payers.length === 0) throw new Error('Indica quién puso el dinero')
  if (data.shareInputs.length === 0) throw new Error('Elige al menos a una persona con quien dividir el gasto')
  const totalPaid = data.payers.reduce((s, p) => s + p.amount, 0)
  if (totalPaid !== data.amount) {
    throw new Error(`Lo que pusieron entre todos (${formatCOPRaw(totalPaid)}) no coincide con el total del gasto (${formatCOPRaw(data.amount)})`)
  }

  // resolveExpenseShares only needs *a* participant to anchor its rounding to — it has nothing to do with who paid
  const rawShares = resolveExpenseShares(data.amount, data.shareInputs[0].memberId, data.splitMode, data.shareInputs)
  const paidByMember = new Map(data.payers.map((p) => [p.memberId, p.amount]))
  const shares: ExpenseShareRecord[] = rawShares.map((s) => ({ memberId: s.memberId, amount: s.amount, paid: paidByMember.get(s.memberId) ?? 0 }))

  const edges = settleExpenseContributions(
    rawShares.map((s) => ({ memberId: s.memberId, amount: s.amount })),
    data.payers,
  )

  // a guest can't confirm anything, and whoever registers this is asserting it live — everyone else's claim needs their own OK
  const needsConfirmation = (memberId: string) => memberId !== data.registeredBy && !guestIds.includes(memberId)

  // An edge needs both its parties vouched for: a creditor whose payment is unconfirmed is owed nothing, and a debtor
  // whose net depends on an unconfirmed payment owes a number nobody has verified. A deferred edge hangs on whichever
  // party is pending (the creditor when both are) and is created by whoever confirms last.
  const pendingIds = new Set(data.payers.filter((p) => needsConfirmation(p.memberId)).map((p) => p.memberId))
  const edgesOf = new Map<string, ExpenseContributionEdge[]>()
  const readyEdges: typeof edges = []
  for (const e of edges) {
    const deferred = pendingIds.has(e.creditor) || pendingIds.has(e.debtor)
    const owner = pendingIds.has(e.creditor) || !pendingIds.has(e.debtor) ? e.creditor : e.debtor
    if (!deferred) readyEdges.push(e)
    edgesOf.set(owner, [...(edgesOf.get(owner) ?? []), {
      debtor: e.debtor, amount: e.amount, created: !deferred, ...(owner !== e.creditor ? { creditor: e.creditor } : {}),
    }])
  }

  const contributions: ExpenseContribution[] = data.payers.map((p) => ({
    memberId: p.memberId,
    amount:   p.amount,
    status:   pendingIds.has(p.memberId) ? 'pending' : 'confirmed',
    edges:    edgesOf.get(p.memberId) ?? [],
  }))

  const expenseRef = opts.id ? doc(db, 'householdExpenses', opts.id) : doc(collection(db, 'householdExpenses'))
  const dueDate = data.dueDate ? Timestamp.fromDate(data.dueDate) : null
  // With a fixed id, its debts get fixed ids too: two screens syncing the same payment at once write the very same
  // documents, so nothing can ever be created twice (no read needed, which the rules wouldn't allow on a missing doc).
  const debtRef = (i: number) => (opts.id ? doc(db, 'householdDebts', `${opts.id}_d${i}`) : doc(collection(db, 'householdDebts')))
  const batch = writeBatch(db)
  batch.set(expenseRef, {
    householdId:  data.householdId,
    description:  data.description,
    amount:       data.amount,
    category:     data.category,
    date:         Timestamp.fromDate(data.date),
    splitMode:    data.splitMode,
    shares,
    contributions,
    // denormalized so a member's pending-contributions screen can query `array-contains` instead of reading
    // every expense of the household and filtering client-side
    pendingContributors: contributions.filter((c) => c.status === 'pending').map((c) => c.memberId),
    dueDate,
    notes:        data.notes ?? '',
    registeredBy: data.registeredBy,
    createdAt:    serverTimestamp(),
    ...(data.attachmentId ? { attachmentId: data.attachmentId } : {}),
    ...(opts.fixedLink ? { fixedLink: opts.fixedLink } : {}),
  })

  // only the edges with every party already confirmed become real debts right now
  for (const [i, e] of readyEdges.entries()) {
    batch.set(debtRef(i), {
      householdId:  data.householdId,
      concept:      data.description,
      tipo:         'Deuda',
      amount:       e.amount,
      debtor:       e.debtor,
      creditor:     e.creditor,
      category:     data.category,
      date:         Timestamp.fromDate(data.date),
      registeredBy: data.registeredBy,
      estado:       '',
      saldaId:      null,
      notas:        data.notes ?? '',
      cruzado:      false,
      crossedAmount: 0,
      expenseId:    expenseRef.id,
      dueDate,
      createdAt:    serverTimestamp(),
      ...(data.attachmentId ? { attachmentId: data.attachmentId } : {}),
    })
  }

  // the creator asserts their own contribution live, same as a guest's — but unlike a guest, it's their real
  // money and their real account, so it belongs in their own expense history, exactly like a confirmed one
  // (a fixed expense's payment already is that history and already took the money out of the account: not again)
  const ownContribution = data.payers.find((p) => p.memberId === data.registeredBy)
  if (ownContribution && (!opts.fixedLink || opts.fixedLink.userId !== data.registeredBy)) {
    const accountId = data.registeredByAccountId || undefined
    batch.set(doc(collection(db, 'expenses')), {
      userId: data.registeredBy, description: `Aporte a "${data.description}" (grupo)`, amount: ownContribution.amount,
      householdExpenseId: expenseRef.id, category: 'otro', date: Timestamp.fromDate(data.date), type: 'variable', isRecurring: false, tracked: true,
      ...(accountId ? { accountId } : {}), createdAt: serverTimestamp(),
    })
    if (accountId) batch.update(doc(db, 'accounts', accountId), { balance: increment(-ownContribution.amount) })
  }

  await batch.commit()
  const pendingFor = contributions.filter((c) => c.status === 'pending').map((c) => c.memberId)
  return { id: expenseRef.id, shares, pendingFor }
}

/** The account my own "Aporte a …" for this group expense came out of ('' when none): an edit starts from it. */
export async function myContributionAccount(expenseId: string): Promise<string> {
  const uid = auth.currentUser?.uid
  if (!uid) return ''
  const snap = await getDocs(query(collection(db, 'expenses'), where('userId', '==', uid), where('householdExpenseId', '==', expenseId)))
  return (snap.docs.map((d) => d.data().accountId as string | undefined).find(Boolean)) ?? ''
}

/**
 * A registered member confirms they really did put `amount` into a shared expense someone else registered on
 * their behalf. This is the only moment any of it becomes real: the debts the settlement worked out for them
 * (`edges`) are created now, and — since that money left their own pocket — it's also logged as a personal
 * expense of theirs (optionally debiting one of their accounts), the same way confirming any other pending
 * movement does. Confirming twice, or confirming something already declined, is refused.
 */
export async function confirmExpenseContribution(expenseId: string, memberId: string, accountId?: string) {
  const expenseRef = doc(db, 'householdExpenses', expenseId)

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(expenseRef)
    if (!snap.exists()) throw new Error('Ese gasto ya no existe')
    const exp = snap.data()
    const contributions = (exp.contributions as ExpenseContribution[] | undefined) ?? []
    const idx = contributions.findIndex((c) => c.memberId === memberId)
    if (idx === -1) throw new Error('No te encuentro como aportante de ese gasto')
    const c = contributions[idx]
    if (c.status !== 'pending') throw new Error(c.status === 'confirmed' ? 'Ya confirmaste este aporte' : 'Ya rechazaste este aporte')

    const householdId = exp.householdId as string
    const description = exp.description as string
    const date = toDate(exp.date)

    // mark this one confirmed first: with it vouched for, every edge whose other party is also settled becomes real
    // (this contributor's own, and any other pending one that was only waiting on them)
    const confirmed = contributions.map((x, i) => (i === idx ? { ...x, status: 'confirmed' as const } : x))
    const { toCreate, updated } = materializeReadyEdges(confirmed)
    for (const e of toCreate) {
      tx.set(doc(collection(db, 'householdDebts')), {
        householdId, concept: description, tipo: 'Deuda', amount: e.amount, debtor: e.debtor, creditor: e.creditor,
        category: exp.category as string, date: Timestamp.fromDate(date), registeredBy: memberId, estado: '', saldaId: null,
        notas: '', cruzado: false, crossedAmount: 0, expenseId, dueDate: exp.dueDate ?? null, createdAt: serverTimestamp(),
        ...(exp.attachmentId ? { attachmentId: exp.attachmentId } : {}),
      })
    }

    tx.set(doc(collection(db, 'expenses')), {
      userId: memberId, description: `Aporte a "${description}" (grupo)`, amount: c.amount, householdExpenseId: expenseId,
      category: 'otro', date: Timestamp.fromDate(date),
      type: 'variable', isRecurring: false, tracked: true, ...(accountId ? { accountId } : {}), createdAt: serverTimestamp(),
    })
    if (accountId) tx.update(doc(db, 'accounts', accountId), { balance: increment(-c.amount) })

    tx.update(expenseRef, {
      contributions: updated,
      pendingContributors: ((exp.pendingContributors as string[] | undefined) ?? []).filter((id) => id !== memberId),
    })
  })
}

/** The declared contribution wasn't actually theirs (or the amount is wrong): tells whoever registered the expense so they can fix it. */
export async function declineExpenseContribution(expenseId: string, memberId: string) {
  const expenseRef = doc(db, 'householdExpenses', expenseId)
  let registeredBy = ''
  let description = ''
  let amount = 0

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(expenseRef)
    if (!snap.exists()) throw new Error('Ese gasto ya no existe')
    const exp = snap.data()
    const contributions = (exp.contributions as ExpenseContribution[] | undefined) ?? []
    const idx = contributions.findIndex((c) => c.memberId === memberId)
    if (idx === -1) throw new Error('No te encuentro como aportante de ese gasto')
    if (contributions[idx].status !== 'pending') throw new Error('Ese aporte ya fue resuelto')

    registeredBy = exp.registeredBy as string
    description = exp.description as string
    amount = contributions[idx].amount

    const updated = [...contributions]
    updated[idx] = { ...contributions[idx], status: 'declined' }
    tx.update(expenseRef, {
      contributions: updated,
      pendingContributors: ((exp.pendingContributors as string[] | undefined) ?? []).filter((id) => id !== memberId),
    })
  })

  await notifyHouseholdMembers([registeredBy], {
    fromUid: memberId, zone: 'hogar', severity: 'warning',
    title: 'Un aporte fue rechazado',
    body: `Rechazó haber puesto ${formatCOPRaw(amount)} en "${description}". Revisa y corrige el registro.`,
    link: `/hogar`,
  }).catch(() => {})
}

// ── Live subscriptions: what one member does shows up on the others' screens by itself ──────────────────────────
// Each returns the function that stops listening. They take the same queries the one-off getters above use, so the
// security rules (reads limited to the caller's household) apply unchanged. They listen to the device's cache only and
// read the server again when the household's change signal moves (lib/sync.ts): no full re-read on every start.

type Rows = Record<string, unknown>[]

export function subscribeHouseholdDebts(householdId: string, onRows: (rows: Rows) => void, onError?: (e: Error) => void) {
  const q = query(collection(db, 'householdDebts'), where('householdId', '==', householdId), orderBy('date', 'desc'))
  return listenSynced(`debts:${householdId}`, [`hh.${householdId}`], q, (snap) => onRows(snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))), onError)
}

export function subscribeHouseholdExpenses(householdId: string, onRows: (rows: Rows) => void, onError?: (e: Error) => void) {
  const q = query(collection(db, 'householdExpenses'), where('householdId', '==', householdId), orderBy('date', 'desc'))
  return listenSynced(`hexp:${householdId}`, [`hh.${householdId}`], q, (snap) => onRows(snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))), onError)
}

/**
 * Lazy, idempotent backfill for expenses created before `pendingContributors` existed: they'd otherwise never
 * match `subscribePendingContributionExpenses`'s `array-contains` query. Patches the field in the first time any
 * member's full expense list (the Hogar page, via `subscribeHouseholdExpenses`) happens to load the document.
 */
export function backfillPendingContributors(rows: Record<string, unknown>[]) {
  for (const row of rows) {
    if (row.pendingContributors !== undefined) continue
    const contributions = (row.contributions as ExpenseContribution[] | undefined) ?? []
    const pendingContributors = contributions.filter((c) => c.status === 'pending').map((c) => c.memberId)
    updateDoc(doc(db, 'householdExpenses', row.id as string), { pendingContributors }).catch(() => {})
  }
}

const backfilledHouseholds = new Set<string>()

/**
 * Guarantees `pendingContributors` is backfilled for a household at least once per browser session, with a single
 * one-off read (not a live listener) — so `usePendingContributions` is correct for every member even if nobody ever
 * opens the Hogar page. One bounded read per household per session is negligible next to the live-listener cost
 * `subscribeHouseholdExpenses` used to carry on every snapshot update, which is what this replaces here.
 */
export function ensurePendingContributorsBackfilled(householdId: string) {
  if (backfilledHouseholds.has(householdId)) return
  backfilledHouseholds.add(householdId)
  getHouseholdExpenses(householdId).then(backfillPendingContributors).catch(() => { backfilledHouseholds.delete(householdId) })
}

export function subscribeHouseholdCrossings(householdId: string, onRows: (rows: Rows) => void, onError?: (e: Error) => void) {
  const q = query(collection(db, 'householdCrossings'), where('householdId', '==', householdId))
  return listenSynced(`cross:${householdId}`, [`hh.${householdId}`], q, (snap) => onRows(snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))), onError)
}

/** Listens to each household document (members, names, guests, name): someone joining shows up without a reload. `null` = it no longer exists. */
export function subscribeHouseholdDocs(ids: string[], onDoc: (id: string, data: Record<string, unknown> | null) => void) {
  const stops = ids.map((id) => listenSyncedDoc(
    `hh:${id}`, [`hh.${id}`],
    doc(db, 'households', id),
    (snap) => onDoc(id, snap.exists() ? mapDoc<Record<string, unknown>>(snap) : null),
    () => { /* a stale id is cleaned up by the initial load */ },
  ))
  return () => stops.forEach((stop) => stop())
}

/**
 * The abonos other members paid TO me that I have not confirmed yet, across my households, live. Each household is its
 * own query (the rules only allow reading a household's debts when the query is limited to it).
 */
export function subscribePendingReceiptRows(householdIds: string[], uid: string, onRows: (rows: Rows) => void) {
  const byHousehold = new Map<string, Rows>()
  const emit = () => onRows([...byHousehold.values()].flat())
  const stops = householdIds.map((hid) => listenSynced(
    `receipts:${hid}`, [`hh.${hid}`],
    query(collection(db, 'householdDebts'), where('householdId', '==', hid), where('creditor', '==', uid), where('receiptStatus', '==', 'pending')),
    (snap) => { byHousehold.set(hid, snap.docs.map((d) => mapDoc<Record<string, unknown>>(d)).filter((r) => r.tipo === 'Abono')); emit() },
    () => { byHousehold.delete(hid); emit() },
  ))
  return () => stops.forEach((stop) => stop())
}

/**
 * The shared expenses across my households where I still have a pending contribution to confirm or decline, live.
 * Narrow (`array-contains` on the denormalized `pendingContributors`) instead of `subscribeHouseholdExpenses`'s full
 * history, so this doesn't re-read every expense a household has ever had just to find the handful awaiting me.
 */
export function subscribePendingContributionExpenses(householdId: string, uid: string, onRows: (rows: Rows) => void, onError?: (e: Error) => void) {
  const q = query(collection(db, 'householdExpenses'), where('householdId', '==', householdId), where('pendingContributors', 'array-contains', uid))
  return listenSynced(`contrib:${householdId}`, [`hh.${householdId}`], q, (snap) => onRows(snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))), onError)
}

export async function getHouseholdExpenses(householdId: string, fresh = false) {
  const q = query(
    collection(db, 'householdExpenses'),
    where('householdId', '==', householdId),
    orderBy('date', 'desc'),
  )
  const snap = await (fresh ? getDocs(q) : readSynced(`hexp:${householdId}`, [`hh.${householdId}`], q))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

/** Deletes the expense along with every debt it generated, so the ledger never keeps orphans. */
export async function deleteHouseholdExpense(id: string, householdId: string, opts: { keepPayments?: boolean } = {}) {
  // The rules only allow queries that are provably limited to the caller's household
  const q    = query(
    collection(db, 'householdDebts'),
    where('householdId', '==', householdId),
    where('expenseId', '==', id),
  )
  const snap = await getDocs(q)
  const batch = writeBatch(db)
  snap.docs.forEach(d => batch.delete(d.ref))
  // abonos paid on those debts are deleted with them (their rows point to the debt)
  const ids = new Set(snap.docs.map((d) => d.id))
  const abonos = await getDocs(query(collection(db, 'householdDebts'), where('householdId', '==', householdId), where('tipo', '==', 'Abono')))
  const paid = abonos.docs.filter((d) => ids.has(d.data().saldaId))
  if (opts.keepPayments) {
    // the expense is being corrected, not undone: the money people paid on it really moved, so their abonos stay —
    // untied from the old debts, they count as saldo a favor and go to the corrected debts (or wherever else they owe)
    paid.forEach((d) => batch.update(d.ref, { saldaId: deleteField() }))
  } else {
    paid.forEach((d) => batch.delete(d.ref))
    await refundMyAbonos(batch, paid.map((d) => d.data()))
  }

  // the "Aporte a …" expenses this household expense put in people's own history, and the account money behind them.
  // Only my own can be touched (rules); everyone else who had confirmed money into it is told to review theirs.
  const uid = auth.currentUser?.uid
  const expSnap = await getDoc(doc(db, 'householdExpenses', id))
  const exp = expSnap.exists() ? expSnap.data() : null
  if (uid) {
    const mine = await getDocs(query(collection(db, 'expenses'), where('userId', '==', uid), where('householdExpenseId', '==', id)))
    const back = new Map<string, number>()
    for (const d of mine.docs) {
      batch.delete(d.ref)
      const { accountId, amount } = d.data() as { accountId?: string; amount?: number }
      if (accountId && amount) back.set(accountId, (back.get(accountId) ?? 0) + amount)
    }
    for (const [accountId, amount] of back) {
      if ((await getDoc(doc(db, 'accounts', accountId))).exists()) batch.update(doc(db, 'accounts', accountId), { balance: increment(amount) })
    }
  }
  batch.delete(doc(db, 'householdExpenses', id))
  await batch.commit()
  if (!opts.keepPayments) await noticeDeletedAbonos(paid.map((d) => d.data()), uid, householdId)

  if (uid && exp) {
    const others = ((exp.contributions as ExpenseContribution[] | undefined) ?? [])
      .filter((c) => c.status === 'confirmed' && c.memberId !== uid).map((c) => c.memberId)
    if (others.length > 0) {
      await notifyHouseholdMembers(others, {
        fromUid: uid, zone: 'hogar', severity: 'warning',
        title: `Se eliminó el gasto "${exp.description as string}"`,
        body: 'Tu aporte registrado en tus gastos y el descuento de tu cuenta no se revierten solos: revísalos y bórralos si hace falta.',
        link: `/hogar`,
      }).catch(() => {})
    }
  }
}

// ── Allowed Users (Administración) ──────────────────────────────────────────

export async function getAllowedUsers() {
  const snap = await getDocs(collection(db, 'allowedUsers'))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

export async function createAllowedUser(data: {
  email: string
  name: string
  role?: 'admin' | 'integrante' | 'user'
  active?: boolean
  permissions?: string[]
}) {
  const emailNorm = data.email.trim().toLowerCase()
  const q = query(collection(db, 'allowedUsers'), where('email', '==', emailNorm))
  const existing = await getDocs(q)
  if (!existing.empty) {
    throw new Error(existing.docs[0].data().deleted
      ? 'Este correo pertenece a un usuario eliminado. Restáuralo desde la lista.'
      : 'Ya existe un usuario autorizado con este correo electrónico')
  }

  return addDoc(collection(db, 'allowedUsers'), {
    email: emailNorm,
    name: data.name.trim(),
    role: data.role ?? 'integrante',
    active: data.active ?? true,
    deleted: false,
    permissions: data.permissions ?? [],
    createdAt: serverTimestamp(),
  })
}

export async function updateAllowedUser(
  id: string,
  data: Partial<{ email: string; name: string; role: 'admin' | 'integrante' | 'user'; active: boolean; deleted: boolean; permissions: string[] }>
) {
  const payload: Record<string, unknown> = { ...data }
  if (data.email) payload.email = data.email.trim().toLowerCase()
  return updateDoc(doc(db, 'allowedUsers', id), payload)
}

export async function deleteAllowedUser(id: string) {
  return deleteDoc(doc(db, 'allowedUsers', id))
}



// ── Roles ──────────────────────────────────────────────────────────────────

export async function getRoles() {
  const snap = await getDocs(collection(db, 'roles'))
  return snap.docs.map(d => mapDoc<Record<string, unknown>>(d))
}

// ── Notifications ─────────────────────────────────────────────────────────────

export async function createNotification(data: NewStoredNotification) {
  return addDoc(collection(db, 'notifications'), { ...data, read: false, createdAt: serverTimestamp() })
}

/** Tells everyone in a household except the person who acted. */
export async function notifyHouseholdMembers(members: string[], payload: Omit<NewStoredNotification, 'userId'>) {
  const others = members.filter((m) => m !== payload.fromUid)
  if (others.length === 0) return
  const batch = writeBatch(db)
  for (const userId of others) {
    batch.set(doc(collection(db, 'notifications')), { ...payload, userId, read: false, createdAt: serverTimestamp() })
  }
  await batch.commit()
}

/**
 * The receiver confirms a payment they were sent: the money becomes an income in the account they pick (its balance goes
 * up) and the abonos of that payment are marked as received. Everything is written together, and only if nobody
 * confirmed it before and every abono of it was addressed to the person confirming.
 *
 * The "nobody confirmed it before" check and every write happen inside one transaction, gated on one of the abono
 * rows (picked deterministically) still not being 'confirmed' — a double-tap or a retried request can only ever
 * win that race once, so the account is never credited twice for the same payment.
 */
export async function confirmPaymentReceipt(data: {
  householdId: string
  paymentId: string
  userId: string
  accountId?: string
  fromName: string
  /** The notification that announced it, to mark as answered. */
  notificationId?: string
}) {
  const snap = await getDocs(query(collection(db, 'householdDebts'), where('householdId', '==', data.householdId), where('paymentId', '==', data.paymentId)))
  const all = snap.docs.filter((d) => d.data().tipo === 'Abono')
  if (all.length === 0) {
    // the payment was deleted: the notice that announced it says so instead of offering to confirm it again
    if (data.notificationId) await updateDoc(doc(db, 'notifications', data.notificationId), { read: true, 'receipt.cancelled': true }).catch(() => {})
    throw new Error('Ese pago fue eliminado por quien lo registró')
  }
  // One payment (one paymentId) can carry abonos for several people — two creditors, or someone else's debt too. Each
  // person confirms only the part addressed to them.
  const mine = all.filter((d) => d.data().creditor === data.userId)
  if (mine.length === 0) throw new Error('Ese pago no fue dirigido a ti')
  const abonos = mine.filter((d) => d.data().receiptStatus === 'pending').sort((a, b) => a.id.localeCompare(b.id))
  if (abonos.length === 0) throw new Error('Ya confirmaste este pago')

  const total = abonos.reduce((s, d) => s + (d.data().amount as number), 0)
  const date = new Date()
  const incomeRef = doc(collection(db, 'incomes'))
  const lockRef = abonos[0].ref

  await runTransaction(db, async (tx) => {
    const lockSnap = await tx.get(lockRef)
    if (!lockSnap.exists() || lockSnap.data().receiptStatus === 'confirmed') throw new Error('Ya confirmaste este pago')

    tx.set(incomeRef, {
      userId: data.userId,
      concept: `Pago recibido de ${data.fromName}`,
      amount: total,
      month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      date: Timestamp.fromDate(date),
      kind: 'extra',
      ...(data.accountId ? { accountId: data.accountId } : {}),
      createdAt: serverTimestamp(),
    })
    if (data.accountId) tx.update(doc(db, 'accounts', data.accountId), { balance: increment(total) })
    for (const a of abonos) {
      tx.update(a.ref, { receiptStatus: 'confirmed', receivedAccountId: data.accountId ?? null, incomeId: incomeRef.id, receivedAt: serverTimestamp() })
    }
    if (data.notificationId) tx.update(doc(db, 'notifications', data.notificationId), { read: true, 'receipt.confirmed': true })
  })
  // confirmed from somewhere else (the pending list, the timeline): the notification that announced it is answered too
  if (!data.notificationId) {
    try {
      const notes = await getDocs(query(collection(db, 'notifications'), where('userId', '==', data.userId), where('receipt.paymentId', '==', data.paymentId)))
      await Promise.all(notes.docs.map((n) => updateDoc(n.ref, { read: true, 'receipt.confirmed': true })))
    } catch { /* the money is already recorded; a stale notice is only cosmetic */ }
  }
  return { total }
}

export async function getNotifications(userId: string) {
  // the last 60 days (index userId + createdAt), from the device unless one of them changed
  const since = new Date(Date.now() - 60 * 86_400_000)
  since.setHours(0, 0, 0, 0)
  const q = query(collection(db, 'notifications'), where('userId', '==', userId), where('createdAt', '>=', Timestamp.fromDate(since)), orderBy('createdAt', 'desc'))
  const snap = await readSynced(`notifications:${since.toISOString().slice(0, 10)}`, ['notifications'], q)
  return snap.docs
    .map((d) => mapDoc<Record<string, unknown>>(d))
    .sort((a, b) => toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime())
}

export async function markNotificationsRead(ids: string[]) {
  if (ids.length === 0) return
  const batch = writeBatch(db)
  ids.forEach((id) => batch.update(doc(db, 'notifications', id), { read: true }))
  await batch.commit()
}

export async function markNotificationsUnread(ids: string[]) {
  if (ids.length === 0) return
  const batch = writeBatch(db)
  ids.forEach((id) => batch.update(doc(db, 'notifications', id), { read: false }))
  await batch.commit()
}

/** Takes notifications out of the active list without deleting them: they stay in the history. */
/** These saved notifications stopped being true: they stay in the history but are never sent to Telegram. */
export async function skipTelegramNotifications(ids: string[]) {
  if (ids.length === 0) return
  const batch = writeBatch(db)
  ids.forEach((id) => batch.update(doc(db, 'notifications', id), { telegramStatus: 'skipped', telegramAt: serverTimestamp() }))
  await batch.commit()
}

export async function archiveNotifications(ids: string[]) {
  if (ids.length === 0) return
  const batch = writeBatch(db)
  ids.forEach((id) => batch.update(doc(db, 'notifications', id), { archived: true, read: true }))
  await batch.commit()
}

/**
 * Keeps, in the history, the alerts worked out from the person's own data (they only exist while the situation holds, so
 * once it is solved nothing would be left). The id is fixed per alert, and only the ones not stored yet are passed, so
 * what the person already read or dismissed is never overwritten.
 */
export async function saveDerivedNotifications(userId: string, alerts: { key: string; zone: string; severity: string; title: string; body: string; link?: string }[]) {
  if (alerts.length === 0) return
  const batch = writeBatch(db)
  for (const a of alerts) {
    batch.set(doc(db, 'notifications', `${userId}_${encodeURIComponent(a.key)}`), {
      userId, fromUid: userId, zone: a.zone, severity: a.severity, title: a.title, body: a.body,
      ...(a.link ? { link: a.link } : {}), read: false, derivedKey: a.key, createdAt: serverTimestamp(),
    })
  }
  await batch.commit()
}

// ── Household invitations ─────────────────────────────────────────────────────

export async function createHouseholdInvite(data: NewHouseholdInvite) {
  return addDoc(collection(db, 'householdInvites'), { ...data, email: data.email.toLowerCase(), status: 'pending', createdAt: serverTimestamp() })
}

export async function getHouseholdInvites(householdId: string) {
  const snap = await getDocs(query(collection(db, 'householdInvites'), where('householdId', '==', householdId)))
  return snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))
}

export async function getMyInvites(email: string) {
  const snap = await getDocs(query(collection(db, 'householdInvites'), where('email', '==', email.toLowerCase())))
  return snap.docs.map((d) => mapDoc<Record<string, unknown>>(d))
}

export async function respondToInvite(id: string, status: 'accepted' | 'declined') {
  return updateDoc(doc(db, 'householdInvites', id), { status, respondedAt: serverTimestamp() })
}

export async function deleteHouseholdInvite(id: string) {
  return deleteDoc(doc(db, 'householdInvites', id))
}

// ── Movements prepared in Telegram, waiting for confirmation ──────────────────────────────────────────────────

/** The movements the person left pending from Telegram, oldest first. */
export async function getPendingMovements(userId: string): Promise<PendingMovement[]> {
  // only the ones still pending (equality filters only: no composite index), and from the device unless they changed
  const q = query(collection(db, 'pendingMovements'), where('userId', '==', userId), where('status', '==', 'pending'))
  const snap = await readSynced('pending', ['pending'], q)
  return snap.docs
    .map((d) => mapDoc<PendingMovement>(d))
    .filter((p) => p.status === 'pending')
    .sort((a, b) => toDate(a.createdAt).getTime() - toDate(b.createdAt).getTime())
}

/**
 * Turns a pending movement into the real record, in one write: the income / fixed payment / expense, the change in the
 * account's balance and the pending movement marked as confirmed. `accountId` overrides the one chosen in Telegram
 * ('' = no account). A fixed payment that was already registered in the app meanwhile is refused.
 *
 * The actual commit runs inside a transaction gated on `pendingMovements/{pm.id}.status` still being 'pending' — a
 * double-tap or a retried request that races itself only ever gets to apply the write once; the loser's transaction
 * sees 'confirmed' already and throws instead of double-crediting an account or duplicating the record.
 */
export async function confirmPendingMovement(pm: PendingMovement, accountId?: string) {
  const chosen = accountId === undefined ? pm.accountId : accountId || undefined
  // the account may have been deleted since: then the money simply has nowhere to move
  const account = chosen && (await getDoc(doc(db, 'accounts', chosen))).exists() ? chosen : undefined
  const date = toDate(pm.date)
  const pmRef = doc(db, 'pendingMovements', pm.id)

  // Transactions can't run queries, so anything that needs one is resolved up front.
  let plan: ReturnType<typeof planAbono> | null = null
  let hh: Record<string, unknown> | null = null
  let members: string[] = []
  let paymentId = ''
  // a payment between two people of the household: who received it
  let receiver = ''
  // a payment of an expense shared with the family is visible to the same people as its expense
  let fixedShared: string[] = []

  if (pm.kind === 'fixed') {
    if (!pm.fixedExpenseId || !pm.occMonth) throw new Error('Falta saber a qué gasto fijo corresponde')
    const already = await getDocs(query(
      collection(db, 'fixedExpensePayments'),
      where('userId', '==', pm.userId), where('fixedExpenseId', '==', pm.fixedExpenseId), where('month', '==', pm.occMonth),
    ))
    if (!already.empty) throw new Error('Ese gasto fijo ya está pagado en la app. Descarta este movimiento.')
    const fe = await getDoc(doc(db, 'fixedExpenses', pm.fixedExpenseId)).catch(() => null)
    fixedShared = ((fe?.exists() ? fe.data().sharedWith : null) as string[] | null) ?? []
  } else if (pm.kind === 'abono') {
    if (!pm.householdId) throw new Error('Falta saber a qué grupo corresponde')
    hh = await getHousehold(pm.householdId)
    members = ((hh?.members as string[] | undefined) ?? [])
    if (!hh || !members.includes(pm.userId)) throw new Error('Ya no perteneces a ese grupo. Descarta este movimiento.')
    if (pm.creditorId && !members.includes(pm.creditorId)) throw new Error('La persona a la que pagaste ya no está en el grupo. Descarta este movimiento.')
    // the debts as they are NOW: another payment may have changed what is owed since the screenshot was sent
    const debts = householdDebtsWithCredit((await getHouseholdDebts(pm.householdId, true)) as any[], members, { netted: isNettedHousehold(hh) })
    if (pm.targetDebtId && !debts.some((d) => d.id === pm.targetDebtId && isPendingDebt(d))) throw new Error('Esa deuda ya está saldada. Descarta este movimiento.')

    plan = planAbono({ debts, members, debtor: pm.userId, creditor: pm.creditorId ?? null, targetDebtId: pm.targetDebtId ?? null, amount: pm.amount, category: 'otros_hogar' })
    // everything this confirmation writes is ONE payment, even when it is spread over several debts
    paymentId = crypto.randomUUID()
  } else if (pm.kind === 'received') {
    // one person of the household paid another (the user, or anyone else): the abono the household screen writes when
    // "¿Quién abona?" is someone other than the person registering it. Old ones (no creditor) were paid to the user.
    if (!pm.householdId || !pm.debtorId) throw new Error('Falta saber quién pagó y en qué grupo')
    receiver = pm.creditorId ?? pm.userId
    hh = await getHousehold(pm.householdId)
    members = ((hh?.members as string[] | undefined) ?? [])
    if (!hh || !members.includes(pm.userId)) throw new Error('Ya no perteneces a ese grupo. Descarta este movimiento.')
    if (!members.includes(pm.debtorId) || !members.includes(receiver)) throw new Error('Esa persona ya no está en el grupo. Descarta este movimiento.')
    const debts = householdDebtsWithCredit((await getHouseholdDebts(pm.householdId, true)) as any[], members, { netted: isNettedHousehold(hh) })
    if (pm.targetDebtId && !debts.some((d) => d.id === pm.targetDebtId && isPendingDebt(d))) throw new Error('Esa deuda ya está saldada. Descarta este movimiento.')
    plan = planAbono({ debts, members, debtor: pm.debtorId, creditor: receiver, targetDebtId: pm.targetDebtId ?? null, amount: pm.amount, category: 'otros_hogar' })
    paymentId = crypto.randomUUID()
  } else if (pm.kind === 'shared') {
    return confirmPendingSharedExpense(pm, account)
  }

  await runTransaction(db, async (tx) => {
    const pmSnap = await tx.get(pmRef)
    if (!pmSnap.exists()) throw new Error('Ese movimiento ya no existe')
    if (pmSnap.data().status !== 'pending') throw new Error('Ese movimiento ya fue registrado')

    if (pm.kind === 'income') {
      tx.set(doc(collection(db, 'incomes')), {
        userId: pm.userId, concept: pm.concept, amount: pm.amount, month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
        date: Timestamp.fromDate(date), kind: pm.isSalary ? 'salary' : 'extra', ...(account ? { accountId: account } : {}), ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}), createdAt: serverTimestamp(),
      })
      if (account) tx.update(doc(db, 'accounts', account), { balance: increment(pm.amount) })
    } else if (pm.kind === 'fixed') {
      tx.set(doc(collection(db, 'fixedExpensePayments')), {
        fixedExpenseId: pm.fixedExpenseId, userId: pm.userId, concept: pm.concept, paidAmount: pm.amount, month: pm.occMonth,
        paymentDate: Timestamp.fromDate(date), notes: pm.comment ?? '', ...(account ? { accountId: account } : {}), ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}),
        ...(fixedShared.length ? { sharedWith: fixedShared } : {}), createdAt: serverTimestamp(),
      })
      if (account) tx.update(doc(db, 'accounts', account), { balance: increment(-pm.amount) })
    } else if (pm.kind === 'abono') {
      for (const r of plan!.rows) {
        tx.set(doc(collection(db, 'householdDebts')), {
          householdId: pm.householdId, concept: r.concept, tipo: 'Abono', amount: r.amount, debtor: pm.userId, creditor: r.creditor, paymentId,
          accountId: account ?? null, receiptStatus: r.creditor && r.creditor !== pm.userId ? 'pending' : null, category: r.category,
          date: Timestamp.fromDate(date), registeredBy: pm.userId, estado: '', saldaId: r.saldaId, notas: pm.comment ?? '', cruzado: false, crossedAmount: 0,
          ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}), createdAt: serverTimestamp(),
        })
      }
      if (account) tx.update(doc(db, 'accounts', account), { balance: increment(-pm.amount) })
    } else if (pm.kind === 'received') {
      // money that came to the user is their income (in the account it came into), and that abono is already received —
      // exactly what confirming a payment received does. Paid to someone else, none of the user's money moves: a real
      // member confirms it in their app like any payment made to them; a guest can't, so theirs is taken as it is.
      const guestIds = (hh!.guestIds as string[] | undefined) ?? []
      const fromName = ((hh!.memberNames as Record<string, string> | undefined) ?? {})[pm.debtorId!] || 'alguien del grupo'
      const incomeRef = doc(collection(db, 'incomes'))
      if (receiver === pm.userId) {
        tx.set(incomeRef, {
          userId: pm.userId, concept: `Pago recibido de ${fromName}`, amount: pm.amount, month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
          date: Timestamp.fromDate(date), kind: 'extra', ...(account ? { accountId: account } : {}), ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}), createdAt: serverTimestamp(),
        })
        if (account) tx.update(doc(db, 'accounts', account), { balance: increment(pm.amount) })
      }
      for (const r of plan!.rows) {
        const toMe = r.creditor === pm.userId
        tx.set(doc(collection(db, 'householdDebts')), {
          householdId: pm.householdId, concept: r.concept, tipo: 'Abono', amount: r.amount, debtor: pm.debtorId, creditor: r.creditor, paymentId,
          // the payer's own account is not the user's to move
          accountId: null,
          receiptStatus: toMe ? 'confirmed' : r.creditor && !guestIds.includes(r.creditor) ? 'pending' : null,
          ...(toMe ? { receivedAccountId: account ?? null, incomeId: incomeRef.id, receivedAt: serverTimestamp() } : {}),
          category: r.category, date: Timestamp.fromDate(date), registeredBy: pm.userId, estado: '', saldaId: r.saldaId, notas: pm.comment ?? '', cruzado: false, crossedAmount: 0,
          ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}), createdAt: serverTimestamp(),
        })
      }
    } else {
      tx.set(doc(collection(db, 'expenses')), {
        userId: pm.userId, description: pm.concept, amount: pm.amount, category: pm.category ?? 'otro', date: Timestamp.fromDate(date),
        type: 'variable', isRecurring: false, tracked: true, ...(pm.comment ? { notes: pm.comment } : {}),
        ...(pm.budgetId ? { variableBudgetId: pm.budgetId } : {}), ...(account ? { accountId: account } : {}), ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}),
        // a spend of its own keeps the tags chosen in Telegram; a budget's spend shows the budget's tags instead
        ...(!pm.budgetId && pm.tagIds?.length ? { tagIds: pm.tagIds } : {}),
        createdAt: serverTimestamp(),
      })
      if (account) tx.update(doc(db, 'accounts', account), { balance: increment(-pm.amount) })
    }

    tx.update(pmRef, { status: 'confirmed', confirmedAt: serverTimestamp(), accountId: account ?? deleteField() })
  })

  // work that only needs to happen once the commit above actually landed (figures of the debts, telling the person who was paid)
  if (pm.kind === 'fixed' && pm.attachmentId && fixedShared.length) {
    await updateDoc(doc(db, 'attachments', pm.attachmentId), { sharedWith: fixedShared }).catch(() => {})
  }
  if (pm.kind === 'abono' && plan && hh) {
    const myName = ((hh.memberNames as Record<string, string> | undefined) ?? {})[pm.userId] || 'Alguien'
    // the person who was paid is told, with the detail, so they can confirm it and say in which account they got it
    const link = `/hogar?id=${pm.householdId}`
    if (!plan.paidTo || plan.paidTo === pm.userId) {
      const guestIds = (hh.guestIds as string[] | undefined) ?? []
      await notifyHouseholdMembers(members.filter((m) => !guestIds.includes(m)), { fromUid: pm.userId, zone: 'hogar', severity: 'info', title: `${myName} registró un abono`, body: `${pm.amount.toLocaleString('es-CO')}.`, link }).catch(() => {})
    } else {
      await notifyHouseholdMembers([plan.paidTo], {
        fromUid: pm.userId, zone: 'hogar', severity: 'info', title: `${myName} te pagó $${pm.amount.toLocaleString('es-CO')}`,
        body: `${plan.paidLines.map((l) => `${l.concept} ($${l.amount.toLocaleString('es-CO')})`).join(' · ')}. Confirma que lo recibiste y en qué cuenta.`,
        link, receipt: { householdId: pm.householdId!, paymentId, amount: pm.amount, fromName: myName, lines: plan.paidLines, date: date.toISOString() },
      }).catch(() => {})
    }
  }
  if (pm.kind === 'received' && plan && hh) {
    const names = (hh.memberNames as Record<string, string> | undefined) ?? {}
    const guestIds = (hh.guestIds as string[] | undefined) ?? []
    shareWithHousehold(pm, members, guestIds)
    const me = names[pm.userId] || 'Alguien'
    const payerName = names[pm.debtorId!] || 'Alguien'
    const link = `/hogar?id=${pm.householdId}`
    const detail = plan.paidLines.length ? plan.paidLines.map((l) => `${l.concept} (${l.amount.toLocaleString('es-CO')})`).join(' · ') : 'Quedó como pago general a su favor.'
    // the payer (when they have an account) is told their payment was registered, with what it paid
    if (!guestIds.includes(pm.debtorId!)) {
      await notifyHouseholdMembers([pm.debtorId!], {
        fromUid: pm.userId, zone: 'hogar', severity: 'info', link,
        title: receiver === pm.userId ? `${me} registró que le pagaste ${pm.amount.toLocaleString('es-CO')}` : `${me} registró que le pagaste ${pm.amount.toLocaleString('es-CO')} a ${names[receiver] || 'alguien'}`,
        body: detail,
      }).catch(() => {})
    }
    // someone else received it: like any payment made to them, they confirm it and say in which account it came in
    if (receiver !== pm.userId && !guestIds.includes(receiver)) {
      await notifyHouseholdMembers([receiver], {
        fromUid: pm.userId, zone: 'hogar', severity: 'info', link,
        title: `${payerName} te pagó ${pm.amount.toLocaleString('es-CO')}`,
        body: `${detail}. Lo registró ${me}. Confirma que lo recibiste y en qué cuenta.`,
        receipt: { householdId: pm.householdId!, paymentId, amount: pm.amount, fromName: payerName, lines: plan.paidLines, date: date.toISOString() },
      }).catch(() => {})
    }
  }
}

/** The screenshot of a household movement can be seen by the household's members (guests have no account to read it). */
function shareWithHousehold(pm: PendingMovement, members: string[], guestIds: string[]) {
  const others = members.filter((m) => m !== pm.userId && !guestIds.includes(m))
  if (pm.attachmentId && others.length) updateDoc(doc(db, 'attachments', pm.attachmentId), { sharedWith: others }).catch(() => {})
}

/**
 * A shared household expense prepared in Telegram, registered exactly like the "Nuevo gasto compartido" form: the same
 * split and settlement, a guest's or the user's own contribution taken at their word, any other member's waiting for
 * their confirmation, and the user's own part out of their account. Its id comes from the pending movement, so
 * confirming twice can never register it twice.
 */
async function confirmPendingSharedExpense(pm: PendingMovement, account: string | undefined) {
  if (!pm.householdId || !pm.split || !pm.payers?.length) throw new Error('Faltan datos del gasto compartido')
  const hh = await getHousehold(pm.householdId)
  const members = ((hh?.members as string[] | undefined) ?? [])
  if (!hh || !members.includes(pm.userId)) throw new Error('Ya no perteneces a ese grupo. Descarta este movimiento.')
  const gone = [...pm.split.shares.map((s) => s.memberId), ...pm.payers.map((p) => p.memberId)].filter((m) => !members.includes(m))
  if (gone.length) throw new Error('Alguien del reparto ya no está en el grupo. Descarta este movimiento y regístralo desde Cuentas compartidas.')
  const pmRef = doc(db, 'pendingMovements', pm.id)
  const snap = await getDoc(pmRef)
  if (!snap.exists()) throw new Error('Ese movimiento ya no existe')
  if (snap.data().status !== 'pending') throw new Error('Ese movimiento ya fue registrado')

  const guestIds = (hh.guestIds as string[] | undefined) ?? []
  const names = (hh.memberNames as Record<string, string> | undefined) ?? {}
  const date = toDate(pm.date)
  const { mode, shares } = pm.split
  const { pendingFor } = await createHouseholdExpense({
    householdId: pm.householdId,
    description: pm.concept,
    amount: pm.amount,
    category: pm.category ?? 'otro',
    date,
    splitMode: mode,
    shareInputs: shares.map((s) => ({
      memberId: s.memberId,
      percentage: mode === 'percentage' ? s.value ?? 0 : undefined,
      fixedAmount: mode === 'fixed' ? s.value ?? 0 : undefined,
    })),
    payers: pm.payers,
    dueDate: pm.dueDate ? toDate(pm.dueDate) : null,
    notes: pm.comment ?? '',
    registeredBy: pm.userId,
    registeredByAccountId: account ?? null,
    ...(pm.attachmentId ? { attachmentId: pm.attachmentId } : {}),
  }, guestIds, { id: `tg_${pm.id}` })
  await updateDoc(pmRef, { status: 'confirmed', confirmedAt: serverTimestamp(), accountId: account ?? deleteField() })
  shareWithHousehold(pm, members, guestIds)

  const me = names[pm.userId] || 'Alguien'
  const link = `/hogar?id=${pm.householdId}`
  const participants = shares.map((s) => s.memberId)
  await notifyHouseholdMembers(participants.filter((id) => id !== pm.userId && !guestIds.includes(id)), {
    fromUid: pm.userId, zone: 'hogar', severity: 'info', link,
    title: `${me} registró un gasto compartido`, body: `${pm.concept} · $${pm.amount.toLocaleString('es-CO')}.`,
  }).catch(() => {})
  for (const uid of pendingFor) {
    await notifyHouseholdMembers([uid], {
      fromUid: pm.userId, zone: 'hogar', severity: 'info', link: '/pendientes',
      title: `${me} dice que pusiste dinero para "${pm.concept}"`,
      body: `$${(pm.payers.find((p) => p.memberId === uid)?.amount ?? 0).toLocaleString('es-CO')}. Confírmalo para que se registre como tu gasto y te empiecen a deber.`,
    }).catch(() => {})
  }
}

/** The person does not want it: it stays on record as discarded, leaves the pending list, and its screenshot is deleted. */
export async function discardPendingMovement(pm: PendingMovement) {
  await updateDoc(doc(db, 'pendingMovements', pm.id), { status: 'discarded', discardedAt: serverTimestamp(), attachmentId: deleteField() })
  if (pm.attachmentId) await deleteDoc(doc(db, 'attachments', pm.attachmentId)).catch(() => {})
}

/** The small copy of a screenshot sent from Telegram (base64), or null when it no longer exists. */
export async function getAttachment(id: string): Promise<{ mime: string; data: string; name?: string; encoding?: string } | null> {
  const snap = await getDoc(doc(db, 'attachments', id))
  if (!snap.exists()) return null
  const d = snap.data()
  return typeof d.data === 'string' ? { mime: String(d.mime || 'image/jpeg'), data: d.data, ...(d.encoding === 'gzip' ? { encoding: 'gzip' } : {}), ...(typeof d.name === 'string' && d.name ? { name: d.name } : {}) } : null
}
