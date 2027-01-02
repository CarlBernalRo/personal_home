import { describe, expect, it } from 'vitest'
import { householdBalances } from '@/shared'
import { householdMovements } from './movements'

const d = (day: number) => new Date(2026, 10, day)
const members = ['carlos', 'ale']
const nameOf = (u?: string | null) => (u === 'carlos' ? 'Carlos' : 'Ale')

// The real case: Mortal Kombat 11 (Ale paid, Carlos owes 70% = 140), breakfast (Carlos paid, half each = 30) crossed,
// and the sweaters (Carlos paid, half each = 80)
const expenses = [
  { id: 'e1', description: 'Mortal Kombat 11', amount: 200, date: d(1), contributions: [{ memberId: 'ale', amount: 200, status: 'confirmed' }] },
  { id: 'e2', description: 'Desayuno jumbo', amount: 60, date: d(2), contributions: [{ memberId: 'carlos', amount: 60, status: 'confirmed' }] },
  { id: 'e3', description: 'Buzos de navidad', amount: 160, date: d(5), contributions: [{ memberId: 'carlos', amount: 160, status: 'confirmed' }] },
]
const debts = [
  { id: 'mk', tipo: 'Deuda', debtor: 'carlos', creditor: 'ale', amount: 140, crossedAmount: 30, expenseId: 'e1', concept: 'Mortal Kombat 11', date: d(1) },
  { id: 'br', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 30, crossedAmount: 30, cruzado: true, expenseId: 'e2', concept: 'Desayuno jumbo', date: d(2) },
  { id: 'bz', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 80, crossedAmount: 0, expenseId: 'e3', concept: 'Buzos de navidad', date: d(5) },
]
const crossings = [{ id: 'x1', debt1Id: 'br', debt2Id: 'mk', amount: 30, initiatedBy: 'ale', createdAt: d(3) }]

describe('the household book', () => {
  const book = householdMovements({ expenses, debts, crossings, members, nameOf })

  it('lists every movement, newest first', () => {
    expect(book.map((m) => [m.kind, m.title])).toEqual([
      ['expense', 'Buzos de navidad'],
      ['cross', 'Cruce'],
      ['expense', 'Desayuno jumbo'],
      ['expense', 'Mortal Kombat 11'],
    ])
  })

  it('says, after each one, what each still owes the other (never set off unless crossed)', () => {
    const after = (i: number) => { const s = book[i].after[0]; return s.a === 'ale' ? [s.aOwes, s.bOwes] : [s.bOwes, s.aOwes] } // [Ale owes, Carlos owes]
    expect(after(3)).toEqual([0, 140]) // Mortal Kombat
    expect(after(2)).toEqual([30, 140]) // breakfast: both ways, nothing set off
    expect(after(1)).toEqual([0, 110]) // the crossing they chose
    expect(after(0)).toEqual([80, 110]) // the sweaters stay apart
  })

  it('ends exactly where the household engine says', () => {
    const b = householdBalances(debts as any[], members)
    const last = book[0].after[0]
    const engine = (from: string, to: string) => b.pairs.find((p) => p.from === from && p.to === to)?.amount ?? 0
    expect(last.a === 'ale' ? last.aOwes : last.bOwes).toBe(engine('ale', 'carlos'))
    expect(last.a === 'ale' ? last.bOwes : last.aOwes).toBe(engine('carlos', 'ale'))
  })

  it('counts a payment and what is paid beyond the debt', () => {
    const paid = householdMovements({ expenses, debts: [...debts, { id: 'p1', tipo: 'Abono', debtor: 'ale', creditor: 'carlos', amount: 100, saldaId: 'bz', date: d(6) }], crossings, members, nameOf })
    expect(paid[0]).toMatchObject({ kind: 'payment', title: 'Pago: Buzos de navidad', amount: 100, from: 'ale', to: 'carlos' })
    const s = paid[0].after[0]
    // Ale paid 100 on a debt of 80: the 20 over is owed back to her, on top of what Carlos already owed
    expect(s.a === 'ale' ? [s.aOwes, s.bOwes] : [s.bOwes, s.aOwes]).toEqual([0, 130])
  })

  it('names a fixed expense crossed against a debt, and an untied payment by its own concept', () => {
    const crossed = { id: 'c1', tipo: 'Abono', debtor: 'ale', creditor: 'carlos', amount: 50, saldaId: null, date: d(7), concept: 'Cruce: Aporte apartamento · ene 2027', crossFixed: { paymentId: 'fp', fixedExpenseId: 'AP', concept: 'Aporte apartamento', month: '2027-01', ownerId: 'carlos', ownerName: 'Carlos' } }
    const untied = { id: 'u1', tipo: 'Abono', debtor: 'carlos', creditor: 'ale', amount: 10, saldaId: null, date: d(8), concept: 'Abono: Funerario' }
    const plain = { id: 'u2', tipo: 'Abono', debtor: 'carlos', creditor: 'ale', amount: 5, saldaId: null, date: d(9), concept: 'Abono' }
    const book2 = householdMovements({ expenses, debts: [...debts, crossed, untied, plain], crossings, members, nameOf })
    expect(book2.find((m) => m.id.startsWith('p:c1'))).toMatchObject({ kind: 'payment', title: 'Cruzado con Aporte apartamento · ene 2027', fixedCross: { concept: 'Aporte apartamento', month: 'ene 2027' } })
    expect(book2.find((m) => m.id.startsWith('p:c1'))!.lines[0].concept).toBe('cruzado con Aporte apartamento (no se movió plata)')
    expect(book2.find((m) => m.id.startsWith('p:u1'))!.title).toBe('Abono: Funerario')
    expect(book2.find((m) => m.id.startsWith('p:u2'))!.title).toBe('Pago general')
  })
})

import { openDebtGroups } from './movements'

describe('open debts by direction', () => {
  it('lists only what is still owed, per direction, with where each debt comes from', () => {
    const g = openDebtGroups({ expenses, debts, members })
    expect(g.map((x) => [x.from, x.to, x.total])).toEqual([['carlos', 'ale', 110], ['ale', 'carlos', 80]])
    expect(g[0].items[0]).toMatchObject({ title: 'Mortal Kombat 11', owed: 110, original: 140, origin: 'expense', movementId: 'e:e1' })
    expect(g[1].items.map((i) => i.title)).toEqual(['Buzos de navidad'])
  })
})
