import { describe, expect, it } from 'vitest'
import { householdDebtsWithCredit } from '@/shared'
import { buildHouseholdReport } from './report'
import { householdPaths, linesAfter, planPairCrossing } from './paths'

const d = (day: number) => new Date(2026, 10, day)
const names: Record<string, string> = { carlos: 'Carlos', ale: 'Ale', pepe: 'Pepe' }
const nameOf = (u?: string | null) => (u ? names[u] ?? u : '?')

// Carlos and Ale: what is left of Mortal Kombat 11 (Carlos owes 110 after crossing the breakfast), and the sweaters (Ale owes 80)
const two = ['carlos', 'ale']
const raw = [
  { id: 'mk', tipo: 'Deuda', debtor: 'carlos', creditor: 'ale', amount: 140, crossedAmount: 30, concept: 'Mortal Kombat 11', date: d(1) },
  { id: 'br', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 30, crossedAmount: 30, cruzado: true, concept: 'Desayuno jumbo', date: d(2) },
  { id: 'bz', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 80, crossedAmount: 0, concept: 'Buzos de navidad', date: d(3) },
]
const report = (rows: any[], members: string[], guests: string[] = []) =>
  buildHouseholdReport({ name: 'Casa', members, guestIds: guests, nameOf, expenses: [], debts: householdDebtsWithCredit(rows, members) })

describe('caminos: the ways to settle from where things stand', () => {
  it('offers Carlos to cross with Ale (leaving 30 to pay) or to pay Ale everything', () => {
    const r = report(raw, two)
    const paths = householdPaths({ report: r, me: 'carlos', isGuest: () => false, nameOf, members: two })
    expect(paths.map((p) => p.kind)).toEqual(['cross-pair', 'pay'])
    const cross = paths[0]
    expect(cross.title).toBe('Cruzar con Ale')
    expect(cross.amount).toBe(80)
    expect(cross.after).toEqual([{ from: 'carlos', fromName: 'Carlos', to: 'ale', toName: 'Ale', amount: 30 }])
    expect(linesAfter(r, cross).map((l) => [l.fromName, l.toName, l.amount])).toEqual([['Carlos', 'Ale', 30]])
    expect(paths[1]).toMatchObject({ title: 'Pagarle a Ale', amount: 110 })
    expect(linesAfter(r, paths[1]).map((l) => [l.fromName, l.toName, l.amount])).toEqual([['Ale', 'Carlos', 80]])
  })

  it('lays the crossing on the debts, oldest first, without touching what was already crossed', () => {
    const rows = householdDebtsWithCredit(raw, two)
    expect(planPairCrossing(rows, two, 'carlos', 'ale', 80)).toEqual([{ debt1Id: 'mk', debt2PersonId: 'ale', allocations: [{ debtId: 'bz', amount: 80 }] }])
  })

  it('spreads a crossing over several debts on each side', () => {
    const rows = householdDebtsWithCredit([
      { id: 'a1', tipo: 'Deuda', debtor: 'carlos', creditor: 'ale', amount: 50, date: d(1) },
      { id: 'a2', tipo: 'Deuda', debtor: 'carlos', creditor: 'ale', amount: 50, date: d(2) },
      { id: 'b1', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 30, date: d(3) },
      { id: 'b2', tipo: 'Deuda', debtor: 'ale', creditor: 'carlos', amount: 40, date: d(4) },
    ], two)
    expect(planPairCrossing(rows, two, 'carlos', 'ale', 70)).toEqual([
      { debt1Id: 'a1', debt2PersonId: 'ale', allocations: [{ debtId: 'b1', amount: 30 }, { debtId: 'b2', amount: 20 }] },
      { debt1Id: 'a2', debt2PersonId: 'ale', allocations: [{ debtId: 'b2', amount: 20 }] },
    ])
  })

  it('lets anyone register a guest\'s payment, and offers crossing the whole household when it saves payments', () => {
    const three = ['carlos', 'ale', 'pepe']
    const rows = [
      { id: 'x', tipo: 'Deuda', debtor: 'pepe', creditor: 'carlos', amount: 100, date: d(1) },
      { id: 'y', tipo: 'Deuda', debtor: 'carlos', creditor: 'ale', amount: 100, date: d(2) },
    ]
    const r = report(rows, three, ['pepe'])
    const net = buildHouseholdReport({ name: 'Casa', members: three, guestIds: ['pepe'], nameOf, expenses: [], debts: householdDebtsWithCredit(rows, three, { netted: true }), netted: true })
    const paths = householdPaths({ report: r, netReport: net, me: 'carlos', isGuest: (u) => u === 'pepe', nameOf, members: three })
    expect(paths.find((p) => p.id === 'pay:pepe:carlos')?.title).toBe('Registrar que Pepe le pagó a ti')
    const whole = paths.find((p) => p.kind === 'cross-household')!
    expect(whole.after.map((l) => [l.fromName, l.toName, l.amount])).toEqual([['Pepe', 'Ale', 100]])
  })

  it('in a household that pays by the plan, the only path is paying one\'s part', () => {
    const r = buildHouseholdReport({ name: 'Casa', members: two, guestIds: [], nameOf, expenses: [], debts: householdDebtsWithCredit(raw, two, { netted: true }), netted: true })
    const paths = householdPaths({ report: r, me: 'carlos', isGuest: () => false, nameOf, members: two })
    expect(paths).toHaveLength(1)
    expect(paths[0]).toMatchObject({ kind: 'plan-pay', amount: 30 })
  })
})
