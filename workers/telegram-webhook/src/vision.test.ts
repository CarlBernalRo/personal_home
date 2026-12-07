import { describe, expect, it } from 'vitest'
import { extractFromImage, parseJson, sanitize } from './vision'

const amount = (v: unknown) => sanitize({ amount: v }).amount

describe('reading the amount of a receipt', () => {
  it('reads it as Colombian apps write it, cents included', () => {
    expect(amount('$ 8.000,00')).toBe(8000)
    expect(amount('$8.000')).toBe(8000)
    expect(amount('$ 1.234.567,00')).toBe(1234567)
    expect(amount('COP 8,000.00')).toBe(8000)
    expect(amount('8.000.00')).toBe(8000)
    expect(amount('25,000')).toBe(25000)
    expect(amount('$ 950')).toBe(950)
    expect(amount('8000.00')).toBe(8000)
  })

  it('does not let JSON turn an unquoted "8.000" into 8', () => {
    expect(sanitize(parseJson('{"amount": 8.000, "date": null}')).amount).toBe(8000)
    expect(sanitize(parseJson('```json\n{"amount": 25000}\n```')).amount).toBe(25000)
  })

  it('asks the model to copy the amount, not to convert it', async () => {
    let asked = ''
    const AI = { run: async (_m: string, input: any) => { asked = input.messages[0].content[0].text; return { response: '{"is_payment_proof":true,"amount":"$ 8.000,00","direction":"income"}' } } }
    const out = await extractFromImage({ AI }, { bytes: new Uint8Array([1]), mime: 'image/jpeg' }, '2026-12-08')
    expect(asked).toContain('NO lo conviertas')
    expect(out.amount).toBe(8000)
  })
})
