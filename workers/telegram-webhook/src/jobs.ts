/**
 * The scheduled jobs the Worker runs by itself (Cloudflare Cron Triggers: they fire on the exact minute, unlike GitHub's
 * schedule, which may run hours late):
 *
 *  - sendTelegramAvisos: forwards the app's notifications that were not sent yet to each person's Telegram.
 *  - saveAutoDebits: stores, as real payments, the automatic debits that fell due, and lowers the balance of the
 *    account each one came out of (the app does the same when someone opens it; this makes it happen every day).
 *
 * Both are safe to run any number of times: a notification carries a Telegram status, and every debit has a fixed id per
 * expense and month that can only be created once, together with the balance change, in one all-or-nothing write.
 */
import {
  isPaused, monthKey, autoDebitFloor, buildCalendarPeriods, buildSalaryPeriods, deriveAlerts, FIXED_EXPENSE_CATEGORIES, householdStanding, isScheduleUsable, latestPayDate,
  nextPayDate, PERSONAL_CATEGORIES, periodAt, periodModeOf, planAutoPayments, salaryLedgers, reminderDates, dayKey,
  reminderAlerts, reminderAlertAt, formatReminderTime, type ReminderAlert,
} from '../../../apps/web/src/shared/index'
import { bogotaToday, fixedFor, households } from './commands'
import type { Db, Doc } from './db'
import { Ctx, NOTHING_PENDING, bar, buildNotice, cop, dayShort, esc, pendingReminder, pendingSummary, quote, rule, type FormatDeps, type Msg } from './format'
import type { Telegram } from './telegram'

export interface JobDeps {
  db: Db
  /** Clock in ms (injected for tests). */
  now?: () => number
}

const HOUR = 3600_000
const clock = (d: JobDeps) => (d.now ? d.now() : Date.now())

// ── Telegram notices ─────────────────────────────────────────────────────────────────────────────────────────────

/** Notices older than this are never sent: a late "vence mañana" is noise, and it keeps each run cheap to read. */
const NOTICE_WINDOW_MS = 48 * HOUR
const BOGOTA_HOURS = 5

export interface TelegramResult { users: number; sent: number; skipped: number; created?: number }

/** A calendar day in the Bogota frame: both sides must already be shifted/constructed that way (see `toFrame`). */
const sameFrameDay = (a: Date, b: Date) => a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate()

export interface SalaryContext {
  period: { start: Date; end: Date } | null
  pendingPay: ReturnType<typeof latestPayDate>
  ledger: ReturnType<typeof salaryLedgers> extends Map<string, infer V> ? V | null : null
  budgets: any[]
  spends: any[]
  /** Every expense the user has (not just the ones tracked against a budget): for reports that look at all of them. */
  rawExpenses: any[]
  periods: ReturnType<typeof buildCalendarPeriods>
  currentPeriod: ReturnType<typeof periodAt>
  schedule: any
  usable: boolean
  /** Pay dates already paid ahead of time (a salary that arrived early). */
  covered: Date[]
}

/**
 * Salary period, pending pay day and its ledger — the same shared code the app runs when it is open, fed from what
 * the Worker can read itself (incomes, expenses, variable budgets). A schedule that isn't set up, or anything that
 * fails reading it, simply leaves the period/ledger fields null; the caller decides what that means for it.
 */
async function salaryContext(d: JobDeps, u: Doc, today: Date, fixed: Awaited<ReturnType<typeof fixedFor>>, householdLines: any[], householdNames: Record<string, string>): Promise<SalaryContext> {
  const schedule = (u.paySchedule ?? null) as any
  const usable = isScheduleUsable(schedule)
  const budgets: any[] = Array.isArray(u.variableBudgets) ? u.variableBudgets : []
  let period: SalaryContext['period'] = null
  let pendingPay: SalaryContext['pendingPay'] = null
  let ledger: SalaryContext['ledger'] = null
  let spends: any[] = []
  let rawExpenses: any[] = []
  let periods: SalaryContext['periods'] = []
  let currentPeriod: SalaryContext['currentPeriod']
  let covered: Date[] = []
  try {
    const [incomes, expenses] = await Promise.all([
      d.db.query('incomes', [{ field: 'userId', op: 'EQUAL', value: u.id }]).catch(() => []),
      d.db.query('expenses', [{ field: 'userId', op: 'EQUAL', value: u.id }]).catch(() => []),
    ])
    rawExpenses = expenses
    const toBogota = (v: unknown) => (v instanceof Date ? new Date(v.getTime() - BOGOTA_MS) : new Date(v as any))
    const salaries = incomes.filter((i) => i.kind === 'salary').map((i) => ({ id: i.id, date: toBogota(i.date), amount: i.amount, payDate: i.payDate ? toBogota(i.payDate) : undefined }))
    covered = salaries.map((s) => s.payDate).filter((x): x is Date => !!x)
    const extras = incomes.filter((i) => i.kind !== 'salary').map((i) => ({ id: i.id, date: toBogota(i.date), amount: i.amount, concept: i.concept ?? 'Ingreso' }))
    spends = expenses.filter((e) => e.variableBudgetId || e.tracked)
      .map((e) => ({ id: e.id, budgetId: e.variableBudgetId ?? '', date: toBogota(e.date), amount: e.amount, concept: e.description ?? '' }))

    periods = !usable ? [] : periodModeOf(schedule) === 'calendar' ? buildCalendarPeriods(salaries, today) : buildSalaryPeriods(salaries, schedule)
    currentPeriod = periodAt(periods, today)
    if (currentPeriod) period = { start: currentPeriod.start, end: currentPeriod.end }

    const latest = usable ? latestPayDate(schedule, today) : null
    pendingPay = latest && !salaries.some((s) => sameFrameDay(s.payDate ?? s.date, latest.date)) ? latest : null

    if (currentPeriod) {
      ledger = salaryLedgers(periods, fixed.expenses, fixed.index, today, extras, { budgets, spends, householdLines, householdNames }).get(currentPeriod.id) ?? null
    }
  } catch (e: any) { console.error(`salary ${u.id.slice(0, 6)}…: ${e?.message}`) }
  return { period, pendingPay, ledger, budgets, spends, rawExpenses, periods, currentPeriod, schedule, usable, covered }
}

