/**
 * /familia: what the user's family members have pending, limited to what each of them shares with the user — their
 * shared fixed expenses (overdue and coming) and their shared reminders. Never anything of their accounts: no balances,
 * no account names, nothing that isn't already shared.
 */
import {
  effectiveDue, indexPayments, monthEntries, monthKey, relativeDay, reminderDates, shiftMonth, withAutoPayments, formatReminderTime,
} from '../../../apps/web/src/shared/index'
import type { Db, Doc } from './db'
import { cop, dayShort, esc, quote, rule } from './format'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const DAY = 86_400_000
/** How far ahead "coming" goes. */
const AHEAD_DAYS = 7

export async function familyPending(db: Db, uid: string, today: Date): Promise<string> {
  const family = (await db.query('families', [{ field: 'members', op: 'ARRAY_CONTAINS', value: uid }]))[0]
  const others = ((family?.members as string[] | undefined) ?? []).filter((u) => u !== uid)
  if (!family || others.length === 0) return 'No estás en una familia todavía. Créala o únete desde la app: <b>Perfil → Familia</b>.'
  const names = (family.memberNames ?? {}) as Record<string, string>

  // only what they share with this user (the same records the security rules let the app read)
  const [expenses, payments, reminders] = await Promise.all([
    db.query('fixedExpenses', [{ field: 'sharedWith', op: 'ARRAY_CONTAINS', value: uid }]),
    db.query('fixedExpensePayments', [{ field: 'sharedWith', op: 'ARRAY_CONTAINS', value: uid }]),
    db.query('reminders', [{ field: 'sharedWith', op: 'ARRAY_CONTAINS', value: uid }]).catch(() => [] as Doc[]),
  ])
  const month = monthKey(today)
  const horizon = new Date(today.getTime() + AHEAD_DAYS * DAY)
  const late = (n: number) => `${n} día${n === 1 ? '' : 's'} de atraso`

  const blocks: string[] = []
  let anyLate = false
  for (const u of others) {
    const exp = expenses.filter((e) => e.userId === u && e.active !== false) as any[]
    const lines: string[] = []

    if (exp.length) {
      const index = indexPayments(withAutoPayments(exp, payments.filter((p) => p.userId === u) as any[], today) as any[])
      const entries = [...monthEntries(exp, month, index as any, today), ...monthEntries(exp, shiftMonth(month, 1), index as any, today)]
      const seen = new Set<string>()
      const rows: { at: number; text: string }[] = []
      for (const e of entries) {
        const fe = e.fe as any
        for (const l of e.owed) {
          const key = `${fe.id}|${l.occMonth}`
          if (seen.has(key)) continue
          seen.add(key)
          const due = effectiveDue(fe, l.occMonth)
          if (due && due > horizon) continue
          const days = due ? Math.round((today.getTime() - due.getTime()) / DAY) : 0
          if (days > 0) anyLate = true
          const when = !due ? 'sin fecha' : days > 0 ? `🔴 ${late(days)} (vencía ${dayShort(due)})` : `🟡 ${relativeDay(due, today)} (${dayShort(due)})`
          rows.push({ at: due?.getTime() ?? Infinity, text: `• <b>${esc(fe.concept)}</b> · ${monthName(l.occMonth)} — ${cop(l.amount)}\n   ${when}` })
        }
      }
      rows.sort((a, b) => a.at - b.at)
      if (rows.length) lines.push('📌 <i>Gastos fijos que te comparte</i>', quote(rows.map((r) => r.text)))
    }

    // their reminders shared with the user, from today to a week ahead, not done yet
    const rem: { at: number; text: string }[] = []
    for (const r of reminders.filter((x) => x.userId === u && x.date)) {
      for (const k of reminderDates({ date: r.date as string, every: Number(r.every) || 0, moved: r.moved as Record<string, string> | undefined, history: r.history as { date: string; until: string }[] | undefined }, today, horizon)) {
        if ((r.done as Record<string, unknown> | undefined)?.[k]) continue
        const [y, m, d] = k.split('-').map(Number)
        const at = new Date(y, m - 1, d)
        rem.push({ at: at.getTime(), text: `• <b>${esc(r.title)}</b> — ${k === dayKey(today) ? 'hoy' : relativeDay(at, today)} (${dayShort(at)}${typeof r.time === 'string' && r.time ? ` · ${formatReminderTime(r.time)}` : ''})` })
      }
    }
    rem.sort((a, b) => a.at - b.at)
    if (rem.length) lines.push('🔔 <i>Recordatorios compartidos</i>', quote(rem.map((r) => r.text)))

    if (lines.length) blocks.push(`\n👤 <b>${esc(names[u] || 'Familiar')}</b>`, ...lines)
  }

  if (blocks.length === 0) return `✅ <b>Tu familia está al día</b>\n<i>👨‍👩‍👧 ${esc(family.name || 'Familia')}</i>\nNada de lo que te comparten tiene pagos ni recordatorios pendientes en los próximos ${AHEAD_DAYS} días.`
  return [
    `${anyLate ? '🔴' : '🟡'} <b>Pendientes de tu familia</b>\n<i>👨‍👩‍👧 ${esc(family.name || 'Familia')} · lo que te comparten, hasta ${AHEAD_DAYS} días adelante</i>`,
    rule,
    ...blocks,
    '\n<i>Solo ves lo que cada uno comparte contigo; sus cuentas y saldos no se muestran.</i>',
  ].join('\n')
}
