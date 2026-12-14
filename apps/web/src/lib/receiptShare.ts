/**
 * Who has to be added to or taken off a payment's receipt so it follows who sees the payment. The receipt is its own
 * document (the picture travels inside it), so what was last applied is kept on the payment instead of reading it back.
 */
export interface ReceiptShare { id: string; uids: string[] }

export function receiptShareChange(
  payment: { attachmentId?: string; paidBy?: string; receiptShare?: ReceiptShare },
  uid: string,
  viewers: string[],
): { id: string; add: string[]; remove: string[] } | null {
  const id = payment.attachmentId
  // a receipt uploaded by someone else who paid is theirs: only they can change who sees it
  if (!id || (payment.paidBy && payment.paidBy !== uid)) return null
  const before = payment.receiptShare?.id === id ? payment.receiptShare.uids : []
  const add = viewers.filter((v) => !before.includes(v))
  const remove = before.filter((v) => !viewers.includes(v))
  return add.length || remove.length ? { id, add, remove } : null
}