/**
 * The app works out its alerts (a payment about to be due, a salary day to confirm, a budget overrun, a household debt
 * with a date...) only while it is open, so nobody who does not open it would ever be told. The Worker works out every
 * zone itself, with the same shared functions (periods, ledger, `deriveAlerts`) fed from what it can read on its own
 * (pay schedule, incomes, fixed expenses, variable budgets and their spends, household debts), and stores them with the
 * same id the app uses: the app finds them already there and never repeats them, and they go out with the rest.
 * Only between 8 a.m. and 9 p.m. in Colombia, so nothing wakes anyone up at night.
 */
export async function createServerNotices(d: JobDeps, users: Doc[], apply = true): Promise<number> {
  const now = clock(d)
  const hour = new Date(now - BOGOTA_HOURS * HOUR).getUTCHours()
  if (hour < 8 || hour >= 21) return 0
  const today = bogotaToday(now)
  let created = 0
  for (const u of users) {
    try {
      const fixed = await fixedFor(d.db, u.id, today)
      const hhs = await households(d.db, u.id)
      const householdLines: any[] = []
      const householdNames: Record<string, string> = {}
      for (const { h, debts } of hhs) {
        // an inactive household has nothing pending, same as in the app's dashboard
        if (h.archivedAt) continue
        householdNames[h.id] = h.name ?? 'Grupo'
        householdLines.push(...householdStanding(h, [], debts as any[], u.id).lines)
      }

      const sc = await salaryContext(d, u, today, fixed, householdLines, householdNames)

      const alerts = deriveAlerts({
        today, period: sc.period, entries: [...fixed.entries, ...fixed.next.filter((e) => e.arrears.length === 0)] as any, pending: sc.pendingPay, ledger: sc.ledger,
        budgets: sc.budgets, spends: sc.spends, householdLines, householdNames,
      })
      for (const a of alerts) {
        created++
        if (!apply) continue
        try {
          await d.db.batch([{
            create: `notifications/${u.id}_${encodeURIComponent(a.key)}`,
            data: { userId: u.id, fromUid: u.id, zone: a.zone, severity: a.severity, title: a.title, body: a.body, ...(a.link ? { link: a.link } : {}), read: false, derivedKey: a.key, createdAt: new Date(now) },
          }])
        } catch (e: any) {
          if (e?.status === 409) { created--; continue } // already there (made by the app or by an earlier run)
          throw e
        }
      }
    } catch (e: any) { console.error(`notices ${u.id.slice(0, 6)}…: ${e?.message}`) }
  }
  return created
}

/**
 * Reminders, at the moments each one asked for (see REMINDER_ALERTS: the evening before, 8 a.m. that day, or some time
 * before its hour): one notification for their owner and for each family member it is shared with (whether or not they
 * use Telegram, so the app's bell shows it too). The id carries the date and the alert, so each is told only once; the
 * 8 a.m. one keeps the id it always had. Also returns when the next alert is due, so the caller knows when to look again.
 */
