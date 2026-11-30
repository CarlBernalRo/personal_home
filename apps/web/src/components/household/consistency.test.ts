import { describe, expect, it } from 'vitest'
import { householdBalances, householdDebtsWithCredit } from '@/shared'
import { buildHouseholdReport } from './report'
import { householdStanding } from './standing'
import { householdMovements } from './movements'
import { householdPaths } from './paths'

/**
 * The same household read by every screen that shows it: the Hogar cards and report, the paths, the book of movements,
 * and what Home and Mi dinero get (householdStanding). They must all say the same figures.
 */
const d = (day: number) => new Date(2026, 10, day)
const household = { id: 'h1', name: 'Carlos y Ale', members: ['carlos', 'ale'], guestIds: [], memberNames: { carlos: 'Carlos', ale: 'Ale' } }
const nameOf = (u?: string | null) => (u === 'carlos' ? 'Carlos' : 'Ale')
const expenses = [
  { id: 'e1', description: 'Mortal Kombat 11', amount: 200, date: d(1), contributions: [{ memberId: 'ale', amount: 200, status: 'confirmed' }] },
  { id: 'e2', description: 'Desayuno jumbo', amount: 60, date: d(2), contributions: [{ memberId: 'carlos', amount: 60, status: 'confirmed' }] },
  { id: 'e3', description: 'Buzos de navidad', amount: 160, date: d(5), contributions: [{ memberId: 'carlos', amount: 160, status: 'confirmed' }] },
]
const raw = [
  { id: 'mk', tipo: 'Deuda', debtor: 'carlos', creditor: 'ale', amount: 140, crossedAmount: 30, expenseId: 'e1', concept: 'Mortal Kombat 11', date: d(1) },
  { id: 'br', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 30, crossedAmount: 30, cruzado: true, expenseId: 'e2', concept: 'Desayuno jumbo', date: d(2) },
  { id: 'bz', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 80, crossedAmount: 0, expenseId: 'e3', concept: 'Buzos de navidad', date: d(5) },
  // Ale pays part of the sweaters
  { id: 'p1', tipo: 'Abono', debtor: 'ale', creditor: 'carlos', amount: 50, saldaId: 'bz', date: d(6) },
]
const crossings = [{ id: 'x1', debt1Id: 'br', debt2Id: 'mk', amount: 30, initiatedBy: 'ale', createdAt: d(3) }]

describe('every screen says the same about a household', () => {
  const members = household.members
  const debts = householdDebtsWithCredit(raw, members)
  const report = buildHouseholdReport({ name: household.name, members, guestIds: [], nameOf, expenses, debts })
  const engine = householdBalances(raw, members)
  const owes = (from: string, to: string) => engine.pairs.find((p) => p.from === from && p.to === to)?.amount ?? 0

  it('the engine keeps each direction apart: Carlos owes Ale 110, Ale owes Carlos 30', () => {
    expect(owes('carlos', 'ale')).toBe(110)
    expect(owes('ale', 'carlos')).toBe(30)
  })

  it('Home and Mi dinero (householdStanding) say the same as the Hogar card', () => {
    for (const uid of members) {
      const st = householdStanding(household, expenses, raw, uid)
      const card = report.people.find((p) => p.uid === uid)!
      expect(st.owes).toBe(card.pays.reduce((t, l) => t + l.amount, 0))
      expect(st.owedToMe).toBe(card.receives.reduce((t, l) => t + l.amount, 0))
    }
    const carlos = householdStanding(household, expenses, raw, 'carlos')
    expect([carlos.owes, carlos.owedToMe]).toEqual([110, 30])
    // the debts Mi dinero lists one by one add up to what is owed
    expect(carlos.lines.reduce((t, l) => t + l.remaining, 0)).toBe(110)
    expect(carlos.receivables).toEqual([{ householdId: 'h1', from: 'ale', name: 'Ale', amount: 30 }])
  })

  it('the book of movements ends where the cards are', () => {
    const book = householdMovements({ expenses, debts, crossings, members, nameOf })
    const last = book[0].after[0]
    const byDir = (from: string) => (last.a === from ? last.aOwes : last.bOwes)
    expect([byDir('carlos'), byDir('ale')]).toEqual([110, 30])
  })

  it('the paths start from the same figures, and crossing leaves exactly the difference', () => {
    const paths = householdPaths({ report, me: 'carlos', isGuest: () => false, nameOf: (u) => nameOf(u), members })
    const cross = paths.find((p) => p.kind === 'cross-pair')!
    expect(cross.amount).toBe(30)
    expect(cross.after).toEqual([{ from: 'carlos', fromName: 'Carlos', to: 'ale', toName: 'Ale', amount: 80 }])
    expect(paths.find((p) => p.kind === 'pay')?.amount).toBe(110)
  })
})
