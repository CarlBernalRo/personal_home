/**
 * Simulates, on an in-memory database, every way the app moves an account's balance (the real functions of
 * lib/firestore.ts, only Firestore itself is replaced) and checks after each step that the stored balance is exactly
 * the opening one plus what the records say: incomes in, spends / fixed payments / abonos / transfers out.
 * A difference here is money the app moved without a record, or a record whose money never moved.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── in-memory Firestore ─────────────────────────────────────────────────────────────────────────────────────────
const fake = vi.hoisted(() => {
  const store = new Map<string, Record<string, any>>()
  let seq = 0
  class Timestamp {
    constructor(private d: Date) {}
    static fromDate(d: Date) { return new Timestamp(d) }
    static now() { return new Timestamp(new Date()) }
    toDate() { return this.d }
    toMillis() { return this.d.getTime() }
  }
  const INC = Symbol('inc'), DEL = Symbol('del'), UNION = Symbol('union'), REMOVE = Symbol('remove')
  const ref = (path: string) => ({ path, id: path.split('/').pop()!, type: 'document' })
  const collection = (_db: unknown, ...parts: string[]) => ({ path: parts.join('/'), type: 'collection' })
  const doc = (a: any, ...parts: string[]) => {
    if (a?.type === 'collection') return ref(`${a.path}/${parts[0] ?? `auto${++seq}`}`)
    return ref(parts.length === 1 ? `${parts[0]}/auto${++seq}` : parts.join('/'))
  }
  const snap = (path: string) => {
    const data = store.get(path)
    return { id: path.split('/').pop()!, ref: ref(path), exists: () => !!data, data: () => (data ? { ...data } : undefined) }
  }
  const where = (field: string, op: string, value: unknown) => ({ kind: 'where', field, op, value })
  const query = (c: { path: string }, ...cs: any[]) => ({ path: c.path, wheres: cs.filter((x) => x?.kind === 'where') })
  const get = (o: any, f: string) => f.split('.').reduce((v, k) => v?.[k], o)
  const norm = (v: any) => (v instanceof Timestamp ? v.toMillis() : v instanceof Date ? v.getTime() : v)
  const test = (data: any, w: any) => {
    const v = norm(get(data, w.field)), x = norm(w.value)
    switch (w.op) {
      case '==': return v === x
      case '!=': return v !== x
      case 'in': return (x as any[]).includes(v)
      case 'array-contains': return Array.isArray(v) && v.includes(x)
      case 'array-contains-any': return Array.isArray(v) && (x as any[]).some((y) => v.includes(y))
      case '>=': return v >= x
      case '>': return v > x
      case '<=': return v <= x
      case '<': return v < x
      default: throw new Error(`op ${w.op}`)
    }
  }
  const getDocs = async (q: any) => {
    const prefix = `${q.path}/`
    const docs = [...store.keys()]
      .filter((p) => p.startsWith(prefix) && p.split('/').length === q.path.split('/').length + 1)
      .filter((p) => (q.wheres ?? []).every((w: any) => test(store.get(p), w)))
      .map(snap)
    return { docs, empty: docs.length === 0, size: docs.length, forEach: (f: any) => docs.forEach(f) }
  }
  const getDoc = async (r: any) => snap(r.path)
  const apply = (prev: Record<string, any> | undefined, patch: Record<string, any>) => {
    const out: Record<string, any> = { ...(prev ?? {}) }
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && INC in v) out[k] = (out[k] ?? 0) + v[INC]
      else if (v && typeof v === 'object' && DEL in v) delete out[k]
      else if (v && typeof v === 'object' && UNION in v) out[k] = [...new Set([...(out[k] ?? []), ...v[UNION]])]
      else if (v && typeof v === 'object' && REMOVE in v) out[k] = (out[k] ?? []).filter((x: unknown) => !v[REMOVE].includes(x))
      else out[k] = v
    }
    return out
  }
  const setDoc = async (r: any, data: any, opts?: { merge?: boolean }) => { store.set(r.path, opts?.merge ? apply(store.get(r.path), data) : apply(undefined, data)) }
  const updateDoc = async (r: any, data: any) => {
    if (!store.has(r.path)) throw new Error(`update of missing ${r.path}`)
    store.set(r.path, apply(store.get(r.path), data))
  }
  const deleteDoc = async (r: any) => { store.delete(r.path) }
  const addDoc = async (c: any, data: any) => { const r = doc(c); await setDoc(r, data); return r }
  const writeBatch = () => {
    const ops: (() => Promise<void>)[] = []
    const b = {
      set: (r: any, d: any, o?: any) => { ops.push(() => setDoc(r, d, o)); return b },
      update: (r: any, d: any) => { ops.push(() => updateDoc(r, d)); return b },
      delete: (r: any) => { ops.push(() => deleteDoc(r)); return b },
      commit: async () => {
        const before = new Map(store)
        try { for (const op of ops) await op() } catch (e) { store.clear(); before.forEach((v, k) => store.set(k, v)); throw e }
      },
    }
    return b
  }
  const runTransaction = async (_db: unknown, fn: (tx: any) => Promise<unknown>) => {
    const b = writeBatch()
    const tx = {
      get: async (r: any) => snap(r.path),
      set: (r: any, d: any, o?: any) => { b.set(r, d, o); return tx },
      update: (r: any, d: any) => { b.update(r, d); return tx },
      delete: (r: any) => { b.delete(r); return tx },
    }
    const out = await fn(tx)
    await b.commit()
    return out
  }
  const fs = {
    Timestamp, collection, doc, where, query, getDocs, getDoc, setDoc, updateDoc, deleteDoc, addDoc, writeBatch, runTransaction,
    getDocFromCache: getDoc, getDocsFromCache: getDocs,
    orderBy: () => ({ kind: 'orderBy' }), limit: () => ({ kind: 'limit' }), documentId: () => '__name__',
    serverTimestamp: () => Timestamp.fromDate(new Date()),
    increment: (n: number) => ({ [INC]: n }), deleteField: () => ({ [DEL]: true }),
    arrayUnion: (...v: unknown[]) => ({ [UNION]: v }), arrayRemove: (...v: unknown[]) => ({ [REMOVE]: v }),
    onSnapshot: () => () => {},
  }
  return { store, fs }
})

vi.mock('firebase/firestore', () => fake.fs)
vi.mock('./firebase', () => ({ db: {}, auth: { currentUser: { uid: 'U' } } }))
vi.mock('./writes', () => ({
  addDoc: fake.fs.addDoc, updateDoc: fake.fs.updateDoc, deleteDoc: fake.fs.deleteDoc, setDoc: fake.fs.setDoc,
  writeBatch: fake.fs.writeBatch, runTransaction: fake.fs.runTransaction,
}))
vi.mock('./sync', () => ({
  readSynced: (_n: string, _k: unknown, q: unknown) => fake.fs.getDocs(q),
  readSyncedDoc: (_n: string, _k: unknown, r: unknown) => fake.fs.getDoc(r),
  listenSynced: () => () => {}, listenSyncedDoc: () => () => {},
}))

import * as api from './firestore'
import * as rec from './fixedRecipient'

// ── the ledger: what each account should hold according to the records ─────────────────────────────────────────
const OPENING: Record<string, number> = { DAV: 500_000, NEQ: 40_000 }
const rows = (c: string) => [...fake.store.entries()].filter(([p]) => p.startsWith(`${c}/`)).map(([, d]) => d)
function expected(): Record<string, number> {
  const out = { ...OPENING }
  const add = (id: unknown, n: number) => { if (typeof id === 'string' && id in out) out[id] += n }
  for (const e of rows('expenses')) add(e.accountId, -e.amount)
  // a payment crossed with a debt only took its cash part out of the account
  for (const p of rows('fixedExpensePayments')) add(p.accountId, -(p.paidAmount - (p.crossed?.amount ?? 0)))
  for (const i of rows('incomes')) add(i.accountId, i.amount)
  for (const t of rows('accountTransfers')) { add(t.fromId, -t.amount); add(t.toId, t.amount) }
  for (const a of rows('householdDebts')) if (a.tipo === 'Abono' && a.registeredBy === 'U') add(a.accountId, -a.amount)
  for (const j of rows('accountAdjustments')) add(j.accountId, j.difference)
  return out
}
const stored = () => Object.fromEntries(Object.keys(OPENING).map((id) => [id, fake.store.get(`accounts/${id}`)!.balance]))
const balanced = (step: string) => expect(stored(), step).toEqual(expected())

const HH = 'H1'
beforeEach(() => {
  fake.store.clear()
  for (const [id, balance] of Object.entries(OPENING)) fake.store.set(`accounts/${id}`, { userId: 'U', name: id, balance })
  fake.store.set(`households/${HH}`, { members: ['U', 'A'], memberNames: { U: 'Carlos', A: 'Ale' }, guestIds: [], createdBy: 'U' })
  fake.store.set('fixedExpenses/F1', { userId: 'U', concept: 'Arriendo', amount: 450_000 })
})

const day = (d: number) => new Date(2026, 11, d, 12)
const lastId = (c: string) => [...fake.store.keys()].filter((p) => p.startsWith(`${c}/`)).pop()!.split('/')[1]

describe('every movement keeps the account balance equal to its records', () => {
  it('additional spends: add, change amount, change account, remove account, delete', async () => {
    await api.addExpense({ userId: 'U', description: 'Cine', amount: 35_200, category: 'ocio', date: day(18), type: 'variable', isRecurring: false, tracked: true, accountId: 'DAV' } as any)
    balanced('add')
    const id = lastId('expenses')
    await api.updateExpense(id, { description: 'Cine', amount: 40_000, category: 'ocio', date: day(18), accountId: 'DAV' }, { amount: 35_200, accountId: 'DAV' })
    balanced('amount')
    await api.updateExpense(id, { description: 'Cine', amount: 40_000, category: 'ocio', date: day(18), accountId: 'NEQ' }, { amount: 40_000, accountId: 'DAV' })
    balanced('account')
    await api.updateExpense(id, { description: 'Cine', amount: 40_000, category: 'ocio', date: day(18) }, { amount: 40_000, accountId: 'NEQ' })
    balanced('no account')
    await api.updateExpense(id, { description: 'Cine', amount: 12_000, category: 'ocio', date: day(18), accountId: 'DAV' }, { amount: 40_000 })
    balanced('account again')
    await api.deleteExpense(id)
    balanced('delete')
    expect(stored()).toEqual(OPENING)
  })

  it('fixed payments: one, several, edited, deleted with refund, and automatic debits stored twice', async () => {
    await api.addFixedExpensePayment({ fixedExpenseId: 'F1', userId: 'U', concept: 'Arriendo', paidAmount: 450_000, month: '2026-12', paymentDate: day(18), notes: '', accountId: 'DAV' } as any)
    balanced('add')
    const id = lastId('fixedExpensePayments')
    await api.updateFixedExpensePayment(id, { paidAmount: 400_000, paymentDate: day(18), accountId: 'NEQ' } as any, { paidAmount: 450_000, accountId: 'DAV' } as any)
    balanced('edit')
    await api.deleteFixedExpensePayment(id, { accountId: 'NEQ', amount: 400_000 })
    balanced('delete')
    await api.addFixedExpensePayments([
      { fixedExpenseId: 'F1', userId: 'U', concept: 'A', paidAmount: 10_000, month: '2026-11', paymentDate: day(1), notes: '', accountId: 'DAV' } as any,
      { fixedExpenseId: 'F1', userId: 'U', concept: 'A', paidAmount: 20_000, month: '2026-10', paymentDate: day(1), notes: '', accountId: 'NEQ' } as any,
    ])
    balanced('several')
    const auto = [{ fixedExpenseId: 'F2', userId: 'U', concept: 'Plan', paidAmount: 48_000, month: '2026-12', paymentDate: day(14), notes: '', accountId: 'DAV' }] as any
    await api.materializeAutoPayments(auto)
    await api.materializeAutoPayments(auto)
    balanced('auto twice')
    expect(rows('fixedExpensePayments').filter((p) => p.auto)).toHaveLength(1)
  })

  it('incomes: extra, salary paid ahead of time, cash, deleted', async () => {
    await api.addIncome({ userId: 'U', concept: 'Prima', amount: 1_562_632, month: '2026-12', date: day(18), kind: 'extra', accountId: 'DAV' } as any)
    await api.addIncome({ userId: 'U', concept: 'Sueldo', amount: 2_812_136, month: '2026-12', date: day(29), payDate: day(31), kind: 'salary', accountId: 'DAV' } as any)
    await api.addIncome({ userId: 'U', concept: 'Efectivo', amount: 50_000, month: '2026-12', date: day(19), kind: 'extra' } as any)
    balanced('adds')
    await api.deleteIncome(lastId('incomes'))
    await api.deleteIncome(lastId('incomes'))
    balanced('deletes')
  })

  it('incomes corrected: amount, account, to no account and back, salary keeps its month', async () => {
    await api.addIncome({ userId: 'U', concept: 'Prima', amount: 1_000_000, month: '2026-12', date: day(18), kind: 'extra', accountId: 'DAV' } as any)
    const id = lastId('incomes')
    await api.updateIncome(id, { concept: 'Prima navidad', amount: 1_200_000, date: day(19), accountId: 'DAV' })
    balanced('amount')
    await api.updateIncome(id, { amount: 1_200_000, date: day(19), accountId: 'NEQ' })
    balanced('account')
    await api.updateIncome(id, { amount: 900_000, date: day(19), accountId: null })
    balanced('to cash')
    await api.updateIncome(id, { amount: 950_000, date: day(19), accountId: 'DAV' })
    balanced('back to an account')
    expect(fake.store.get(`incomes/${id}`)).toMatchObject({ concept: 'Prima navidad', amount: 950_000, accountId: 'DAV' })
    await api.addIncome({ userId: 'U', concept: 'Sueldo', amount: 2_812_136, month: '2026-12', date: day(29), payDate: day(31), kind: 'salary', accountId: 'DAV' } as any)
    const sal = lastId('incomes')
    await api.updateIncome(sal, { concept: 'Otro', amount: 2_900_000, date: day(30), accountId: 'DAV' })
    balanced('salary')
    expect(fake.store.get(`incomes/${sal}`)).toMatchObject({ concept: 'Sueldo', month: '2026-12', amount: 2_900_000 })
  })

  it('transfers between accounts', async () => {
    await api.transferBetweenAccounts({ userId: 'U', fromId: 'DAV', toId: 'NEQ', amount: 100_000, date: day(20), note: '' } as any)
    balanced('transfer')
    expect(stored()).toEqual({ DAV: 400_000, NEQ: 140_000 })
  })

  it('group abonos: one, split over several debts, deleted', async () => {
    await api.addHouseholdDebt({ householdId: HH, concept: 'Abono', tipo: 'Abono', amount: 58_020, debtor: 'U', creditor: 'A', accountId: 'DAV', registeredBy: 'U', date: day(20), category: 'otros_hogar', estado: '', saldaId: null, notas: '', cruzado: false } as any)
    balanced('abono')
    await api.addHouseholdDebtsBatch([
      { householdId: HH, concept: 'a', tipo: 'Abono', amount: 10_000, debtor: 'U', creditor: 'A', accountId: 'NEQ', registeredBy: 'U', date: day(21), paymentId: 'P', category: 'x', estado: '', saldaId: null, notas: '', cruzado: false } as any,
      { householdId: HH, concept: 'b', tipo: 'Abono', amount: 5_000, debtor: 'U', creditor: 'A', accountId: 'NEQ', registeredBy: 'U', date: day(21), paymentId: 'P', category: 'x', estado: '', saldaId: null, notas: '', cruzado: false } as any,
    ])
    balanced('batch')
    const ids = [...fake.store.entries()].filter(([p, d]) => p.startsWith('householdDebts/') && d.paymentId === 'P').map(([p]) => p.split('/')[1])
    await api.deleteHouseholdPayment(ids, HH)
    balanced('delete payment')
    const first = [...fake.store.entries()].find(([p, d]) => p.startsWith('householdDebts/') && d.tipo === 'Abono')![0].split('/')[1]
    await api.deleteHouseholdDebt(first)
    balanced('delete abono')
    expect(stored()).toEqual(OPENING)
  })

  it('group abonos paid TO me: income in, corrected (date, account, amount), deleted — and mine corrected too', async () => {
    const abono = (over: Record<string, unknown>) => ({ householdId: HH, concept: 'Abono: Funerario', tipo: 'Abono', debtor: 'A', creditor: 'U', accountId: null, registeredBy: 'U', date: day(23), paymentId: 'R', category: 'otro', estado: '', saldaId: null, notas: '', cruzado: false, receivedByMe: true, ...over }) as any
    await api.addHouseholdDebtsBatch([abono({ amount: 20_880 }), abono({ amount: 20_500 })], { userId: 'U', fromName: 'Ale', accountId: 'DAV' })
    balanced('received')
    expect(stored().DAV).toBe(OPENING.DAV + 41_380)
    expect(rows('incomes')).toHaveLength(1)
    const ids = () => [...fake.store.entries()].filter(([p, d]) => p.startsWith('householdDebts/') && d.paymentId === 'R').map(([p]) => p.split('/')[1])
    await api.editHouseholdPayment(ids(), { date: day(20), notas: 'transferencia', accountId: 'NEQ' })
    balanced('moved to another account and date')
    expect(rows('incomes')[0].accountId).toBe('NEQ')
    expect(rows('incomes')[0].month).toBe('2026-12')
    await api.replaceHouseholdPayment(ids(), [abono({ amount: 30_000, receivedByMe: true })], { userId: 'U', fromName: 'Ale', accountId: 'NEQ' })
    balanced('another amount')
    expect(stored().NEQ).toBe(OPENING.NEQ + 30_000)
    expect(rows('incomes')).toHaveLength(1)
    await api.deleteHouseholdPayment(ids(), HH)
    balanced('deleted')
    expect(rows('incomes')).toHaveLength(0)
    expect(stored()).toEqual(OPENING)

    // my own payment: corrected to another account, then to another amount
    await api.addHouseholdDebtsBatch([abono({ debtor: 'U', creditor: 'A', accountId: 'DAV', amount: 15_000, paymentId: 'M', receivedByMe: false })])
    const mine = () => [...fake.store.entries()].filter(([p, d]) => p.startsWith('householdDebts/') && d.paymentId === 'M').map(([p]) => p.split('/')[1])
    await api.editHouseholdPayment(mine(), { date: day(22), notas: '', accountId: 'NEQ' })
    balanced('mine to another account')
    await api.replaceHouseholdPayment(mine(), [abono({ debtor: 'U', creditor: 'A', accountId: 'DAV', amount: 9_000, paymentId: 'M', receivedByMe: false })])
    balanced('mine another amount')
    expect(stored()).toEqual({ DAV: OPENING.DAV - 9_000, NEQ: OPENING.NEQ })
  })

  it('group expenses: paid by me from an account, corrected to another account, then deleted', async () => {
    const base = {
      householdId: HH, description: 'Compras temu', amount: 115_398, category: 'otros_hogar', date: day(21), splitMode: 'equal' as const,
      shareInputs: [{ memberId: 'U' }, { memberId: 'A' }], payers: [{ memberId: 'U', amount: 115_398 }], dueDate: null, notes: '', registeredBy: 'U',
    }
    const { id: first } = await api.createHouseholdExpense({ ...base, registeredByAccountId: null } as any)
    balanced('no account')
    // the correction the group screen does: the new one is saved, then the old one goes away keeping its payments
    const { id: second } = await api.createHouseholdExpense({ ...base, registeredByAccountId: 'DAV' } as any)
    await api.deleteHouseholdExpense(first, HH, { keepPayments: true })
    balanced('corrected to DAV')
    expect(rows('expenses').filter((e) => e.householdExpenseId)).toHaveLength(1)
    expect(await api.myContributionAccount(second)).toBe('DAV')
    const { id: third } = await api.createHouseholdExpense({ ...base, registeredByAccountId: 'NEQ' } as any)
    await api.deleteHouseholdExpense(second, HH, { keepPayments: true })
    balanced('corrected to NEQ')
    await api.deleteHouseholdExpense(third, HH)
    balanced('deleted')
    expect(stored()).toEqual(OPENING)
  })

  it('group expense paid by someone else: confirming my part moves my account once', async () => {
    fake.store.set('householdExpenses/E1', {
      householdId: HH, description: 'Gasolina', amount: 76_000, category: 'x', date: fake.fs.Timestamp.fromDate(day(18)),
      contributions: [{ memberId: 'U', amount: 38_000, status: 'pending', edges: [] }], pendingContributors: ['U'], registeredBy: 'A',
    })
    await api.confirmExpenseContribution('E1', 'U', 'DAV')
    balanced('confirmed')
    await expect(api.confirmExpenseContribution('E1', 'U', 'DAV')).rejects.toThrow()
    balanced('second confirm refused')
  })

  it('movements confirmed from Telegram: occasional, income, fixed — each only once', async () => {
    const pm = (id: string, extra: Record<string, unknown>) => {
      fake.store.set(`pendingMovements/${id}`, { userId: 'U', status: 'pending', ...extra })
      return { id, userId: 'U', date: day(20), concept: 'x', ...extra } as any
    }
    const occ = pm('P1', { kind: 'occasional', amount: 12_300, accountId: 'DAV' })
    await api.confirmPendingMovement(occ)
    await expect(api.confirmPendingMovement(occ)).rejects.toThrow()
    await api.confirmPendingMovement(pm('P2', { kind: 'income', amount: 1_000, accountId: 'NEQ' }))
    await api.confirmPendingMovement(pm('P3', { kind: 'fixed', amount: 400_000, accountId: 'DAV', fixedExpenseId: 'F1', occMonth: '2026-12' }), 'NEQ')
    balanced('confirmed')
    expect(stored().NEQ).toBe(40_000 + 1_000 - 400_000)
  })

  it('descuadres: match the bank, keep the cause, and undo cleanly', async () => {
    await api.addExpense({ userId: 'U', description: 'g', amount: 100_000, category: 'otro', date: day(18), type: 'variable', isRecurring: false, tracked: true, accountId: 'DAV' } as any)
    const { difference } = await api.addAccountAdjustment({ userId: 'U', accountId: 'DAV', appBalance: 400_000, bankBalance: 382_387, date: day(30), cause: 'bank_fee', note: ' 4x1000 ' })
    expect(difference).toBe(-17_613)
    balanced('down')
    expect(stored().DAV).toBe(382_387)
    expect(rows('accountAdjustments')[0]).toMatchObject({ cause: 'bank_fee', note: '4x1000', appBalance: 400_000, bankBalance: 382_387 })
    await api.addAccountAdjustment({ userId: 'U', accountId: 'NEQ', appBalance: 40_000, bankBalance: 40_000, date: day(30), cause: 'unknown', note: '' })
    balanced('already matched')
    await api.addAccountAdjustment({ userId: 'U', accountId: 'NEQ', appBalance: 40_000, bankBalance: 41_500, date: day(30), cause: 'unrecorded', note: '' })
    balanced('up')
    for (const id of [...fake.store.keys()].filter((p) => p.startsWith('accountAdjustments/')).map((p) => p.split('/')[1])) await api.deleteAccountAdjustment(id)
    balanced('undone')
    expect(stored()).toEqual({ DAV: 400_000, NEQ: 40_000 })
  })

  describe('a fixed expense meant for a family member, crossed with what they owe', () => {
    const HHS = [{ id: HH, name: 'Apto', members: ['U', 'A'] }]
    const FE = { id: 'AP', userId: 'U', concept: 'Aporte apartamento', active: true, recipient: { uid: 'A', name: 'Ale', familyId: 'FAM', from: '2026-12' } }
    const owed = async () => (await rec.crossOptions('U', 'A', HHS))[0]?.owed ?? 0
    const payment = () => rows('fixedExpensePayments').find((p) => p.fixedExpenseId === 'AP')
    const paymentId = () => [...fake.store.entries()].find(([k, v]) => k.startsWith('fixedExpensePayments/') && v.fixedExpenseId === 'AP')![0].split('/')[1]
    const pendingFor = (uid: string) => rows('pendingMovements').filter((p) => p.userId === uid)
    beforeEach(() => {
      fake.store.set('families/FAM', { name: 'Familia', members: ['U', 'A'], admins: ['U'], memberNames: { U: 'Carlos', A: 'Ale' } })
      fake.store.set('fixedExpenses/AP', (({ id: _id, ...data }) => data)(FE))
      // Ale's part of Agora Living: she owes it to Carlos
      fake.store.set('householdDebts/AG', { householdId: HH, concept: 'Agora Living', tipo: 'Deuda', amount: 523_425, debtor: 'A', creditor: 'U', estado: '', saldaId: null, cruzado: false, crossedAmount: 0, registeredBy: 'U', date: day(2) })
    })

    it('crossing all of it moves no money, lowers the debt, and sends no income', async () => {
      expect(await owed()).toBe(523_425)
      await rec.payFixedByCrossing({ fe: FE, month: '2026-12', amount: 500_000, paymentDate: day(2), cross: { householdId: HH, householdName: 'Apto', amount: 500_000 }, me: 'U', myName: 'Carlos' })
      balanced('crossed')
      expect(stored()).toEqual(OPENING)
      expect(await owed()).toBe(23_425)
      await rec.syncFixedRecipients('U')
      expect(pendingFor('A')).toHaveLength(0)
      expect(rows('notifications').some((n) => n.userId === 'A')).toBe(true)
    })

    it('disagreeing undoes it: the debt is back and the month is owed again', async () => {
      await rec.payFixedByCrossing({ fe: FE, month: '2026-12', amount: 500_000, paymentDate: day(2), cross: { householdId: HH, householdName: 'Apto', amount: 500_000 }, me: 'U', myName: 'Carlos' })
      const abono = rows('householdDebts').find((d) => d.crossFixed)!
      const abonoId = payment()!.crossed.abonoId
      await rec.disputeCross({ id: abonoId, amount: abono.amount, householdId: HH, crossFixed: abono.crossFixed }, 'A', 'Ale', 'no es ese monto')
      expect(await owed()).toBe(523_425)
      await rec.syncFixedCrosses('U')
      expect(payment()).toBeUndefined()
      balanced('undone')
      expect(rows('notifications').find((n) => n.userId === 'U')?.body).toContain('no es ese monto')
    })

    it('a partial crossing takes the rest from the account and sends only that to the recipient, once', async () => {
      await rec.payFixedByCrossing({ fe: FE, month: '2026-12', amount: 500_000, paymentDate: day(2), cross: { householdId: HH, householdName: 'Apto', amount: 300_000 }, accountId: 'DAV', me: 'U', myName: 'Carlos' })
      balanced('partial')
      expect(stored().DAV).toBe(300_000)
      expect(await owed()).toBe(223_425)
      await rec.syncFixedRecipients('U')
      await rec.syncFixedRecipients('U')
      expect(pendingFor('A')).toEqual([expect.objectContaining({ amount: 200_000, kind: 'income', source: 'family', fromUid: 'U', status: 'pending' })])
      expect(payment()!.toFamily).toMatchObject({ uid: 'A', amount: 200_000 })

      // disagreeing keeps what really was paid in money, as a payment of that amount
      const abonoId = payment()!.crossed.abonoId
      const abono = fake.store.get(`householdDebts/${abonoId}`)!
      await rec.disputeCross({ id: abonoId, amount: abono.amount, householdId: HH, crossFixed: abono.crossFixed }, 'A', 'Ale', '')
      await rec.syncFixedCrosses('U')
      expect(payment()).toMatchObject({ paidAmount: 200_000 })
      expect(payment()!.crossed).toBeUndefined()
      balanced('partial undone')
      await rec.syncFixedRecipients('U')
      expect(pendingFor('A')).toHaveLength(1)
    })

    it('deleting the payment gives back the cash part, undoes the crossing and withdraws the income', async () => {
      await rec.payFixedByCrossing({ fe: FE, month: '2026-12', amount: 500_000, paymentDate: day(2), cross: { householdId: HH, householdName: 'Apto', amount: 300_000 }, accountId: 'DAV', me: 'U', myName: 'Carlos' })
      await rec.syncFixedRecipients('U')
      const p = { id: paymentId(), ...payment() }
      await rec.deleteRecipientPayment(p, 'DAV', 'Carlos', 'Aporte apartamento')
      balanced('deleted')
      expect(stored()).toEqual(OPENING)
      expect(await owed()).toBe(523_425)
      expect(pendingFor('A')).toHaveLength(0)
    })

    it('a plain payment of it reaches the recipient, and a corrected amount replaces what was still waiting', async () => {
      await api.addFixedExpensePayment({ fixedExpenseId: 'AP', userId: 'U', concept: 'Aporte apartamento', paidAmount: 500_000, month: '2026-12', paymentDate: day(2), notes: '', accountId: 'DAV' } as any)
      await rec.syncFixedRecipients('U')
      expect(pendingFor('A')).toEqual([expect.objectContaining({ amount: 500_000 })])
      const id = paymentId()
      await api.updateFixedExpensePayment(id, { paidAmount: 450_000, paymentDate: day(2), accountId: 'DAV' }, { paidAmount: 500_000, accountId: 'DAV' })
      balanced('edited')
      await rec.syncFixedRecipients('U')
      expect(pendingFor('A')).toEqual([expect.objectContaining({ amount: 450_000 })])
    })
  })

  it('a long mixed sequence ends exactly where its records say', async () => {
    await api.addIncome({ userId: 'U', concept: 'Prima', amount: 1_562_632, month: '2026-12', date: day(18), kind: 'extra', accountId: 'DAV' } as any)
    await api.addFixedExpensePayment({ fixedExpenseId: 'F1', userId: 'U', concept: 'Arriendo', paidAmount: 450_000, month: '2026-12', paymentDate: day(18), notes: '', accountId: 'DAV' } as any)
    for (const [d, n] of [[18, 4_200], [19, 335_750], [20, 64_300], [22, 16_000], [24, 180_000]] as const) {
      await api.addExpense({ userId: 'U', description: 'g', amount: n, category: 'otro', date: day(d), type: 'variable', isRecurring: false, tracked: true, accountId: 'DAV' } as any)
    }
    await api.transferBetweenAccounts({ userId: 'U', fromId: 'DAV', toId: 'NEQ', amount: 30_000, date: day(25), note: '' } as any)
    await api.addHouseholdDebt({ householdId: HH, concept: 'Abono', tipo: 'Abono', amount: 58_020, debtor: 'U', creditor: 'A', accountId: 'DAV', registeredBy: 'U', date: day(20), category: 'x', estado: '', saldaId: null, notas: '', cruzado: false } as any)
    const id = lastId('expenses')
    await api.updateExpense(id, { description: 'g', amount: 18_000, category: 'otro', date: day(24), accountId: 'NEQ' }, { amount: 180_000, accountId: 'DAV' })
    balanced('end')
  })
})