export async function createReminderNotices(d: JobDeps, apply = true): Promise<{ created: number; nextAt: number | null }> {
  const now = clock(d)
  const today = bogotaToday(now)
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const until = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 3)
  // a wall-clock moment in Colombia (built with this machine's UTC getters) → the real instant
  const real = (frame: Date) => frame.getTime() + BOGOTA_HOURS * HOUR
  let created = 0
  let nextAt: number | null = null
  for (const r of await d.db.query('reminders').catch(() => [])) {
    if (!r.date) continue
    const time = typeof r.time === 'string' && /^\d{2}:\d{2}$/.test(r.time) ? r.time : undefined
    const alerts = reminderAlerts({ time, alerts: Array.isArray(r.alerts) ? r.alerts as ReminderAlert[] : undefined })
    const days = reminderDates({ date: r.date as string, every: Number(r.every) || 0, moved: r.moved as Record<string, string> | undefined, history: r.history as { date: string; until: string }[] | undefined }, from, until)
    for (const key of days) {
      if ((r.done as Record<string, unknown> | undefined)?.[key]) continue
      const [y, mo, dd] = key.split('-').map(Number)
      const event = time ? real(new Date(y, mo - 1, dd, Number(time.slice(0, 2)), Number(time.slice(3)))) : null
      for (const alert of alerts) {
        const at = reminderAlertAt(key, time, alert)
        if (!at) continue
        const fire = real(at)
        if (fire > now) { nextAt = nextAt === null ? fire : Math.min(nextAt, fire); continue }
        // too late to be useful: past its hour (a little grace for "a la hora"), or the day's evening for a plain one
        // ("mañana" told the same day would be wrong, so the evening-before one ends that night)
        const cutoff = alert === 'day_before' ? real(new Date(y, mo - 1, dd - 1, 23, 0)) : alert === 'morning' ? real(new Date(y, mo - 1, dd, 21, 0)) : Infinity
        const deadline = Math.min(cutoff, event !== null ? event + (alert === 'at' ? 30 * 60_000 : 0) : Infinity)
        if (now > deadline) continue
        const hour = time ? ` a las ${formatReminderTime(time)}` : ''
        const title = alert === 'day_before' ? `Mañana: ${r.title}${hour}`
          : alert === 'morning' ? `Hoy: ${r.title}${hour}`
          : alert === 'at' ? `Ahora: ${r.title}${hour}`
          : `En ${ALERT_WORDS[alert] ?? 'un rato'}: ${r.title}${hour}`
        const id = alert === 'morning' ? `rem|${r.id}|${key}` : `rem|${r.id}|${key}|${alert}`
        const people = [r.userId as string, ...((r.sharedWith as string[] | undefined) ?? [])].filter(Boolean)
        for (const uid of people) {
          created++
          if (!apply) continue
          const owner = uid === r.userId ? '' : ` · de ${r.ownerName || 'tu familia'}`
          try {
            await d.db.batch([{
              create: `notifications/${uid}_${encodeURIComponent(id)}`,
              data: {
                userId: uid, fromUid: r.userId, zone: 'recordatorios', severity: 'warning',
                title, body: `${r.notes ? `${r.notes}\n` : ''}Recordatorio${owner}. Márcalo como hecho en la app.`,
                // a plain notice (no `derivedKey`: the app does not work these out, so it must not treat it as a solved alert);
                // the document id alone keeps each alert from being told twice
                link: '/recordatorios', read: false, createdAt: new Date(now), eventAt: event !== null ? new Date(event) : null,
              },
            }])
          } catch (e: any) {
            if (e?.status === 409) { created--; continue }
            console.error(`reminder ${r.id}:`, e?.message)
          }
        }
      }
    }
  }
  return { created, nextAt }
}
const ALERT_WORDS: Partial<Record<ReminderAlert, string>> = { '2h': '2 horas', '1h': '1 hora', '30m': '30 minutos', '15m': '15 minutos' }

/**
 * What this job last worked out, so a run only does what changed since (one small document, `system/noticeState`):
 * per person the change stamps their notices were computed with (from `sync/{uid}`, kept by the server on every
 * write) and the day; the same for the reminders; and when the recent notices were last looked through.
 */
interface NoticeState {
  users?: Record<string, { key: string; day: string }>
  /** `nextAt`: when the next reminder alert is due (ms), so the reminders are looked at again exactly then. */
  reminders?: { key: string; day: string; nextAt?: number | null }
  scan?: { key: string; at: number }
}
/** The stamps a person's notices depend on (their money, fixed expenses, households, profile and pending movements). */
const NOTICE_KEYS = ['incomes', 'expenses', 'accounts', 'fixed', 'fixedPayments', 'profile', 'households', 'pending']
const stampKey = (v: any, keys: string[]) => JSON.stringify([...keys.map((k) => v?.[k] ?? 0), keys.includes('households') ? v?.hh ?? {} : null])

