import { describe, expect, it } from 'vitest'
import { sendPaydayReminders } from './jobs'
import type { Db, Doc, Filter } from './db'
import type { Telegram } from './telegram'

function memoryDb(seed: Record<string, Record<string, any>>): Db {
  const store = new Map(Object.entries(seed))
  const match = (d: any, f: Filter) => (f.op === 'EQUAL' ? d[f.field] === f.value : true)
  const all = (c: string): Doc[] => [...store.entries()].filter(([p]) => p.split('/')[0] === c && p.split('/').length === 2).map(([p, d]) => ({ id: p.split('/')[1], ...d }))
  return {
    async query(c, filters = []) { return all(c).filter((d) => filters.every((f) => match(d, f))) },
    async get(p) { const d = store.get(p); return d ? { id: p.split('/').pop()!, ...d } : null },
    async set(p, data) { store.set(p, data) },
    async patch(p, data) { store.set(p, { ...(store.get(p) ?? {}), ...data }) },
    async add(c, data) { const id = `id${store.size}`; store.set(`${c}/${id}`, data); return id },
    async remove(p) { store.delete(p) },
    async batch() {},
  }
}

function telegram() {
  const sent: string[] = []
  const tg: Telegram = {
    async send(_c, text) { sent.push(text); return 1 },
    async edit() {},
    async answer() {},
    async download() { return { bytes: new Uint8Array(), mime: 'image/jpeg' } },
  }
  return { tg, sent }
}

// pays on the 30th; Colombia midnight of a day is 05:00Z
const user = { telegramChatId: '7', paySchedule: { rules: [{ kind: 'day', day: 30, amount: 3_000_000 }], weekendAdjust: 'none' } }
const at = (iso: string) => () => new Date(iso).getTime()
const run = async (seed: Record<string, any>, now: string) => {
  const { tg, sent } = telegram()
  const out = await sendPaydayReminders({ db: memoryDb({ 'users/u1': user, ...seed }), tg, appUrl: 'https://x', now: at(now) })
  return { out, sent }
}

describe('pay-day reminders (8 a.m., noon and 7 p.m., pay day + 2 days)', () => {
  it('asks on the pay day', async () => {
    const { sent } = await run({}, '2026-11-30T13:00:00Z') // 8 a.m. on the 30th
    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('Hoy es tu día de pago')
    expect(sent[0]).toContain('3.000.000')
  })

  it('keeps asking the two following days, at 7 p.m. too (00:00Z is still the same day in Colombia)', async () => {
    expect((await run({}, '2026-12-01T17:00:00Z')).sent[0]).toContain('aún no está confirmado')
    expect((await run({}, '2026-12-03T00:00:00Z')).sent).toHaveLength(1) // 7 p.m. on Dec 2nd
  })

  it('stops after the third day', async () => {
    expect((await run({}, '2026-12-03T13:00:00Z')).sent).toHaveLength(0)
  })

  it('says nothing once the salary is registered', async () => {
    const salary = { 'incomes/s1': { userId: 'u1', kind: 'salary', amount: 3_000_000, date: new Date('2026-11-30T05:00:00Z') } }
    expect((await run(salary, '2026-12-01T13:00:00Z')).sent).toHaveLength(0)
  })

  it('says nothing once it was confirmed from Telegram and waits in Pendientes', async () => {
    const pending = { 'pendingMovements/p1': { userId: 'u1', status: 'pending', kind: 'income', isSalary: true, amount: 3_000_000, date: new Date('2026-11-30T05:00:00Z') } }
    expect((await run(pending, '2026-11-30T17:00:00Z')).sent).toHaveLength(0)
  })

  it('respects a switched-off Sueldo zone', async () => {
    const { sent } = await run({ 'users/u1': { ...user, telegramZones: ['fijos'] } }, '2026-11-30T13:00:00Z')
    expect(sent).toHaveLength(0)
  })
})
