import { describe, expect, it } from 'vitest'
import { sendWeeklyClose } from './jobs'
import type { Db, Doc, Filter } from './db'
import type { Telegram } from './telegram'

function memoryDb(seed: Record<string, Record<string, any>>): Db {
  const store = new Map(Object.entries(seed))
  const match = (d: any, f: Filter) => (f.op === 'EQUAL' ? d[f.field] === f.value : true)
  const all = (c: string): Doc[] => [...store.entries()].filter(([p]) => p.split('/')[0] === c).map(([p, d]) => ({ id: p.split('/')[1], ...d }))
  return {
    async query(c, filters = []) { return all(c).filter((d) => filters.every((f) => match(d, f))) },
    async get(p) { const d = store.get(p); return d ? { id: p.split('/').pop()!, ...d } : null },
    async set() {}, async patch() {}, async add() { return 'x' }, async remove() {}, async batch() {},
  }
}

const day = (iso: string) => new Date(`${iso}T05:00:00Z`) // Colombia midnight, as the app stores dates

// the Worker's clock is UTC
process.env.TZ = 'UTC'

describe('weekly close: occasional budgets', () => {
  it('counts only what was spent in the current salary period, not in earlier ones', async () => {
    const sent: string[] = []
    const tg: Telegram = { async send(_c, text) { sent.push(text); return 1 }, async edit() {}, async answer() {}, async download() { return { bytes: new Uint8Array(), mime: '' } } }
    const db = memoryDb({
      'users/u1': {
        telegramChatId: '7',
        paySchedule: { rules: [{ kind: 'day', day: 30, amount: 3_000_000 }], weekendAdjust: 'none' },
        variableBudgets: [{ id: 'gas', concept: 'Pago gasolina', amount: 80_000, active: true }],
      },
      'incomes/s0': { userId: 'u1', kind: 'salary', amount: 3_000_000, date: day('2026-10-30') },
      'incomes/s1': { userId: 'u1', kind: 'salary', amount: 3_000_000, date: day('2026-11-30') },
      // last period's fuel must not count again
      'expenses/old': { userId: 'u1', variableBudgetId: 'gas', amount: 30_973, date: day('2026-11-12') },
      'expenses/new': { userId: 'u1', variableBudgetId: 'gas', amount: 36_310, date: day('2026-12-06') },
    })
    await sendWeeklyClose({ db, tg, appUrl: 'https://x', now: () => new Date('2026-12-07T02:00:00Z').getTime() })
    expect(sent[0]).toContain('45% · te quedan $43.690')
  })
})