export async function sendTelegramAvisos(d: JobDeps & { tg: Telegram; appUrl: string }, apply = true): Promise<TelegramResult> {
  const users = await d.db.query('users', [{ field: 'telegramChatId', op: 'GREATER_THAN', value: '' }])
  const out: TelegramResult = { users: users.length, sent: 0, skipped: 0 }
  if (users.length === 0) return out
  const now = clock(d)
  const day = dayKey(bogotaToday(now))
  const hour = new Date(now - BOGOTA_HOURS * HOUR).getUTCHours()
  const waking = hour >= 8 && hour < 21
  const state = ((await d.db.get('system/noticeState').catch(() => null)) ?? {}) as NoticeState
  const next: NoticeState = { users: { ...(state.users ?? {}) }, ...(state.reminders ? { reminders: state.reminders } : {}), ...(state.scan ? { scan: state.scan } : {}) }
  // each person's change stamps (one tiny document each); without one, everything is worked out as before
  const signals = new Map<string, any>()
  for (const u of users) signals.set(u.id, (await d.db.get(`sync/${u.id}`).catch(() => null))?.v ?? null)

  // the notices the app would only make if it were open: only for whoever had something change, or once a new day starts
  const stale = users.filter((u) => {
    const v = signals.get(u.id)
    if (!v) return true
    const seen = state.users?.[u.id]
    return !seen || seen.day !== day || seen.key !== stampKey(v, NOTICE_KEYS)
  })
  out.created = await createServerNotices(d, stale, apply)
  if (waking) for (const u of stale) { const v = signals.get(u.id); if (v) next.users![u.id] = { key: stampKey(v, NOTICE_KEYS), day } }

  // reminders: once a day, and again only when someone's reminders changed
  const remindersKey = JSON.stringify(users.map((u) => signals.get(u.id)?.reminders ?? 0))
  const alertDue = typeof state.reminders?.nextAt === 'number' && now >= state.reminders.nextAt
  const remindersStale = !state.reminders || alertDue || state.reminders.day !== day || state.reminders.key !== remindersKey || users.some((u) => !signals.get(u.id))
  if (remindersStale) {
    const r = await createReminderNotices(d, apply)
    out.created += r.created
    next.reminders = { key: remindersKey, day, nextAt: r.nextAt }
  }

  // the recent notices are only looked through when some arrived (a stamp moved, or this run made some)
  const scanKey = JSON.stringify(users.map((u) => signals.get(u.id)?.notifications ?? 0))
  const mustScan = (out.created ?? 0) > 0 || !state.scan || state.scan.key !== scanKey || users.some((u) => !signals.get(u.id))
  if (apply) {
    if (mustScan) next.scan = { key: scanKey, at: now }
    if (JSON.stringify(next) !== JSON.stringify(state)) await d.db.set('system/noticeState', next as any).catch((e: any) => console.error('noticeState:', e?.message))
  }

  const since = new Date(clock(d) - NOTICE_WINDOW_MS)
  const recent = mustScan ? await d.db.query('notifications', [{ field: 'createdAt', op: 'GREATER_THAN_OR_EQUAL', value: since }]) : []
  const mark = (id: string, status: 'sent' | 'skipped', messageId?: number) =>
    apply ? d.db.patch(`notifications/${id}`, { telegramStatus: status, ...(status === 'sent' ? { telegramSent: true } : {}), ...(messageId ? { telegramMessageId: messageId } : {}), telegramAt: new Date(clock(d)) }) : Promise.resolve()

  for (const u of users) {
    const zones: string[] | undefined = Array.isArray(u.telegramZones) ? u.telegramZones : undefined
    const fd: FormatDeps = { db: d.db, appUrl: d.appUrl, now: clock(d) }
    const ctx = new Ctx(fd, u)

    const pending = recent
      .filter((n) => n.userId === u.id && !n.telegramStatus && n.telegramSent !== true)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    // the pending movements are only read when something needs them (a notice about them, or the daily reminder below)
    const hourNow = new Date(clock(d) - BOGOTA_HOURS * HOUR).getUTCHours()
    const lastReminder = u.pendingReminderAt instanceof Date ? u.pendingReminderAt.getTime() : 0
    const reminderDue = (!zones || zones.includes('gastos')) && hourNow >= 8 && hourNow < 21 && clock(d) - lastReminder >= 20 * HOUR
    const needsPending = reminderDue || pending.some((n) => typeof n.derivedKey === 'string' && n.derivedKey.startsWith('pendmov|'))
    const waiting = needsPending ? (await ctx.pending()).length : 0

    // what really goes out: archived, switched-off zones and alerts that were solved while they waited are left out.
    // Every zone (fixed payments included) goes out the first time it appears, same as the others: waiting for the
    // once-a-day digest meant missing it entirely on a day the digest didn't reach the person. The digest still repeats
    // it every day it stays unpaid (it reads the live data, not this notice), so nothing goes untold either way.
    const toSend: Doc[] = []
    for (const n of pending) {
      // the pay-day notice has its own schedule (sendPaydayReminders: 8 a.m., noon and 7 p.m.), never this loop
      let why = n.archived ? 'descartado' : zones && !zones.includes(n.zone) ? 'zona apagada' : typeof n.derivedKey === 'string' && n.derivedKey.startsWith('pay|') ? 'día de pago (horario propio)' : ''
      if (!why && typeof n.derivedKey === 'string' && n.derivedKey.startsWith('pendmov|') && waiting === 0) why = 'ya no hay movimientos pendientes'
      if (why) { out.skipped++; await mark(n.id, 'skipped'); continue }
      toSend.push(n)
    }

    // several notices at once go out as ONE ordered message (split only if Telegram's size limit forces it)
    const messages: { notices: Doc[]; build: () => Promise<Msg> }[] = toSend.length > 1
      ? await digestMessages(fd, u, toSend, ctx)
      : toSend.map((n) => ({ notices: [n], build: () => buildNotice(fd, u, n, ctx) }))

    for (const m of messages) {
      // a digest that cannot be built (the data changed) is sent notice by notice instead
      let msg: Msg
      try { msg = await m.build() } catch { msg = m.notices.length === 1 ? await buildNotice(fd, u, m.notices[0], ctx) : { text: '', keyboard: [], silent: false } }
      if (!msg.text) { for (const n of m.notices) await sendOne(n); continue }
      if (!apply) { out.sent += m.notices.length; continue }
      try {
        const id = await d.tg.send(Number(u.telegramChatId), msg.text, msg.keyboard, { silent: msg.silent })
        for (const n of m.notices) await mark(n.id, 'sent', id)
        out.sent += m.notices.length
      } catch (e: any) {
        console.error(`telegram ${u.id.slice(0, 6)}…: ${e?.message}`)
        // the person blocked the bot or deleted the chat: forget it instead of failing every run (the rest stay pending)
        if (/forbidden|blocked|chat not found|deactivated/i.test(String(e?.message))) { await d.db.patch(`users/${u.id}`, {}, ['telegramChatId', 'telegramLinkedAt']); break }
      }
    }

    // Reminder of what waits in Pendientes. The notice the app creates only exists while the app is open and its id repeats
    // for the same count, so it can never be trusted to arrive: the Worker looks at the pending movements itself.
    // At most once a day, in waking hours, for movements that have waited a while (not for one that was just sent).
    const waitingList = reminderDue ? await ctx.pending() : []
    const oldest = waitingList[0]?.createdAt instanceof Date ? waitingList[0].createdAt.getTime() : clock(d)
    const covered = toSend.some((n) => typeof n.derivedKey === 'string' && n.derivedKey.startsWith('pendmov|'))
    if (waitingList.length > 0 && !covered && reminderDue && clock(d) - oldest >= 2 * HOUR) {
      try {
        const msg = await pendingReminder(fd, u, ctx)
        if (!apply) out.sent++
        else {
          await d.tg.send(Number(u.telegramChatId), msg.text, msg.keyboard, { silent: msg.silent })
          await d.db.patch(`users/${u.id}`, { pendingReminderAt: new Date(clock(d)) })
          out.sent++
        }
      } catch (e: any) { console.error(`reminder ${u.id.slice(0, 6)}…: ${e?.message}`) }
    }

    /** The digest could not be built: each of its notices goes alone. */
    async function sendOne(n: Doc) {
      const msg = await buildNotice(fd, u, n, ctx)
      if (!apply) { out.sent++; return }
      try { const id = await d.tg.send(Number(u.telegramChatId), msg.text, msg.keyboard, { silent: msg.silent }); await mark(n.id, 'sent', id); out.sent++ }
      catch (e: any) {
        console.error(`telegram ${u.id.slice(0, 6)}…: ${e?.message}`)
        // same as the main send loop: the person blocked the bot or deleted the chat, forget it instead of retrying forever
        if (/forbidden|blocked|chat not found|deactivated/i.test(String(e?.message))) await d.db.patch(`users/${u.id}`, {}, ['telegramChatId', 'telegramLinkedAt'])
      }
    }
  }
  return out
}

