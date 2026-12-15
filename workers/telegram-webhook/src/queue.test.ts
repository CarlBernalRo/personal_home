import { describe, expect, it } from 'vitest'
import { onCallback, receiveImage, type FlowDeps } from './flow'
import type { Db, Doc, Filter } from './db'
import type { Keyboard, Telegram } from './telegram'
import { EMPTY_EXTRACTED } from './vision'

function memoryDb(seed: Record<string, any>) {
  const store = new Map<string, any>(Object.entries(seed))
  let n = 0
  const match = (d: any, f: Filter) => (f.op === 'EQUAL' ? d[f.field] === f.value : f.op === 'ARRAY_CONTAINS' ? (d[f.field] ?? []).includes(f.value) : true)
  const all = (c: string): Doc[] => [...store.entries()].filter(([p]) => p.split('/')[0] === c).map(([p, d]) => ({ id: p.split('/')[1], ...d }))
  const db: Db = {
    async query(c, filters = []) { return all(c).filter((d) => filters.every((f) => match(d, f))) },
    async get(p) { const d = store.get(p); return d ? { id: p.split('/').pop()!, ...d } : null },
    async set(p, data) { store.set(p, JSON.parse(JSON.stringify(data))) },
    async patch(p, data) { store.set(p, { ...(store.get(p) ?? {}), ...data }) },
    async add(c, data) { const id = `id${++n}`; store.set(`${c}/${id}`, JSON.parse(JSON.stringify(data))); return id },
    async remove(p) { store.delete(p) },
    // all-or-nothing creates, as Firestore does: an existing document answers 409
    async batch(writes) {
      for (const w of writes) if ('create' in w && store.has(w.create)) throw Object.assign(new Error('exists'), { status: 409 })
      for (const w of writes) if ('create' in w) store.set(w.create, JSON.parse(JSON.stringify(w.data)))
    },
  }
  return { db, all }
}

function setup() {
  const { db, all } = memoryDb({ 'accounts/a1': { userId: 'u', name: 'Nequi' }, 'users/u': { variableBudgets: [{ id: 'gas', concept: 'Gasolina', category: 'transporte', active: true }] } })
  const sent: string[] = []
  const screen = { text: '', kb: [] as Keyboard, id: 0 }
  let msg = 100
  const tg: Telegram = {
    async send(_c, text, kb) { sent.push(text); const id = ++msg; if (text.includes('Leyendo')) screen.id = id; if (kb) screen.kb = kb; return id },
    async edit(_c, id, text, kb) { if (id === screen.id) { screen.text = text; screen.kb = kb ?? [] } },
    async answer() {},
    async download() { return { bytes: new Uint8Array(), mime: 'image/jpeg' } },
  }
  const d: FlowDeps = {
    db, tg,
    now: () => new Date('2026-12-08T15:00:00Z').getTime(),
    source: (files) => ({ extract: async () => ({ ...EMPTY_EXTRACTED, is_payment_proof: true, amount: Number(files.read), date: '2026-12-08', concept: `Recibo ${files.read}` }), keep: async () => null }),
  }
  const press = (data: string) => onCallback(d, 'u', { id: 'cb', chatId: 7, messageId: screen.id, data })
  const send = (order: number, amount: number, album?: string) => receiveImage(d, 'u', 7, { order, album, files: { read: String(amount), keep: null } })
  return { d, all, sent, screen, press, send }
}

const buttons = (kb: Keyboard) => kb.flat().map((b) => b.text)

describe('several receipts at once', () => {
  it('keeps all four of an album, says so once, and takes them one by one', async () => {
    const t = setup()
    await Promise.all([t.send(1, 1000, 'alb'), t.send(2, 2000, 'alb'), t.send(3, 3000, 'alb'), t.send(4, 4000, 'alb')])
    expect(t.all('telegramQueue')).toHaveLength(3)
    expect(t.sent.filter((s) => s.includes('Recibí varios'))).toHaveLength(1)
    expect(t.sent.filter((s) => s.includes('Leyendo'))).toHaveLength(1)
    expect(t.screen.text).toContain('comprobante 1 de 4')
    await t.press('f:k:occasional'); await t.press('f:bd:gas'); await t.press('f:acc:a1'); await t.press('f:send')

    // the second opened by itself, with the shortcut
    expect(t.screen.text).toContain('comprobante 2 de 4')
    expect(t.screen.text).toContain('$2.000')
    expect(buttons(t.screen.kb)).toContain('⚡ Igual que el anterior')
    await t.press('f:again')
    expect(t.screen.text).toContain('Gasolina')
    expect(t.screen.text).toContain('Nequi')
    await t.press('f:send')

    // skip the third: only it is dropped
    expect(t.screen.text).toContain('comprobante 3 de 4')
    expect(buttons(t.screen.kb)).toContain('⏭ Saltar este')
    await t.press('f:cancel')

    await t.press('f:again'); await t.press('f:send')
    expect(t.all('pendingMovements').map((p: any) => [p.amount, p.budgetId, p.accountId])).toEqual([[1000, 'gas', 'a1'], [2000, 'gas', 'a1'], [4000, 'gas', 'a1']])
    expect(t.all('telegramQueue')).toHaveLength(0)
    expect(t.all('telegramFlows')).toHaveLength(0)
  })

  it('a receipt sent before finishing the previous waits instead of replacing it', async () => {
    const t = setup()
    await t.send(1, 1000)
    await t.send(2, 2000)
    expect(t.sent.some((s) => s.includes('en la fila'))).toBe(true)
    expect(t.screen.text).toContain('$1.000')
    await t.press('f:all')
    expect(t.all('telegramQueue')).toHaveLength(0)
    expect(t.all('telegramFlows')).toHaveLength(0)
  })
})

describe('the account of each receipt', () => {
  it('takes it from the receipt bank, and does not repeat the previous one when the bank is another', async () => {
    const t = setup()
    await t.d.db.set('accounts/dv', { userId: 'u', name: 'Cuenta Davivienda' })
    // the first receipt is from Nequi, the second from a bank the person has no account named after
    const banks: Record<string, string> = { '1000': 'Nequi', '2000': 'BBVA' }
    t.d.source = (files) => ({ extract: async () => ({ ...EMPTY_EXTRACTED, is_payment_proof: true, amount: Number(files.read), date: '2026-12-08', app: banks[String(files.read)], bank: banks[String(files.read)] }), keep: async () => null })
    await Promise.all([t.send(1, 1000, 'alb'), t.send(2, 2000, 'alb')])

    // Nequi is read from the receipt and said so
    await t.press('f:k:occasional'); await t.press('f:bd:gas')
    expect(t.screen.text).toContain('Nequi')
    expect(t.screen.text).toContain('según el comprobante')
    await t.press('f:send')

    // "igual que el anterior" keeps the budget but asks the account: this receipt is from another bank
    expect(t.screen.text).toContain('eliges la cuenta')
    await t.press('f:again')
    expect(t.screen.text).toContain('parece de BBVA')
    await t.press('f:acc:dv'); await t.press('f:send')
    expect(t.all('pendingMovements').map((p: any) => [p.amount, p.accountId])).toEqual([[1000, 'a1'], [2000, 'dv']])
  })
})
