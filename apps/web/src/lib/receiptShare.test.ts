import { describe, expect, it } from 'vitest'
import { receiptShareChange } from './receiptShare'

describe('receiptShareChange', () => {
  it('shares a receipt that was never shared', () => {
    expect(receiptShareChange({ attachmentId: 'a' }, 'me', ['ale'])).toEqual({ id: 'a', add: ['ale'], remove: [] })
  })
  it('does nothing when it already matches, or there is nothing to share', () => {
    expect(receiptShareChange({ attachmentId: 'a', receiptShare: { id: 'a', uids: ['ale'] } }, 'me', ['ale'])).toBeNull()
    expect(receiptShareChange({ attachmentId: 'a' }, 'me', [])).toBeNull()
    expect(receiptShareChange({}, 'me', ['ale'])).toBeNull()
  })
  it('takes off whoever no longer sees the payment', () => {
    expect(receiptShareChange({ attachmentId: 'a', receiptShare: { id: 'a', uids: ['ale'] } }, 'me', [])).toEqual({ id: 'a', add: [], remove: ['ale'] })
  })
  it('starts over when the receipt was replaced', () => {
    expect(receiptShareChange({ attachmentId: 'b', receiptShare: { id: 'a', uids: ['ale'] } }, 'me', ['ale'])).toEqual({ id: 'b', add: ['ale'], remove: [] })
  })
  it('leaves alone the receipt of whoever else paid', () => {
    expect(receiptShareChange({ attachmentId: 'a', paidBy: 'ale' }, 'me', ['ale'])).toBeNull()
  })
})