// ── Grouped notices ──────────────────────────────────────────────────────────────────────────────────────────────

/** Opening line of a grouped message: the button handlers look for it to know the message holds several notices. */
export const DIGEST_HEAD = '📬 Tus avisos'
const DIGEST_LIMIT = 3800 // Telegram allows 4096 characters; room for the heading
const ZONE_ORDER = ['recordatorios', 'fijos', 'sueldo', 'hogar', 'familia', 'gastos']
const SEVERITY_ORDER = ['critical', 'warning', 'info', 'success']
const rank = (list: string[], v: unknown) => { const i = list.indexOf(String(v)); return i === -1 ? list.length : i }

/**
 * Several notices as one message: ordered by section (reminders, fixed payments, salary, shared accounts…), the most
 * urgent first inside each, a reminder by its hour. Each notice keeps its own text, numbered; its buttons carry the same
 * number, and the "open the app" links are not repeated. Split in parts only when it would not fit in one message.
 */
export async function digestMessages(fd: FormatDeps, u: Doc, notices: Doc[], ctx: Ctx): Promise<{ notices: Doc[]; build: () => Promise<Msg> }[]> {
  const when = (n: Doc) => (n.eventAt instanceof Date ? n.eventAt.getTime() : n.createdAt instanceof Date ? n.createdAt.getTime() : 0)
  const ordered = [...notices].sort((a, b) => rank(ZONE_ORDER, a.zone) - rank(ZONE_ORDER, b.zone)
    || rank(SEVERITY_ORDER, a.severity) - rank(SEVERITY_ORDER, b.severity) || when(a) - when(b))
  const built: { n: Doc; msg: Msg }[] = []
  for (const n of ordered) {
    const msg = await buildNotice(fd, u, n, ctx).catch(() => null)
    if (msg?.text) built.push({ n, msg })
  }
  // parts that fit
  const parts: { n: Doc; msg: Msg }[][] = [[]]
  let size = 0
  for (const b of built) {
    const len = b.msg.text.length + 8
    if (size + len > DIGEST_LIMIT && parts[parts.length - 1].length > 0) { parts.push([]); size = 0 }
    parts[parts.length - 1].push(b)
    size += len
  }
  let counter = 0
  return parts.filter((p) => p.length > 0).map((part, pi, all) => {
    const items = part.map((b) => ({ ...b, num: ++counter }))
    return {
      notices: items.map((b) => b.n),
      build: async () => {
        const head = `<b>${DIGEST_HEAD}</b> · ${notices.length}${all.length > 1 ? ` <i>(parte ${pi + 1} de ${all.length})</i>` : ''}`
        const text = [head, ...items.map((b) => `\n<b>${b.num}.</b> ${b.msg.text}`)].join('\n')
        const seen = new Set<string>()
        const keyboard = items.flatMap((b) => b.msg.keyboard.map((row) => row
          .filter((btn) => {
            if (!btn.url) return true
            if (seen.has(btn.url)) return false
            seen.add(btn.url)
            return true
          })
          .map((btn) => (btn.url ? btn : { ...btn, text: `${b.num} · ${btn.text}` }))))
          .filter((row) => row.length > 0)
        return { text, keyboard, silent: items.every((b) => b.msg.silent) }
      },
    }
  })
}

