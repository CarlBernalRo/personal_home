import { describe, expect, it } from 'vitest'
import { ownPaidAmount } from './fixedExpenses'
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
