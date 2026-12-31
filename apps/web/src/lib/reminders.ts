import {
  collection, deleteField, doc, query, serverTimestamp, Timestamp, where,
} from 'firebase/firestore'
import { addDoc, deleteDoc, updateDoc } from './writes'
import { db } from './firebase'
import { listenSynced } from './sync'
import type { Reminder } from '@/shared'

const asReminder = (id: string, d: Record<string, any>): Reminder => ({
  id,
  userId: d.userId,
  ownerName: d.ownerName ?? '',
  ownerPhoto: d.ownerPhoto ?? null,
  title: d.title ?? '',
  notes: d.notes || undefined,
  date: d.date,
  // the hour and the chosen alerts: without them here they were saved but read back as "no hour" and the default alerts
  time: typeof d.time === 'string' && d.time ? d.time : undefined,
  alerts: Array.isArray(d.alerts) ? d.alerts : undefined,
  every: d.every ?? 0,
  sharedWith: d.sharedWith ?? [],
  moved: d.moved ?? {},
  history: d.history ?? [],
  done: d.done ?? {},
  createdAt: d.createdAt instanceof Timestamp ? d.createdAt.toDate() : undefined,
})

/** The user's reminders and the ones family members share with them, live (two queries the rules allow), read again only when they changed. */
export function subscribeReminders(uid: string, onRows: (rows: Reminder[]) => void) {
  let mine: Reminder[] = []
  let shared: Reminder[] = []
  const emit = () => onRows([...mine, ...shared.filter((s) => !mine.some((m) => m.id === s.id))])
  const a = listenSynced('reminders:mine', ['reminders'], query(collection(db, 'reminders'), where('userId', '==', uid)), (snap) => { mine = snap.docs.map((x) => asReminder(x.id, x.data())); emit() }, () => { mine = []; emit() })
  const b = listenSynced('reminders:shared', ['reminders'], query(collection(db, 'reminders'), where('sharedWith', 'array-contains', uid)), (snap) => { shared = snap.docs.map((x) => asReminder(x.id, x.data())); emit() }, () => { shared = []; emit() })
  return () => { a(); b() }
}

export type ReminderInput = Pick<Reminder, 'title' | 'date' | 'every' | 'sharedWith'> & { notes?: string; time?: string; alerts?: Reminder['alerts'] }

export async function addReminder(owner: { uid: string; name: string; photo: string | null }, r: ReminderInput) {
  await addDoc(collection(db, 'reminders'), {
    userId: owner.uid, ownerName: owner.name, ownerPhoto: owner.photo,
    title: r.title.trim(), date: r.date, every: r.every, sharedWith: r.sharedWith,
    ...(r.notes?.trim() ? { notes: r.notes.trim() } : {}),
    ...(r.time ? { time: r.time } : {}), ...(r.alerts ? { alerts: r.alerts } : {}),
    done: {}, createdAt: serverTimestamp(),
  })
}

/** `restart`: the first date or the repetition changed, so the dates moved one by one no longer apply. */
export async function updateReminder(id: string, r: ReminderInput, restart = false) {
  await updateDoc(doc(db, 'reminders', id), {
    title: r.title.trim(), date: r.date, every: r.every, sharedWith: r.sharedWith,
    notes: r.notes?.trim() ? r.notes.trim() : deleteField(),
    time: r.time ? r.time : deleteField(),
    alerts: r.alerts ? r.alerts : deleteField(),
    ...(restart ? { moved: deleteField(), history: deleteField() } : {}),
  })
}

/** Stores what `moveReminderDate` worked out (only its owner can). */
export async function saveReminderMove(id: string, change: Partial<Pick<Reminder, 'date' | 'moved' | 'history'>>) {
  await updateDoc(doc(db, 'reminders', id), change)
}

export async function deleteReminder(id: string) {
  await deleteDoc(doc(db, 'reminders', id))
}

/** Marks one occurrence done (or not) — anybody who sees the reminder can. */
export async function setReminderDone(id: string, date: string, who: { uid: string; name: string } | null) {
  await updateDoc(doc(db, 'reminders', id), { [`done.${date}`]: who ? { by: who.uid, name: who.name, at: new Date().toISOString() } : deleteField() })
}