// ── Automatic debits ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The shared planner reads dates with the machine's local getters. This Worker's clock is UTC, so everything is moved
 * into a "Colombia frame" (UTC-5): real instants are shifted back 5 h, so the planner sees the same calendar days a
 * computer in Bogotá would, and the dates it returns are moved forward again before they are stored.
 */
const BOGOTA_MS = 5 * HOUR
const toFrame = (v: unknown) => (v instanceof Date ? new Date(v.getTime() - BOGOTA_MS) : v)
const fromFrame = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 5, 0, 0))

export interface PlannedDebit { docId: string; userId: string; concept: string; month: string; paidAmount: number; accountId: string; paymentDate: Date; fixedExpenseId: string; sharedWith?: string[] }
export interface DebitsResult { planned: number; stored: number; skipped: number; items: string[] }

/** What would be stored right now, without writing anything (shared by the run and by the tests). */
export async function planAutoDebits(db: Db, nowMs: number): Promise<PlannedDebit[]> {
  const today = bogotaToday(nowMs)
  const everyExpense = await db.query('fixedExpenses')
  const withDebit = everyExpense.filter((e) => Array.isArray(e.autoDebit) && e.autoDebit.length > 0 && e.active !== false)
  const userIds = [...new Set(withDebit.map((e) => e.userId as string).filter(Boolean))]
  const floor = autoDebitFloor(today)
  const out: PlannedDebit[] = []

  for (const userId of userIds) {
    // only the payments of the recent window matter; without the index, read them all
    const payments = await db.query('fixedExpensePayments', [{ field: 'userId', op: 'EQUAL', value: userId }, { field: 'month', op: 'GREATER_THAN_OR_EQUAL', value: floor }])
      .catch(() => db.query('fixedExpensePayments', [{ field: 'userId', op: 'EQUAL', value: userId }]))
    const accounts = (await db.query('accounts', [{ field: 'userId', op: 'EQUAL', value: userId }]))
      .map((a) => ({ ...a, createdAt: toFrame(a.createdAt), balanceSetAt: toFrame(a.balanceSetAt) }))
    const mine = everyExpense.filter((e) => e.userId === userId).map((e) => ({ ...e, createdAt: toFrame(e.createdAt) }))
    for (const p of planAutoPayments(mine as any, payments as any, accounts as any, today, userId)) {
      // a payment of an expense shared with the family is visible to the same people as its expense
      const shared = (mine.find((e) => e.id === p.fixedExpenseId) as any)?.sharedWith as string[] | undefined
      out.push({ ...p, paymentDate: fromFrame(p.paymentDate), ...(shared?.length ? { sharedWith: shared } : {}) })
    }
  }
  return out
}

export async function saveAutoDebits(d: JobDeps, apply = true): Promise<DebitsResult> {
  const plan = await planAutoDebits(d.db, clock(d))
  const out: DebitsResult = { planned: plan.length, stored: 0, skipped: 0, items: [] }
  for (const p of plan) {
    const label = `${p.userId.slice(0, 6)}… ${p.concept} ${p.month} (${p.paymentDate.toISOString().slice(0, 10)}) $${p.paidAmount}`
    if (!apply) { out.items.push(label); out.stored++; continue }
    try {
      await d.db.batch([
        {
          create: `fixedExpensePayments/${p.docId}`,
          data: {
            fixedExpenseId: p.fixedExpenseId, userId: p.userId, concept: p.concept, paidAmount: p.paidAmount, accountId: p.accountId,
            month: p.month, paymentDate: p.paymentDate, notes: '', auto: true, createdAt: new Date(clock(d)), ...(p.sharedWith ? { sharedWith: p.sharedWith } : {}),
          },
        },
        { increment: `accounts/${p.accountId}`, field: 'balance', by: -p.paidAmount },
      ])
      out.items.push(label)
      out.stored++
    } catch (e: any) {
      // already stored (by the app or an earlier run): nothing to do, and the account was not charged
      if (e?.status === 409) { out.skipped++; continue }
      throw e
    }
  }
  return out
}

/**
 * The daily message: once a day (8 a.m. Colombia) each person with Telegram gets ONE message with everything they still
 * have to do (payments, notifications, movements to confirm, salary to confirm). No rules about days; if there is nothing
 * pending, nothing is sent.
 */
