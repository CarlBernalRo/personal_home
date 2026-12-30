/**
 * A reminder: something to do on a date, without money (deworm the cats, renew the license...). It can repeat every
 * few months and be shared with family members, who see it too and can mark it done.
 */
export interface Reminder {
  id: string;
  userId: string;
  /** Shown to the family members it is shared with. */
  ownerName: string;
  ownerPhoto: string | null;
  title: string;
  notes?: string;
  /** First date, `yyyy-MM-dd` (a calendar day, no time zone). */
  date: string;
  /** Time of day it happens, `HH:mm` in Colombia (optional: without it, it is just a day). */
  time?: string;
  /** When to be told (see REMINDER_ALERTS). Missing: the default for whether it has a time or not. */
  alerts?: ReminderAlert[];
  /** Repeats every this many months; 0 = only once. */
  every: number;
  /** Family members who see it. */
  sharedWith: string[];
  /** Single dates of a repeating reminder put on another day: the date it had → the date it has. */
  moved?: Record<string, string>;
  /** Earlier repetitions, kept when "this and all the following" were moved: the first date of each and where it ends. */
  history?: { date: string; until: string }[];
  /** Occurrences already done, by their date: who marked it and when (ISO). */
  done: Record<string, { by: string; name: string; at: string }>;
  createdAt?: Date;
}

export const REMINDER_REPEATS: { value: number; label: string }[] = [
  { value: 0, label: 'No se repite' },
  { value: 1, label: 'Cada mes' },
  { value: 2, label: 'Cada 2 meses' },
  { value: 3, label: 'Cada 3 meses' },
  { value: 6, label: 'Cada 6 meses' },
  { value: 12, label: 'Cada año' },
];

/** When a reminder is told: the evening before, the morning of, or some time before its hour (needs `time`). */
export type ReminderAlert = 'day_before' | 'morning' | '2h' | '1h' | '30m' | '15m' | 'at';

export const REMINDER_ALERTS: { id: ReminderAlert; label: string; needsTime: boolean }[] = [
  { id: 'day_before', label: 'El día anterior (7 p. m.)', needsTime: false },
  { id: 'morning', label: 'Ese día a las 8 a. m.', needsTime: false },
  { id: '2h', label: '2 horas antes', needsTime: true },
  { id: '1h', label: '1 hora antes', needsTime: true },
  { id: '30m', label: '30 minutos antes', needsTime: true },
  { id: '15m', label: '15 minutos antes', needsTime: true },
  { id: 'at', label: 'A la hora', needsTime: true },
];

const ALERT_MINUTES: Partial<Record<ReminderAlert, number>> = { '2h': 120, '1h': 60, '30m': 30, '15m': 15, at: 0 };

/** The alerts a reminder uses: its own, or the default (the morning of a plain day; the evening before and 1 h before a timed one). */
export function reminderAlerts(r: Pick<Reminder, 'time' | 'alerts'>): ReminderAlert[] {
  // an hour-based alert is dropped when the reminder has no hour (it was taken away later)
  if (r.alerts) return r.alerts.filter((a) => r.time || ALERT_MINUTES[a] === undefined);
  return r.time ? ['day_before', '1h'] : ['morning'];
}

/** "6:00 a. m." for `06:00`. */
export function formatReminderTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/**
 * The moment one alert of the occurrence on `day` (`yyyy-MM-dd`) goes out, as a wall-clock date (read with local getters,
 * Colombia's clock). null when it makes no sense: a time-based alert without a time, or the 8 a.m. one for something
 * that is already over by then.
 */
