import { describe, expect, it } from 'vitest'
import { recentOnes } from './recentOnes'

const rows = [
  { d: 'Almuerzo', at: '2026-12-01' },
  { d: 'Cine', at: '2026-12-05' },
  { d: 'almuerzo', at: '2026-12-10' },
  { d: 'Aporte a "Mercado" (hogar)', at: '2026-12-12' },
  { d: '  ', at: '2026-12-13' },
]

describe('what a form offers from before', () => {
  it('is newest first, each name once whatever the case, without the automatic ones', () => {
    const out = recentOnes(rows, (r) => r.d, (r) => r.at)
    expect(out.map((o) => o.name)).toEqual(['almuerzo', 'Cine'])
    expect(out[0].item.at).toBe('2026-12-10')
  })
})