export async function sendDailyPending(d: JobDeps & { tg: Telegram; appUrl: string }, apply = true): Promise<TelegramResult> {
  const users = await d.db.query('users', [{ field: 'telegramChatId', op: 'GREATER_THAN', value: '' }])
  const out: TelegramResult = { users: users.length, sent: 0, skipped: 0 }
  for (const u of users) {
    const fd: FormatDeps = { db: d.db, appUrl: d.appUrl, now: clock(d) }
    let msg: Msg
    try { msg = await pendingSummary(fd, u, new Ctx(fd, u)) } catch (e: any) {
      if (e?.message !== NOTHING_PENDING) console.error(`daily ${u.id.slice(0, 6)}…: ${e?.message}`)
      out.skipped++
      continue
    }
    if (!apply) { out.sent++; continue }
    try {
      await d.tg.send(Number(u.telegramChatId), msg.text, msg.keyboard, { silent: msg.silent })
      out.sent++
    } catch (e: any) {
      console.error(`daily ${u.id.slice(0, 6)}…: ${e?.message}`)
      if (/forbidden|blocked|chat not found|deactivated/i.test(String(e?.message))) await d.db.patch(`users/${u.id}`, {}, ['telegramChatId', 'telegramLinkedAt'])
    }
  }
  return out
}

/**
 * Weekly close (Sunday 9 p.m. Colombia): how much went out this week (fixed payments + expenses), the categories
 * that took the most, how the occasional budgets are pacing this period, and how many days are left to the next
 * pay day. Purely informative — nothing is registered, and a person with nothing to report gets no message.
 */
export async function sendWeeklyClose(d: JobDeps & { tg: Telegram; appUrl: string }, apply = true): Promise<TelegramResult> {
  const users = await d.db.query('users', [{ field: 'telegramChatId', op: 'GREATER_THAN', value: '' }])
  const out: TelegramResult = { users: users.length, sent: 0, skipped: 0 }
  const now = clock(d)
  const today = bogotaToday(now)
  // The week reported is Monday–Sunday, ending on the latest Sunday (today, when it runs on Sunday evening as scheduled).
  // Worked out from the weekday instead of assuming the run day, so a trigger on another day can't shift the window.
  const sunday = new Date(today.getTime() - today.getUTCDay() * 24 * HOUR)
  const start = new Date(sunday.getTime() - 6 * 24 * HOUR) // Monday
  const end = new Date(sunday.getTime() + 24 * HOUR) // exclusive: through Sunday
  const inWeek = (v: unknown) => {
    const t = v instanceof Date ? v.getTime() : new Date(v as string).getTime()
    return t >= start.getTime() && t < end.getTime()
  }
  const catLabel = (id: string) => PERSONAL_CATEGORIES.find((c) => c.id === id)?.label ?? FIXED_EXPENSE_CATEGORIES.find((c) => c.id === id)?.label ?? id

  for (const u of users) {
    try {
      const zones: string[] | undefined = Array.isArray(u.telegramZones) ? u.telegramZones : undefined
      if (zones && !zones.includes('gastos')) { out.skipped++; continue }

      const fixed = await fixedFor(d.db, u.id, today)
      const sc = await salaryContext(d, u, today, fixed, [], {})
      const payments = await d.db.query('fixedExpensePayments', [{ field: 'userId', op: 'EQUAL', value: u.id }]).catch(() => [])
      const feCategory = new Map(fixed.expenses.map((e: any) => [e.id, e.category as string]))

      const byCat = new Map<string, number>()
      let total = 0
      for (const p of payments) {
        if (!inWeek(p.paymentDate)) continue
        total += p.paidAmount || 0
        const cat = feCategory.get(p.fixedExpenseId) ?? 'otro'
        byCat.set(cat, (byCat.get(cat) ?? 0) + (p.paidAmount || 0))
      }
      for (const e of sc.rawExpenses) {
        if (!inWeek(e.date)) continue
        total += e.amount || 0
        const cat = (e.category as string) ?? 'otro'
        byCat.set(cat, (byCat.get(cat) ?? 0) + (e.amount || 0))
      }

      // budgets are per salary period (not per week, and never all-time), like the app's cards: one switched off for the
      // period's month is left out
      const periodMonth = sc.period ? monthKey(new Date(sc.period.end.getTime() - 24 * HOUR)) : monthKey(today)
      const activeBudgets = sc.budgets.filter((b: any) => b.active && !isPaused(b, periodMonth) && b.source !== 'household-debt' && b.amount > 0)
      if (total === 0 && activeBudgets.length === 0) { out.skipped++; continue }

      const lines = [`📊 <b>Cierre de la semana</b>`, `<i>${dayShort(start)} – ${dayShort(sunday)}</i>`, rule]
      lines.push(`💸 Gastaste <b>${cop(total)}</b> esta semana`)
      const topCats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      if (topCats.length) lines.push(quote(topCats.map(([id, amt]) => `• ${esc(catLabel(id))} — ${cop(amt)}`)))

      if (activeBudgets.length && sc.period) {
        const budgetLines = activeBudgets.map((b: any) => {
          const spent = sc.spends
            .filter((s: any) => s.budgetId === b.id && s.date >= sc.period!.start && s.date < sc.period!.end)
            .reduce((s: number, x: any) => s + x.amount, 0)
          const pct = b.amount > 0 ? Math.min(1, spent / b.amount) : 0
          return `${esc(b.concept)}: ${bar(pct)} ${Math.round(pct * 100)}% · te quedan ${cop(Math.max(0, b.amount - spent))}`
        })
        lines.push(`\n<b>🎯 Presupuestos ocasionales</b> <i>(en este período)</i>`, quote(budgetLines))
      }

      if (sc.usable) {
        const next = nextPayDate(sc.schedule, today, sc.covered)
        if (next) {
          const days = Math.round((next.date.getTime() - today.getTime()) / (24 * HOUR))
          lines.push(`\n📅 Faltan <b>${days}</b> día${days === 1 ? '' : 's'} para tu próximo pago (${dayShort(next.date)}).`)
        }
      }

      if (!apply) { out.sent++; continue }
      try {
        await d.tg.send(Number(u.telegramChatId), lines.join('\n'), [[{ text: '📲 Abrir la app', url: d.appUrl }]], { silent: true })
        out.sent++
      } catch (e: any) {
        console.error(`weekly ${u.id.slice(0, 6)}…: ${e?.message}`)
        if (/forbidden|blocked|chat not found|deactivated/i.test(String(e?.message))) await d.db.patch(`users/${u.id}`, {}, ['telegramChatId', 'telegramLinkedAt'])
      }
    } catch (e: any) { console.error(`weekly ${u.id.slice(0, 6)}…: ${e?.message}`); out.skipped++ }
  }
  return out
}