export function reminderAlertAt(day: string, time: string | undefined, alert: ReminderAlert): Date | null {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = (time ?? '').split(':').map(Number);
  const event = time ? new Date(y, mo - 1, d, h, mi) : null;
  if (alert === 'day_before') return new Date(y, mo - 1, d - 1, 19, 0);
  if (alert === 'morning') {
    const at = new Date(y, mo - 1, d, 8, 0);
    return event && event.getTime() <= at.getTime() ? null : at;
  }
  const before = ALERT_MINUTES[alert];
  if (!event || before === undefined) return null;
  return new Date(event.getTime() - before * 60_000);
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromDayKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** The `n`-th occurrence: the first date moved `n * every` months, on the same day (or the month's last day). */
function nth(first: Date, every: number, n: number): Date {
  const y = first.getFullYear();
  const m = first.getMonth() + n * every;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(first.getDate(), last));
}

/** The reminder's dates from `start` (inclusive) to `end` (exclusive), as `yyyy-MM-dd`. */
export function reminderDates(r: Pick<Reminder, 'date' | 'every' | 'moved' | 'history'>, start: Date, end: Date): string[] {
  const moved = r.every ? (r.moved ?? {}) : {};
  const earlier = (r.every ? (r.history ?? []) : [])
    .flatMap((h) => seriesDates({ date: h.date, every: r.every }, start, end).filter((k) => k < h.until));
  const own = [...earlier, ...seriesDates(r, start, end)].filter((k) => !moved[k]);
  const brought = Object.values(moved).filter((k) => fromDayKey(k) >= start && fromDayKey(k) < end);
  return [...new Set([...own, ...brought])].sort();
}

/** The dates the repetition gives by itself, before anything was moved. */
function seriesDates(r: Pick<Reminder, 'date' | 'every'>, start: Date, end: Date): string[] {
  const first = fromDayKey(r.date);
  if (!r.every) return first >= start && first < end ? [r.date] : [];
  const out: string[] = [];
  // jump close to `start` instead of walking from the first date
  const monthsBefore = (start.getFullYear() - first.getFullYear()) * 12 + start.getMonth() - first.getMonth();
  let n = Math.max(0, Math.floor(monthsBefore / r.every) - 1);
  for (let guard = 0; guard < 500; guard++, n++) {
    const d = nth(first, r.every, n);
    if (d >= end) break;
    if (d >= start) out.push(dayKey(d));
  }
  return out;
}

/** The next date that is not done yet, from `today` on (or the pending one before it), or null. */
export function nextReminderDate(r: Pick<Reminder, 'date' | 'every' | 'done' | 'moved' | 'history'>, today: Date): string | null {
  const from = new Date(today.getFullYear(), today.getMonth() - 1, today.getDate());
  const to = new Date(today.getFullYear() + 2, today.getMonth(), today.getDate());
  return reminderDates(r, from, to).find((k) => !r.done?.[k] && fromDayKey(k) >= new Date(today.getFullYear(), today.getMonth(), today.getDate())) ?? null;
}

/**
 * What to store to put the date `from` of a reminder on `to` (null puts a moved date back). A one-off changes its
 * date; a repeating one changes only that date. Null when the reminder already has that day.
 */
export function moveReminderDate(r: Pick<Reminder, 'date' | 'every' | 'moved' | 'history'>, from: string, to: string | null): { date: string } | { moved: Record<string, string> } | null {
  if (!r.every) return to && to !== from ? { date: to } : null;
  const moved = { ...(r.moved ?? {}) };
  const original = Object.keys(moved).find((k) => moved[k] === from) ?? from;
  const target = to ?? original;
  if (target === from) return null;
  const day = fromDayKey(target);
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  if (reminderDates(r, day, next).length > 0) return null;
  if (target === original) delete moved[original];
  else moved[original] = target;
  return { moved };
}

/** What to store so a repeating reminder continues from `to`, starting with its date `from`; earlier dates stay. */
export function moveReminderSeries(r: Pick<Reminder, 'date' | 'moved' | 'history'>, from: string, to: string): Required<Pick<Reminder, 'date' | 'moved' | 'history'>> {
  const original = Object.keys(r.moved ?? {}).find((k) => r.moved![k] === from) ?? from;
  return {
    date: to,
    history: [...(r.history ?? []).filter((h) => h.until <= original), { date: r.date, until: original }],
    moved: Object.fromEntries(Object.entries(r.moved ?? {}).filter(([k]) => k < original)),
  };
}
