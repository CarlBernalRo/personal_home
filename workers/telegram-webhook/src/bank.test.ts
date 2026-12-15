import { describe, expect, it } from 'vitest'
import { accountForReceipt, bankOf } from './bank'

describe('the bank of a receipt', () => {
  it('names the issuer whatever way the model wrote it', () => {
    expect(bankOf('DAVIVIENDA')).toBe('Davivienda')
    expect(bankOf('app Daviplata')).toBe('Daviplata')
    expect(bankOf('Nequi')).toBe('Nequi')
    expect(bankOf('Banco de Bogotá')).toBe('Banco de Bogotá')
    expect(bankOf('Nu')).toBe('Nu')
    expect(bankOf('Menú')).toBeNull()
    expect(bankOf(null)).toBeNull()
  })

  const accounts = [
    { id: 'n', name: 'Nequi' },
    { id: 'd', name: 'Cuenta Davivienda' },
    { id: 'dp', name: 'Bolsillo Davivienda', parentId: 'd' },
    { id: 'b1', name: 'Bancolombia ahorros 1234' },
    { id: 'b2', name: 'Bancolombia corriente 9474' },
  ]

  it('picks the one account of that bank, never a pocket', () => {
    expect(accountForReceipt('Davivienda', null, accounts)?.id).toBe('d')
    expect(accountForReceipt('Nequi', '0875', accounts)?.id).toBe('n')
  })

  it('uses the last digits when the bank has several accounts, and gives up when it is not clear', () => {
    expect(accountForReceipt('Bancolombia', '9474', accounts)?.id).toBe('b2')
    expect(accountForReceipt('Bancolombia', null, accounts)).toBeNull()
    expect(accountForReceipt('BBVA', null, accounts)).toBeNull()
    expect(accountForReceipt(null, null, accounts)).toBeNull()
  })
})