// ── Pay day ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** For how many days the pay day is asked about: the day itself and the next two. */
const PAYDAY_DAYS = 3
const DAY = 24 * HOUR

/**
 * The pay-day question ("¿Ya te consignaron este sueldo?"), at 8 a.m., noon and 7 p.m. Colombia, on the pay day and the
 * two days after it — never from the 10-minute loop. Nothing goes out once the salary of that pay day is registered, or
 * was already confirmed from Telegram (it waits in Pendientes), or for someone who switched the Sueldo zone off.
 */
export async function sendPaydayReminders(d: JobDeps & { tg: Telegram; appUrl: string }, apply = true): Promise<TelegramResult> {
  const users = await d.db.query('users', [{ field: 'telegramChatId', op: 'GREATER_THAN', value: '' }])
  const out: TelegramResult = { users: users.length, sent: 0, skipped: 0 }
  const now = clock(d)
  const today = bogotaToday(now)
  for (const u of users) {
    try {
      const zones: string[] | undefined = Array.isArray(u.telegramZones) ? u.telegramZones : undefined
      if (zones && !zones.includes('sueldo')) { out.skipped++; continue }
      const schedule = (u.paySchedule ?? null) as any
      const latest = isScheduleUsable(schedule) ? latestPayDate(schedule, today) : null
      if (!latest) continue
      const daysSince = Math.round((today.getTime() - latest.date.getTime()) / DAY)
      if (daysSince < 0 || daysSince >= PAYDAY_DAYS) continue
      // already registered (only the salaries: two equality filters, no index)
      const salaries = await d.db.query('incomes', [{ field: 'userId', op: 'EQUAL', value: u.id }, { field: 'kind', op: 'EQUAL', value: 'salary' }])
      // a salary paid ahead of time stands for its pay day (`payDate`)
      if (salaries.some((i) => { const at = i.payDate instanceof Date ? i.payDate : i.date; return at instanceof Date && sameFrameDay(new Date(at.getTime() - BOGOTA_HOURS * HOUR), latest.date) })) { out.skipped++; continue }
      // or confirmed from Telegram and waiting in Pendientes
      const waiting = await d.db.query('pendingMovements', [{ field: 'userId', op: 'EQUAL', value: u.id }, { field: 'status', op: 'EQUAL', value: 'pending' }])
      if (waiting.some((p) => p.isSalary && p.date instanceof Date && sameFrameDay(new Date(p.date.getTime() - BOGOTA_HOURS * HOUR), latest.date))) { out.skipped++; continue }

      const notice: Doc = {
        id: `payday_${latest.date.getTime()}`, userId: u.id, zone: 'sueldo', severity: 'info', derivedKey: `pay|${latest.date.getTime()}`,
        title: daysSince === 0 ? 'Hoy es tu día de pago' : 'Tu sueldo aún no está confirmado',
        body: `Confirma tu sueldo de ${cop(latest.amount)} para actualizar lo que te queda.`,
      }
      const msg = await buildNotice({ db: d.db, appUrl: d.appUrl, now }, u, notice)
      if (!apply) { out.sent++; continue }
      try {
        await d.tg.send(Number(u.telegramChatId), msg.text, msg.keyboard, { silent: msg.silent })
        out.sent++
      } catch (e: any) {
        console.error(`payday ${u.id.slice(0, 6)}…: ${e?.message}`)
        if (/forbidden|blocked|chat not found|deactivated/i.test(String(e?.message))) await d.db.patch(`users/${u.id}`, {}, ['telegramChatId', 'telegramLinkedAt'])
      }
    } catch (e: any) { console.error(`payday ${u.id.slice(0, 6)}…: ${e?.message}`); out.skipped++ }
  }
  return out
}

export type JobName = 'telegram' | 'debits' | 'daily' | 'weekly' | 'payday'
