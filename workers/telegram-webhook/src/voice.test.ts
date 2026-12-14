import { describe, expect, it } from 'vitest'
import { onCallback, onText, onVoice, startFromImage, type FlowDeps } from './flow'
import { cleanSpoken, type SpokenOptions } from './spoken'
import type { Db, Doc, Filter } from './db'
import type { Keyboard, Telegram } from './telegram'
import { EMPTY_EXTRACTED, type Extracted } from './vision'

function memoryDb(seed: Record<string, Record<string, any>>): Db & { all: (c: string) => Doc[] } {
  const store = new Map<string, Record<string, any>>(Object.entries(seed))
  let n = 0
  const match = (d: any, f: Filter) => (f.op === 'EQUAL' ? d[f.field] === f.value : f.op === 'ARRAY_CONTAINS' ? (d[f.field] ?? []).includes(f.value) : true)
  const all = (c: string) => [...store.entries()].filter(([p]) => p.startsWith(`${c}/`) && p.split('/').length === 2).map(([p, d]) => ({ id: p.split('/')[1], ...d }))
  return {
    all,
    async query(c, filters = []) { return all(c).filter((d) => filters.every((f) => match(d, f))) },
    async get(p) { const d = store.get(p); return d ? { id: p.split('/').pop()!, ...d } : null },
    async set(p, data) { store.set(p, JSON.parse(JSON.stringify(data))) },
    async patch(p, data) { store.set(p, { ...(store.get(p) ?? {}), ...data }) },
    async add(c, data) { const id = `id${++n}`; store.set(`${c}/${id}`, JSON.parse(JSON.stringify(data))); return id },
    async remove(p) { store.delete(p) },
    async batch() {},
  }
}

const ME = 'carlos'
const seed = {
  'households/h1': { name: 'Casa', members: [ME, 'ale'], memberNames: { [ME]: 'Carlos', ale: 'Ale' } },
  'accounts/a1': { userId: ME, name: 'Bancolombia', balance: 100000 },
  'accounts/a2': { userId: ME, name: 'Nequi', balance: 100000 },
  [`users/${ME}`]: { variableBudgets: [{ id: 'gas', concept: 'Gasolina', category: 'transporte', active: true }] },
}

/** `answers`: what the model returns for each sentence, in order. */
async function setup(answers: unknown[], read: Partial<Extracted> = {}) {
  const db = memoryDb(seed)
  const last = { text: '', kb: [] as Keyboard, sent: [] as string[] }
  const tg: Telegram = {
    async send(_c, text, kb) { last.sent.push(text); if (kb) { last.text = text; last.kb = kb } return 1 },
    async edit(_c, _m, text, kb) { if (kb?.length) { last.text = text; last.kb = kb } else last.sent.push(text) },
    async answer() {},
    async download() { return { bytes: new Uint8Array(), mime: 'audio/ogg' } },
  }
  const prompts: string[] = []
  const d: FlowDeps = {
    db, tg, now: () => new Date('2026-11-24T15:00:00Z').getTime(),
    hear: async () => 'gasolina pagada con nequi',
    think: async (p) => { prompts.push(p); return answers.shift() ?? {} },
  }
  await startFromImage(d, ME, 7, { extract: async () => ({ ...EMPTY_EXTRACTED, is_payment_proof: true, amount: 20000, date: '2026-11-24', ...read }), keep: async () => null })
  const press = async (data: string) => {
    const flow = await db.get('telegramFlows/7')
    await onCallback(d, ME, { id: 'cb', chatId: 7, messageId: flow!.messageId, data })
  }
  return { db, last, prompts, press, type: (t: string) => onText(d, ME, 7, t), speak: () => onVoice(d, ME, 7, { fileId: 'v', duration: 5 }) }
}
const sent = (db: ReturnType<typeof memoryDb>) => db.all('pendingMovements')[0]

