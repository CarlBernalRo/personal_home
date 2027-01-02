import { creditorOf, isLegacyClosed, remainingOf } from '@/shared'
import { statusOf, toDate, type Rec, type StatusKey } from './ledger'

/**
 * The household's book: every movement that changed what someone owes someone, in order — a shared expense and the
 * debts it left, any other debt (a loan, something registered by hand), a payment, a crossing — and, after each one,
 * where the two people it touched stand: what each still owes the other, each direction on its own (the same reading
 * as the household engine in separate mode, so the last line of the book is what the cards say).
 */

export type MovementKind = 'expense' | 'debt' | 'payment' | 'cross'

/** Two people after a movement: what each still owes the other. */
export interface PairState { a: string; b: string; aOwes: number; bOwes: number }

export interface Movement {
  id: string
  kind: MovementKind
  date: Date
  title: string
  amount: number
  /** expense: who put the money · debt/payment: who owes / who paid · cross: who started it */
  from?: string
  /** debt: whom it is owed · payment: who received it */
  to?: string
  /** expense: the debts it left · cross: the two debts set against each other */
  lines: { from: string; to: string; amount: number; concept?: string }[]
  /** Where each pair it touched stands right after it. */
  after: PairState[]
  /** The debt to open for its detail (a debt, or the first one an expense left). */
  debt?: Rec
  /** Someone registered it for someone else (a guest's payment). */
  registeredBy?: string
  /** The receipt (`attachments/{id}`) kept with it: the purchase's, the debt's or the payment's. */
  attachmentId?: string
  /** expense / debt: its state (the same ones as everywhere: pending, due soon, overdue, paid, crossed, netted) and what is still owed on it. */
  status?: StatusKey
  left?: number
  /** expense: its id, who registered it, who still has to confirm what they put in, and whether someone turned it down. */
  expenseId?: string
  registrant?: string
  pendingBy?: string[]
  declined?: boolean
  /** payment: the abonos it is made of, who registered them, the account it came out of and whether its receiver confirmed it. */
  abonoIds?: string[]
  paymentId?: string
  registrants?: string[]
  accountId?: string
  receipt?: 'confirmed' | 'pending'
  /** payment: it is not money but a fixed expense crossed against this debt (the payer's fixed went to the receiver). */
  fixedCross?: { concept: string; month: string; ownerName: string }
  /** cross: the two debts it set against each other, with the movement of each so the book can point at them. */
  refs?: { target: string; concept: string; from: string; to: string; debtAmount: number; date: Date }[]
  /** expense: how it was split — each participant's part, and what each one put in. */
  split?: { uid: string; share: number; paid: number }[]
  /** expense: 'equal' | 'percentage' | 'fixed' */
  splitMode?: string
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** 'YYYY-MM' → 'ene 2027' ('' when it is not a month). */
export const fixedMonthLabel = (m?: string) => (m && /^\d{4}-\d{2}$/.test(m) ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : '')

/** What an abono that crossed a fixed expense reads as: "Cruzado con Aporte apartamento · ene 2027". */
export const crossFixedTitle = (a: Rec) => {
  const cf = a.crossFixed as Rec | undefined
  if (!cf) return undefined
  const month = fixedMonthLabel(cf.month as string | undefined)
  return `Cruzado con ${cf.concept}${month ? ` · ${month}` : ''}`
}

const pairOf = (x: string, y: string) => (x < y ? [x, y] : [y, x]) as [string, string]

export function householdMovements(input: { expenses: Rec[]; debts: Rec[]; crossings: Rec[]; members: string[]; nameOf: (uid?: string | null) => string }): Movement[] {
  const { expenses, debts, crossings, members, nameOf } = input
  const rows = debts.filter((d) => !isLegacyClosed(d) && (Number(d.amount) || 0) > 0 && d.debtor)
  const debtById = new Map(rows.map((d) => [d.id as string, d]))
  const counterpart = (d: Rec) => creditorOf(d as any, members)

  type Raw = Omit<Movement, 'after'> & { order: number; at: number; touches: [string, string][]; apply: () => void }
  const totals = { debt: new Map<string, number>(), paid: new Map<string, number>(), crossed: new Map<string, number>() }
  const add = (m: Map<string, number>, from: string, to: string, n: number) => m.set(`${from}>${to}`, (m.get(`${from}>${to}`) ?? 0) + n)
  const get = (m: Map<string, number>, from: string, to: string) => m.get(`${from}>${to}`) ?? 0
  /** What `from` still owes `to`: their open debts to them, plus what `to` paid `from` beyond what `to` owed. */
  const owes = (from: string, to: string) =>
    Math.max(0, get(totals.debt, from, to) - get(totals.crossed, from, to) - get(totals.paid, from, to))
    + Math.max(0, get(totals.paid, to, from) - (get(totals.debt, to, from) - get(totals.crossed, to, from)))

  const raw: Raw[] = []
  /** When a record was saved (unknown = 0, so it only falls back to the kind). */
  const registeredAt = (r: Rec) => (r.createdAt ? toDate(r.createdAt).getTime() : 0)

  // shared expenses, with the debts each one left
  const byExpense = new Map<string, Rec[]>()
  for (const d of rows) if (d.tipo === 'Deuda' && d.expenseId) byExpense.set(d.expenseId, [...(byExpense.get(d.expenseId) ?? []), d])
  const seenExpense = new Set<string>()
  for (const e of expenses) {
    const left = byExpense.get(e.id as string) ?? []
    seenExpense.add(e.id as string)
    const payers = ((e.contributions as Rec[] | undefined) ?? []).filter((c) => c.status === 'confirmed').map((c) => c.memberId as string)
    const lines = left.map((d) => ({ from: d.debtor as string, to: counterpart(d) ?? '', amount: Number(d.amount), concept: d.concept as string }))
    raw.push({
      id: `e:${e.id}`, kind: 'expense', date: toDate(e.date), order: 0, at: registeredAt(e), title: (e.description as string) || 'Gasto compartido', amount: Number(e.amount) || 0,
      from: payers.length === 1 ? payers[0] : undefined, lines, debt: left[0],
      attachmentId: ((e.attachmentId as string | undefined) || (left.find((d) => d.attachmentId)?.attachmentId as string | undefined)) || undefined,
      status: statusOf({ kind: 'deuda', isExpenseGroup: true, children: left.map((d) => ({ kind: 'deuda', debt: d })), expensePayers: ((e.contributions as Rec[] | undefined) ?? []).filter((c) => c.status === 'pending').map((c) => ({ uid: c.memberId, pending: true })) } as any),
      left: left.reduce((t, d) => t + Math.max(0, remainingOf(d as any)), 0),
      expenseId: e.id as string, registrant: e.registeredBy as string | undefined,
      pendingBy: ((e.contributions as Rec[] | undefined) ?? []).filter((c) => c.status === 'pending').map((c) => c.memberId as string),
      declined: ((e.contributions as Rec[] | undefined) ?? []).some((c) => c.status === 'declined'),
      split: ((e.shares as Rec[] | undefined) ?? []).map((x) => ({ uid: x.memberId as string, share: Number(x.amount) || 0, paid: Number(x.paid) || 0 })),
      splitMode: e.splitMode as string | undefined,
      touches: lines.filter((l) => l.to).map((l) => pairOf(l.from, l.to)),
      apply: () => { for (const l of lines) if (l.to) add(totals.debt, l.from, l.to, l.amount) },
    })
  }

  // other debts (loans, by hand) — and the debts of an expense that no longer exists, so nothing goes missing
  for (const d of rows.filter((x) => x.tipo === 'Deuda' && (!x.expenseId || !seenExpense.has(x.expenseId)))) {
    const to = counterpart(d)
    if (!to) continue
    raw.push({
      id: `d:${d.id}`, kind: 'debt', date: toDate(d.date), order: 0, at: registeredAt(d), title: (d.concept as string) || 'Deuda', amount: Number(d.amount),
      from: d.debtor, to, lines: [], debt: d, status: statusOf({ kind: 'deuda', debt: d } as any), left: Math.max(0, remainingOf(d as any)), attachmentId: (d.attachmentId as string | undefined) || undefined, touches: [pairOf(d.debtor, to)],
      apply: () => add(totals.debt, d.debtor, to, Number(d.amount)),
    })
  }

  // payments: one per paymentId (one payment can be spread over several debts)
  const byPayment = new Map<string, Rec[]>()
  for (const a of rows.filter((x) => x.tipo === 'Abono')) {
    const k = (a.paymentId as string) || (a.id as string)
    byPayment.set(k, [...(byPayment.get(k) ?? []), a])
  }
  for (const [k, list] of byPayment) {
    // a payment can reach more than one person (someone else's debt covered too): one movement per payer and receiver
    const groups = new Map<string, Rec[]>()
    for (const a of list) {
      const to = counterpart(a)
      if (!to || to === a.debtor) continue
      groups.set(`${a.debtor}>${to}`, [...(groups.get(`${a.debtor}>${to}`) ?? []), a])
    }
    for (const [pk, g] of groups) {
      const [from, to] = pk.split('>')
      const amount = g.reduce((t, a) => t + Number(a.amount), 0)
      const targets = g.map((a) => (a.saldaId ? debtById.get(a.saldaId) : undefined)).filter(Boolean) as Rec[]
      // the creditor's fixed expense (paid to the debtor) crossed against this debt: name the fixed, not "Pago general"
      const crossAbono = g.find((a) => a.crossFixed)
      const cf = crossAbono?.crossFixed as Rec | undefined
      const fixedCross = cf ? { concept: String(cf.concept ?? ''), month: fixedMonthLabel(cf.month as string | undefined), ownerName: String(cf.ownerName ?? '') } : undefined
      // an untied payment says what it was for when it was given a concept of its own ("Abono: Funerario")
      const ownConcept = (a: Rec) => { const c = String(a.concept ?? '').trim(); return c && !/^(abono|pago)$/i.test(c) ? c : undefined }
      const untiedTitle = crossAbono ? crossFixedTitle(crossAbono)! : g.length === 1 && ownConcept(g[0]) ? ownConcept(g[0])! : 'Pago general'
      raw.push({
        id: `p:${k}:${pk}`, kind: 'payment', date: toDate(g[0].date), order: 1, at: Math.min(...g.map(registeredAt)), title: targets.length === 1 ? `Pago: ${targets[0].concept}` : targets.length > 1 ? `Pago a ${targets.length} deudas` : untiedTitle,
        fixedCross,
        amount, from, to, lines: g.map((a) => ({ from, to, amount: Number(a.amount), concept: (a.saldaId ? (debtById.get(a.saldaId)?.concept as string) : undefined) ?? (fixedCross ? `cruzado con ${fixedCross.concept} (no se movió plata)` : ownConcept(a) ? `${ownConcept(a)} (sin deuda específica)` : 'sin deuda específica') })),
        abonoIds: g.map((a) => a.id as string), paymentId: g[0].paymentId as string | undefined,
        registrants: [...new Set(g.map((a) => a.registeredBy as string).filter(Boolean))], accountId: (g.find((a) => a.accountId)?.accountId as string | undefined) || undefined,
        receipt: g.every((a) => a.receiptStatus === 'confirmed') ? 'confirmed' : g.some((a) => a.receiptStatus === 'pending') ? 'pending' : undefined,
        debt: targets[0], attachmentId: (g.find((a) => a.attachmentId)?.attachmentId as string | undefined) || undefined, registeredBy: g[0].registeredBy && g[0].registeredBy !== from ? (g[0].registeredBy as string) : undefined,
        touches: [pairOf(from, to)],
        apply: () => add(totals.paid, from, to, amount),
      })
    }
  }

  // crossings: two debts set against each other (no money moves)
  for (const c of crossings) {
    const d1 = debtById.get(c.debt1Id as string)
    const d2 = debtById.get(c.debt2Id as string)
    if (!d1 || !d2) continue
    const x = d1.debtor as string
    const y = d2.debtor as string
    const amount = Number(c.amount) || 0
    // where each of the two debts shows in the book: its expense, or the debt itself when it has none
    const targetOf = (d: Rec) => (d.expenseId && seenExpense.has(d.expenseId as string) ? `e:${d.expenseId}` : `d:${d.id}`)
    const refOf = (d: Rec, from: string, to: string) => ({ target: targetOf(d), concept: (d.concept as string) ?? '', from, to, debtAmount: Number(d.amount) || 0, date: toDate(d.date) })
    raw.push({
      id: `c:${c.id}`, kind: 'cross', date: toDate(c.createdAt ?? d2.date), order: 2, at: registeredAt(c), title: 'Cruce', amount, from: c.initiatedBy as string,
      lines: [{ from: x, to: y, amount, concept: d1.concept as string }, { from: y, to: x, amount, concept: d2.concept as string }],
      refs: [refOf(d1, x, y), refOf(d2, y, x)],
      debt: d1, touches: [pairOf(x, y)],
      apply: () => { add(totals.crossed, x, y, amount); add(totals.crossed, y, x, amount) },
    })
  }

  // by day; on the same day, in the order they were registered (a payment made before an expense goes first); the
  // kind only decides when even that is unknown
  const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  raw.sort((p, q) => dayOf(p.date) - dayOf(q.date) || p.at - q.at || p.order - q.order)
  const out: Movement[] = raw.map(({ order: _o, at: _a, touches, apply, ...m }) => {
    apply()
    const after = [...new Map(touches.map((t) => [t.join('|'), t])).values()].map(([a, b]) => ({ a, b, aOwes: Math.round(owes(a, b)), bOwes: Math.round(owes(b, a)) }))
    return { ...m, after }
  })
  void nameOf
  // newest first, as the screens read them
  return out.reverse()
}

/** One debt that is still open, with what it comes from: the reading of "why do I owe this?". */
export interface OpenDebt {
  /** The debt's id. */
  id: string
  /** What it is: the shared expense's name, or the debt's concept. */
  title: string
  date: Date
  /** What is still owed on it (after payments and crossings). */
  owed: number
  /** The original amount, when part of it is already paid or crossed. */
  original: number
  /** Where it comes from: a shared expense, or a debt registered by hand (a loan...). */
  origin: 'expense' | 'manual'
  /** The book's movement that shows it (its expense, or the debt itself). */
  movementId: string
  debt: Rec
}

/** Everything one person still owes another, direction by direction (each on its own, as the household engine reads it in separate mode). */
export interface OpenGroup { from: string; to: string; total: number; items: OpenDebt[] }

/**
 * The open debts grouped by who owes whom, oldest first inside each group. This is the "lo pendiente" view: a person who
 * does not read the book as a timeline can see what they owe, to whom, and which purchase each part comes from.
 */
export function openDebtGroups(input: { expenses: Rec[]; debts: Rec[]; members: string[] }): OpenGroup[] {
  const { expenses, debts, members } = input
  const expenseById = new Map(expenses.map((e) => [e.id as string, e]))
  const groups = new Map<string, OpenGroup>()
  for (const d of debts) {
    if (isLegacyClosed(d) || d.tipo !== 'Deuda' || d.cruzado || !d.debtor) continue
    const owed = Math.round(remainingOf(d as any))
    if (owed <= 0) continue
    const to = creditorOf(d as any, members)
    if (!to || to === d.debtor) continue
    const exp = d.expenseId ? expenseById.get(d.expenseId as string) : undefined
    const item: OpenDebt = {
      id: d.id as string,
      title: ((exp?.description as string) || (d.concept as string)) || 'Deuda',
      date: toDate(exp?.date ?? d.date), owed, original: Number(d.amount) || owed,
      origin: exp ? 'expense' : 'manual',
      movementId: exp ? `e:${exp.id}` : `d:${d.id}`,
      debt: d,
    }
    const key = `${d.debtor}>${to}`
    const g = groups.get(key) ?? { from: d.debtor as string, to, total: 0, items: [] }
    g.items.push(item); g.total += owed
    groups.set(key, g)
  }
  for (const g of groups.values()) g.items.sort((a, b) => a.date.getTime() - b.date.getTime())
  return [...groups.values()].sort((a, b) => b.total - a.total)
}
