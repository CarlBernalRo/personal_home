import { describe, expect, it } from 'vitest'
import { NO_TAG, groupSpends, keysOf, lastClosedIndex, type Spend } from './reports'

const names = { tag: (id: string) => `#${id}`, account: (id: string) => `cta ${id}` }
const s = (id: string, amount: number, extra: Partial<Spend> = {}): Spend => ({
  id, kind: 'additional', concept: 'Mercado', amount, date: new Date(2026, 3, 5), category: 'mercado', tagIds: [], ...extra,
})

describe('reports grouping', () => {
  it('groups by level with per-period totals, biggest first', () => {
    const periods = [
      { spends: [s('a', 100), s('b', 50, { kind: 'fixed', category: 'servicios' })] },
      { spends: [s('c', 30)] },
    ]
    const g = groupSpends(periods, 'kind', names)
    expect(g.map((x) => [x.key, x.total, x.byPeriod])).toEqual([['additional', 130, [100, 30]], ['fixed', 50, [50, 0]]])
    expect(g[0].label).toBe('Gastos adicionales')
  })

  it('counts a spend in each of its tags, and untagged ones apart', () => {
    expect(keysOf(s('a', 1, { tagIds: ['x', 'y'] }), 'tag')).toEqual(['x', 'y'])
    expect(keysOf(s('a', 1), 'tag')).toEqual([NO_TAG])
    const g = groupSpends([{ spends: [s('a', 10, { tagIds: ['x', 'y'] }), s('b', 5)] }], 'tag', names)
    expect(g.map((x) => [x.label, x.total])).toEqual([['#x', 10], ['#y', 10], ['Sin etiqueta', 5]])
  })

  it('merges concepts regardless of case and spaces', () => {
    const g = groupSpends([{ spends: [s('a', 10, { concept: 'Netflix ' }), s('b', 5, { concept: 'netflix' })] }], 'concept', names)
    expect(g).toHaveLength(1)
    expect(g[0].total).toBe(15)
  })

  it('finds the last period that already ended', () => {
    const today = new Date(2026, 5, 10)
    const p = (m: number, current = false) => ({ current, end: new Date(2026, m, 1) })
    expect(lastClosedIndex([p(3), p(4), p(6, true)], today)).toBe(1)
    expect(lastClosedIndex([p(6, true)], today)).toBe(-1)
  })
})