describe('Telegram: registering with fewer steps', () => {
  it('takes the amount and date as read and goes straight to the type', async () => {
    const { last } = await setup([])
    expect(last.text).toContain('¿Qué tipo de movimiento es?')
    expect(last.text).toContain('$20.000')
    expect(last.text).toContain('24 nov 2026')
  })

  it('still asks for a date it could not read, or one in the future', async () => {
    expect((await setup([], { date: null })).last.text).toContain('No pude leer la fecha')
    expect((await setup([], { date: '2026-12-30' })).last.text).toContain('¿Es correcta?')
  })

  it('a voice note fills everything and only the summary is left to confirm', async () => {
    const { db, last, speak, press, prompts } = await setup([{ kind: 'occasional', budget: 'b1', account: 'a2' }])
    await speak()
    expect(prompts[0]).toContain('b1 = Gasolina')
    expect(prompts[0]).toContain('a2 = Nequi')
    expect(last.text).toContain('🎙')
    expect(last.text).toContain('Nequi')
    expect(last.kb[0][0].data).toBe('f:send')
    await press('f:send')
    expect(sent(db)).toMatchObject({ kind: 'occasional', amount: 20000, budgetId: 'gas', accountId: 'a2', concept: 'Gasolina' })
  })

  it('asks only for what was not said', async () => {
    const { last, speak, press } = await setup([{ kind: 'occasional', budget: 'b1' }])
    await speak()
    expect(last.text).toContain('¿En qué <b>cuenta</b>')
    await press('f:acc:a1')
    expect(last.kb[0][0].data).toBe('f:send')
  })

  it('never takes an option that is not the person\'s', async () => {
    const { last, speak } = await setup([{ kind: 'occasional', budget: 'b9', concept: 'Almuerzo', account: 'zz' }])
    await speak()
    expect(last.text).toContain('¿En qué <b>categoría</b>')
    expect(last.text).not.toContain('Cuenta:')
  })

  it('edits one field from the summary and comes back to it', async () => {
    const { db, last, speak, press, type } = await setup([{ kind: 'occasional', budget: 'b1', account: 'a2' }])
    await speak()
    await press('f:menu')
    expect(last.kb.flat().map((b) => b.data)).toEqual(expect.arrayContaining(['f:ed:amount', 'f:ed:account', 'f:ed:comment']))
    await press('f:ed:account'); await press('f:acc:a1')
    expect(last.kb[0][0].data).toBe('f:send')
    await press('f:menu'); await press('f:ed:amount'); await type('35000')
    expect(last.kb[0][0].data).toBe('f:send')
    await press('f:menu'); await press('f:ed:comment'); await type('tanque lleno')
    await press('f:menu'); await press('f:ed:date'); await press('f:back')
    expect(last.kb[0][0].data).toBe('f:send')
    await press('f:send')
    expect(sent(db)).toMatchObject({ amount: 35000, accountId: 'a1', comment: 'tanque lleno' })
  })

  it('a typed correction changes only what it says', async () => {
    const { db, press, speak, type } = await setup([{ kind: 'occasional', budget: 'b1', account: 'a2' }, { account: 'a1' }])
    await speak()
    await type('no, fue de bancolombia')
    await press('f:send')
    expect(sent(db)).toMatchObject({ budgetId: 'gas', accountId: 'a1' })
  })

  it('a shared expense said at once: equal parts, I paid, no agreed date', async () => {
    const { db, speak, press } = await setup([{ kind: 'shared', group: 'g1', concept: 'Mercado', category: 'h1', account: 'a2' }])
    await speak()
    await press('f:send')
    expect(sent(db)).toMatchObject({ kind: 'shared', householdId: 'h1', concept: 'Mercado', accountId: 'a2', split: { mode: 'equal' } })
  })
})

describe('cleanSpoken', () => {
  const o: SpokenOptions = { accounts: [{ key: 'a1', name: 'Nequi' }], budgets: [], fixed: [], categories: [], groupCategories: [], tags: [], family: [], groups: [{ key: 'g1', name: 'Casa', members: [{ key: 'g1m1', name: 'Ale' }] }] }
  it('drops unknown keys, wrong shapes and a group for a personal expense', () => {
    expect(cleanSpoken({ kind: 'nada', account: 'a7', date: 'ayer', amount: -3, group: null, concept: '  ' }, o)).toEqual({})
    expect(cleanSpoken({ kind: 'occasional', account: 'none' }, o)).toEqual({ kind: 'occasional', account: 'none' })
    expect(cleanSpoken({ kind: 'received', payer: 'g1m1', receiver: 'yo' }, o)).toEqual({ kind: 'received', group: 'g1', payer: 'g1m1', receiver: 'yo' })
  })
})
