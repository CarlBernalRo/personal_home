import { describe, expect, it } from 'vitest'
import { moveImpact } from './moveImpact'

const d = (m: number, day: number) => new Date(2026, m - 1, day)
// pay periods start on the 30th
const periods = [{ start: d(11, 30), end: d(12, 30) }, { start: d(12, 30), end: d(13, 30) }]
// a bill on the 5th of every month, December's one being moved to `to`
const bill = (to: Date) => (month: string, changed: boolean) => {
  const [y, m] = month.split('-').map(Number)
  const own = new Date(y, m - 1, 5)
  const list = changed && month === '2026-12' ? [] : [{ date: own, amount: 100 }]
  if (changed && to.getMonth() === m - 1 && to.getFullYear() === y) list.push({ date: to, amount: 100 })
  return list
}

describe('impact of moving a date', () => {
  it('a move within the month is confirmed too, without talking about salaries', () => {
    const r = moveImpact({ from: d(12, 5), to: d(12, 20), datesIn: bill(d(12, 20)), periods })!
    expect(r.months.map((m) => [m.month, m.changed])).toEqual([['2026-12', true], ['2027-01', false], ['2027-02', false], ['2027-03', false]])
    expect(r.periods).toBeUndefined()
  })

  it('nothing to confirm when nothing moves', () => {
    expect(moveImpact({ from: d(12, 5), to: d(12, 5), datesIn: bill(d(12, 5)), periods })).toBeNull()
  })

  it('to the next month: one month loses it, the other gets two, and the one after stays', () => {
    const r = moveImpact({ from: d(12, 5), to: d(13, 20), datesIn: bill(d(13, 20)), periods })!
    expect(r.months.map((m) => [m.month, m.before.length, m.after.length, m.changed])).toEqual([
      ['2026-12', 1, 0, true], ['2027-01', 1, 2, true], ['2027-02', 1, 1, false], ['2027-03', 1, 1, false],
    ])
    expect(r.periods?.to.start).toEqual(d(12, 30))
  })

  it('the same month but paid by another salary', () => {
    expect(moveImpact({ from: d(12, 5), to: d(12, 31), datesIn: bill(d(12, 31)), periods })?.periods).toBeDefined()
  })
})
