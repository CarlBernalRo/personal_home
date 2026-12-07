/**
 * Several receipts at once. The chat holds ONE registration at a time (`telegramFlows/{chatId}`); every other image
 * waits here, as the Telegram file ids only (it is read when its turn comes), one document each so images arriving at
 * the same moment (an album) never overwrite one another.
 */
import type { Db, Doc } from './db'

export interface ImageFiles { read: string; keep: string | null }
export interface Queued extends Doc { userId: string; chatId: number; order: number; read: string; keep: string | null }

const COLLECTION = 'telegramQueue'
const idOf = (chatId: number, order: number) => `${COLLECTION}/${chatId}_${order}`

/** `order` is the Telegram message id: the images are taken in the order they were sent. */
export const enqueue = (db: Db, userId: string, chatId: number, order: number, files: ImageFiles) =>
  db.set(idOf(chatId, order), { userId, chatId, order, read: files.read, keep: files.keep })

export async function waiting(db: Db, chatId: number): Promise<Queued[]> {
  const rows = (await db.query(COLLECTION, [{ field: 'chatId', op: 'EQUAL', value: chatId }])) as Queued[]
  return rows.sort((a, b) => a.order - b.order)
}

export const dequeue = (db: Db, item: Queued) => db.remove(idOf(item.chatId, item.order))

export async function emptyQueue(db: Db, chatId: number): Promise<number> {
  const rows = await waiting(db, chatId)
  for (const r of rows) await dequeue(db, r).catch(() => {})
  return rows.length
}

/** True only for the first caller with this key: used to say something once for a whole album. */
export async function once(db: Db, key: string): Promise<boolean> {
  try { await db.batch([{ create: `telegramAlbums/${key}`, data: { at: new Date() } }]); return true } catch { return false }
}
