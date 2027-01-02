import { describe, expect, it } from 'vitest'
import { cashPaidAmount, ownPaidAmount } from './fixedExpenses'
import { cashOnHand } from './paySchedule'

describe('pago de un fijo hecho por otra persona del grupo', () => {
  it('no sale del dinero del dueño', () => {
    expect(ownPaidAmount({ paidAmount: 1_000_000, userId: 'carlos' })).toBe(1_000_000)
    expect(ownPaidAmount({ paidAmount: 1_000_000, userId: 'carlos', paidBy: 'carlos' })).toBe(1_000_000)
    expect(ownPaidAmount({ paidAmount: 1_000_000, userId: 'carlos', paidBy: 'ale' })).toBe(0)
  })

  it('el dinero en cuenta del dueño no baja', () => {
    const salaries = [{ date: new Date(2026, 11, 1), amount: 3_000_000 }]
    const today = new Date(2026, 11, 10)
    const mine = { paidAmount: 1_000_000, paymentDate: new Date(2026, 11, 5), userId: 'carlos' }
    const hers = { ...mine, paidBy: 'ale' }
    expect(cashOnHand(salaries, [], [mine], today)).toBe(2_000_000)
    expect(cashOnHand(salaries, [], [hers], today)).toBe(3_000_000)
  })
})

describe('pago de un fijo cruzado con una deuda del grupo', () => {
  it('solo sale de la cuenta la parte que no se cruzó', () => {
    const p = { paidAmount: 500_000, userId: 'carlos', crossed: { amount: 300_000 } }
    expect(ownPaidAmount(p)).toBe(500_000)
    expect(cashPaidAmount(p)).toBe(200_000)
    expect(cashPaidAmount({ ...p, crossed: { amount: 500_000 } })).toBe(0)
    expect(cashPaidAmount({ ...p, paidBy: 'ale' })).toBe(0)
  })

  it('el dinero en cuenta baja solo por lo que no se cruzó', () => {
    const salaries = [{ date: new Date(2026, 11, 1), amount: 3_000_000 }]
    const crossed = { paidAmount: 500_000, paymentDate: new Date(2026, 11, 5), userId: 'carlos', crossed: { amount: 500_000 } }
    expect(cashOnHand(salaries, [], [crossed], new Date(2026, 11, 10))).toBe(3_000_000)
  })
})