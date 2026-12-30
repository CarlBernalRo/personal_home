// the Worker runs on UTC: the Colombia frame (see jobs.ts) relies on it
process.env.TZ = 'UTC'
import { describe, expect, it } from 'vitest'
import { createReminderNotices, digestMessages, DIGEST_HEAD } from './jobs'
import { Ctx } from './format'
import type { BatchWrite, Db, Doc } from './db'

function memoryDb(seed: Record<string, Record<string, any>>) {
  const store = new Map(Object.entries(seed))
  const all = (c: string): Doc[] => [...store.entries()].filter(([p]) => p.split('/')[0] === c && p.split('/').length === 2).map(([p, d]) => ({ id: p.split('/')[1], ...d }))
  const db: Db = {
    async query(c) { return all(c) },
    async get(p) { const d = store.get(p); return d ? { id: p.split('/').pop()!, ...d } : null },
    async set(p, data) { store.set(p, data) },
    async patch(p, data) { store.set(p, { ...(store.get(p) ?? {}), ...data }) },
    async add(c, data) { const id = `id${store.size}`; store.set(`${c}/${id}`, data); return id },
    async remove(p) { store.delete(p) },
    async batch(writes: BatchWrite[]) {
      for (const w of writes as any[]) {
        if (w.create) {
          if (store.has(w.create)) throw Object.assign(new Error('exists'), { status: 409 })
          store.set(w.create, w.data)
        }
      }
    },
  }
  return { db, notices: () => all('notifications') }
}

// Nutrition appointment on 28 Jan 2027 at 6 a.m. Colombia (11:00Z)
const cita = { userId: 'u1', ownerName: 'Carlos', title: 'Cita nutrición', date: '2027-01-28', time: '06:00', every: 0, sharedWith: [], done: {} }
const run = (seed: Record<string, any>, iso: string) => {
  const m = memoryDb(seed)
  return createReminderNotices({ db: m.db, now: () => new Date(iso).getTime() }).then((r) => ({ ...r, notices: m.notices(), db: m.db }))
}

describe('reminders with an hour', () => {
  it('tells the evening before (7 p.m.) and says when the next alert is', async () => {
    const r = await run({ 'reminders/r1': cita }, '2027-01-28T00:05:00Z') // 7:05 p.m. on the 27th in Colombia
    expect(r.notices.map((n) => n.title)).toEqual(['Mañana: Cita nutrición a las 6:00 a. m.'])
    expect(new Date(r.nextAt!).toISOString()).toBe('2027-01-28T10:00:00.000Z') // 1 hour before: 5 a.m.
  })

  it('tells 1 hour before, even before 8 a.m., and never the 8 a.m. one for something that is over by then', async () => {
    const r = await run({ 'reminders/r1': cita }, '2027-01-28T10:02:00Z')
    expect(r.notices.map((n) => n.title)).toEqual(['En 1 hora: Cita nutrición a las 6:00 a. m.'])
  })

  it('tells each alert once, and nothing once its hour passed or it was done', async () => {
    const r = await run({ 'reminders/r1': cita }, '2027-01-28T10:02:00Z')
    const again = await createReminderNotices({ db: r.db, now: () => new Date('2027-01-28T10:12:00Z').getTime() })
    expect(again.created).toBe(0)
    expect((await run({ 'reminders/r1': cita }, '2027-01-28T11:30:00Z')).notices).toHaveLength(0)
    expect((await run({ 'reminders/r1': { ...cita, done: { '2027-01-28': { by: 'u1' } } } }, '2027-01-28T10:02:00Z')).notices).toHaveLength(0)
  })

  it('uses the alerts the person chose, for them and whoever it is shared with', async () => {
    const r = await run({ 'reminders/r1': { ...cita, alerts: ['15m', 'at'], sharedWith: ['u2'] } }, '2027-01-28T10:46:00Z')
    expect(r.notices.map((n) => `${n.userId} ${n.title}`).sort()).toEqual(['u1 En 15 minutos: Cita nutrición a las 6:00 a. m.', 'u2 En 15 minutos: Cita nutrición a las 6:00 a. m.'])
  })

  it('a reminder without an hour keeps its 8 a.m. notice (same id as always)', async () => {
    const r = await run({ 'reminders/r2': { ...cita, time: undefined } }, '2027-01-28T13:05:00Z')
    expect(r.notices.map((n) => [n.id, n.title])).toEqual([[`u1_${encodeURIComponent('rem|r2|2027-01-28')}`, 'Hoy: Cita nutrición']])
  })
})

describe('several notices go out as one message', () => {
  it('ordered by section, numbered, with each button numbered and the app links not repeated', async () => {
    const { db } = memoryDb({})
    const fd = { db, appUrl: 'https://x', now: Date.now() }
    const u = { id: 'u1' } as Doc
    const n = (id: string, zone: string, severity: string, title: string) =>
      ({ id: `u1_${id}`, userId: 'u1', zone, severity, title, body: 'detalle', link: '/dinero', createdAt: new Date() }) as Doc
    const parts = await digestMessages(fd, u, [n('a', 'hogar', 'info', 'Ale te pagó'), n('b', 'recordatorios', 'warning', 'Hoy: Cita'), n('c', 'fijos', 'critical', 'Arriendo vencido')], new Ctx(fd, u))
    expect(parts).toHaveLength(1)
    const msg = await parts[0].build()
    expect(msg.text.startsWith(`<b>${DIGEST_HEAD}</b> · 3`)).toBe(true)
    const order = ['Hoy: Cita', 'Arriendo vencido', 'Ale te pagó'].map((t) => msg.text.indexOf(t))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(msg.text).toContain('<b>1.</b>')
    const flat = msg.keyboard.flat()
    expect(flat.filter((b) => b.url)).toHaveLength(1)
    expect(flat.filter((b) => b.data).map((b) => b.text)).toEqual(['1 · ✓ Marcar como leída', '2 · ✓ Marcar como leída', '3 · ✓ Marcar como leída'])
  })
})
