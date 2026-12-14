/**
 * Read-only commands for the bot: /saldo, /proximos, /debo, /medeben, /resumen.
 * The numbers come from the app's own shared code (apps/web/src/shared), so the chat says what the screen says.
 */
import {
  indexPayments, monthEntries, monthKey, relativeDay, shiftMonth, withAutoPayments,
  householdDebtsWithCredit, isNettedHousehold, withPockets, topAccounts, buildHouseholdReport,
} from '../../../apps/web/src/shared/index'
import type { Db } from './db'

export const COMMANDS: { command: string; description: string }[] = [
  { command: 'saldo', description: 'Tus cuentas y cuánto tienes en cada una' },
  { command: 'proximos', description: 'Pagos que vencen en los próximos 7 días' },
  { command: 'debo', description: 'Lo que debes en tus grupos' },
  { command: 'medeben', description: 'Lo que te deben en tus grupos' },
  { command: 'pendientes', description: 'Todo lo que tienes pendiente por hacer' },
  { command: 'familia', description: 'Lo pendiente de tu familia (solo lo que te comparten)' },
  { command: 'resumen', description: 'Cómo vas este mes' },
  { command: 'cancelar', description: 'Cancelar el registro en curso' },
  { command: 'ayuda', description: 'Ver los comandos' },
]

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const cop = (n: number) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`
/** Blurs a saldo on screen until the person taps it (Telegram's own "spoiler" entity). */
const spoiler = (s: string) => `<tg-spoiler>${s}</tg-spoiler>`

/** Today in Colombia (UTC-5) as a local-midnight Date, whatever the clock of the machine running this. */
export function bogotaToday(now = Date.now()): Date {
  const d = new Date(now - 5 * 3600_000)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
}

export const HELP =
  '<b>Comandos</b>\n' + COMMANDS.filter((c) => c.command !== 'ayuda').map((c) => `/${c.command} — ${esc(c.description)}`).join('\n') +
  '\n\n📸 <b>Envíame una captura</b> de un pago o ingreso y leo el valor y la fecha. Cuéntame el resto en una <b>nota de voz</b> o en una frase (ej. <i>gasolina, con Nequi</i>), o elige con los botones. Queda pendiente: lo confirmas en la app. <i>La lectura corre dentro de tu cuenta de Cloudflare: la imagen y el audio no se envían a otras empresas.</i>' +
  '\n\nTambién recibes aquí tus avisos de la app. /stop para dejar de recibirlos.'

// ── /saldo ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function saldo(db: Db, uid: string) {
  // a parent account shows what the bank really holds; its cuentas hijas are listed under it and left out of the total
  const all = withPockets((await db.query('accounts', [{ field: 'userId', op: 'EQUAL', value: uid }])) as any[])
  if (all.length === 0) return 'Aún no tienes cuentas. Se crean en Finanzas, dentro de la app.'
  const main = topAccounts(all).sort((a, b) => b.balance - a.balance)
  const total = main.reduce((s, a) => s + (a.balance || 0), 0)
  const lines = main.flatMap((a) => [
    `• ${esc(a.name)}: <b>${spoiler(cop(a.balance || 0))}</b>`,
    ...all.filter((k) => k.parentId === a.id).map((k) => `    ↳ ${esc(k.name)}: ${k.balance < 0 ? `te deben <b>${spoiler(cop(-k.balance))}</b>` : `<b>${spoiler(cop(k.balance || 0))}</b>`}`),
  ])
  return `<b>💰 Tus cuentas</b>\n${lines.join('\n')}\n\n<b>Total: ${spoiler(cop(total))}</b>`
}

// ── fixed expenses (shared by /proximos and /resumen) ───────────────────────────────────────────────────────────
export async function fixedFor(db: Db, uid: string, today: Date) {
  const [all, payments] = await Promise.all([
    db.query('fixedExpenses', [{ field: 'userId', op: 'EQUAL', value: uid }]),
    db.query('fixedExpensePayments', [{ field: 'userId', op: 'EQUAL', value: uid }]),
  ])
  const expenses = all.filter((e) => e.active !== false) as any[]
  const index = indexPayments(withAutoPayments(expenses, payments as any[], today) as any[])
  const month = monthKey(today)
  // `expenses` and `index` are also exposed for the salary ledger (needs the raw list, not just this month's entries).
  return { month, entries: monthEntries(expenses, month, index as any, today), next: monthEntries(expenses, shiftMonth(month, 1), index as any, today), expenses, index }
}

async function proximos(db: Db, uid: string, today: Date) {
  const { entries, next } = await fixedFor(db, uid, today)
  const horizon = new Date(today.getTime() + 7 * 86_400_000)
  const rows = [...entries, ...next]
    .filter((e) => e.owed.length > 0 && (!e.due || e.due <= horizon))
    .sort((a, b) => (a.due?.getTime() ?? 0) - (b.due?.getTime() ?? 0))
  if (rows.length === 0) return '✅ No tienes pagos pendientes en los próximos 7 días.'
  const icon = (s: string) => (s === 'overdue' ? '🔴' : s === 'due-soon' ? '🟠' : '🔵')
  const total = rows.reduce((s, e) => s + e.total, 0)
  const lines = rows.map((e) => `${icon(e.status)} ${esc((e.fe as any).concept)} · <b>${cop(e.total)}</b>${e.due ? ` · ${relativeDay(e.due, today)}` : ''}${e.arrears.length ? ' · incluye meses atrasados' : ''}`)
  return `<b>📅 Próximos 7 días</b>\n${lines.join('\n')}\n\n<b>Total: ${cop(total)}</b>`
}

// ── households ───────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Each household of the user, through the household engine — the same one every screen of the app uses: `debts` carry
 * what is open on each, and `report` says who pays whom (the shared plan when the accounts were crossed). Positions come
 * from the registered debts and payments alone, so the expenses don't need to be read here.
 */
export async function households(db: Db, uid: string) {
  // an inactive household (put away from the app) is out of every list, notice and flow of the bot
  const list = (await db.query('households', [{ field: 'members', op: 'ARRAY_CONTAINS', value: uid }])).filter((h) => !h.archivedAt)
  return Promise.all(list.map(async (h) => {
    const raw = await db.query('householdDebts', [{ field: 'householdId', op: 'EQUAL', value: h.id }])
    const members: string[] = h.members ?? []
    // each debt apart, unless the household crossed its accounts and pays by the plan
    const netted = isNettedHousehold(h)
    const debts = householdDebtsWithCredit(raw as any[], members, { netted })
    const names: Record<string, string> = h.memberNames ?? {}
    const name = (u: string | null) => (u ? (u === uid ? 'ti' : names[u] || 'alguien') : 'alguien sin definir')
    const report = buildHouseholdReport({
      name: (h.name as string) ?? 'Grupo', members, guestIds: (h.guestIds as string[] | undefined) ?? [], nameOf: (u) => name(u ?? null),
      expenses: [], debts: debts as any[], frozenPlan: (h.settlementPlan as any) ?? null, netted,
    })
    const person = (u: string) => report.people.find((p) => p.uid === u)
    return { h, debts, members, name, report, person, me: person(uid) }
  }))
}

async function debo(db: Db, uid: string) {
  const hhs = await households(db, uid)
  if (hhs.length === 0) return 'No perteneces a ningún grupo todavía.'
  const blocks = hhs.map(({ h, me }) => {
    const pays = me?.pays ?? []
    if (pays.length === 0) return ''
    return `<b>${esc(h.name)}</b>\n${pays.map((l) => `• a ${esc(l.name)}: <b>${cop(l.amount)}</b>`).join('\n')}`
  }).filter(Boolean)
  return blocks.length ? `<b>💸 Lo que debes</b>\n\n${blocks.join('\n\n')}` : '🎉 No debes nada en tus grupos.'
}

async function medeben(db: Db, uid: string) {
  const hhs = await households(db, uid)
  if (hhs.length === 0) return 'No perteneces a ningún grupo todavía.'
  const blocks = hhs.map(({ h, me }) => {
    const receives = me?.receives ?? []
    if (receives.length === 0) return ''
    return `<b>${esc(h.name)}</b>\n${receives.map((l) => `• ${esc(l.name)}: <b>${cop(l.amount)}</b>`).join('\n')}`
  }).filter(Boolean)
  return blocks.length ? `<b>🤝 Lo que te deben</b>\n\n${blocks.join('\n\n')}` : 'Nadie te debe nada por ahora.'
}

// ── /resumen ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function resumen(db: Db, uid: string, today: Date) {
  const [accounts, fixed, hhs] = await Promise.all([
    db.query('accounts', [{ field: 'userId', op: 'EQUAL', value: uid }]),
    fixedFor(db, uid, today),
    households(db, uid),
  ])
  const total = topAccounts(withPockets(accounts as any[])).reduce((s, a) => s + (a.balance || 0), 0)
  const paid = fixed.entries.filter((e) => e.payment)
  const pending = fixed.entries.filter((e) => e.owed.length > 0)
  const overdue = pending.filter((e) => e.status === 'overdue')
  let owe = 0
  let owed = 0
  for (const { me } of hhs) {
    owe += (me?.pays ?? []).reduce((s, l) => s + l.amount, 0)
    owed += (me?.receives ?? []).reduce((s, l) => s + l.amount, 0)
  }
  const month = today.toLocaleDateString('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return [
    `<b>📊 Resumen · ${esc(month)}</b>`,
    `💰 En cuentas: <b>${spoiler(cop(total))}</b>`,
    `✅ Fijos pagados: ${paid.length} · ${cop(paid.reduce((s, e) => s + (e.payment?.paidAmount || 0), 0))}`,
    `⏳ Fijos por pagar: ${pending.length} · <b>${cop(pending.reduce((s, e) => s + e.total, 0))}</b>${overdue.length ? `\n🔴 Vencidos: ${overdue.length} · ${cop(overdue.reduce((s, e) => s + e.total, 0))}` : ''}`,
    hhs.length ? `💸 Debes: ${cop(owe)} · 🤝 Te deben: ${cop(owed)}` : '',
    `\nTras pagar lo pendiente te quedarían <b>${spoiler(cop(total - pending.reduce((s, e) => s + e.total, 0)))}</b> en cuentas.`,
  ].filter(Boolean).join('\n')
}

/** Answers one command for the user `uid`; null when the text is not one of ours. */
export async function runCommand(db: Db, uid: string, text: string, now = Date.now()): Promise<string | null> {
  const cmd = text.trim().split(/\s+/)[0].toLowerCase().replace(/^\//, '').replace(/@\w+$/, '')
  const today = bogotaToday(now)
  switch (cmd) {
    case 'saldo': return saldo(db, uid)
    case 'proximos': case 'próximos': return proximos(db, uid, today)
    case 'debo': return debo(db, uid)
    case 'medeben': case 'me_deben': return medeben(db, uid)
    case 'resumen': return resumen(db, uid, today)
    case 'ayuda': case 'help': return HELP
    default: return null
  }
}

