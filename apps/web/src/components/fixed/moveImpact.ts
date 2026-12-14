/**
 * What a change of date does, month by month (before → after), to show it before saving. Every change that moves
 * something is confirmed; the salary is mentioned when a different one ends up covering it.
 */
export interface Dated { date: Date; amount?: number; paid?: boolean }
export interface ImpactMonth {
  /** yyyy-MM */
  month: string
  before: Dated[]
  after: Dated[]
  changed: boolean
}
export interface Impact {
  months: ImpactMonth[]
  from: Date
  to: Date
  /** Set when the salary that covers it changes. */
  periods?: { from: Span; to: Span }
}
interface Span { start: Date; end: Date }

const SHOWN = 4
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const next = (m: string) => { const [y, mm] = m.split('-').map(Number); return key(new Date(y, mm, 1)) }
const signature = (list: Dated[]) => list.map((x) => `${x.date.getTime()}|${x.amount ?? ''}`).sort().join()

export function moveImpact({ from, to, origin, datesIn, periods = [] }: {
  /** Where it is seen now and where it would go. */
  from: Date
  to: Date
  /** Its real due date, when it is drawn elsewhere (an old pending payment shows on today). */
  origin?: Date
  /** The dates it has in a month, as it is (false) or with the change applied (true). */
  datesIn: (month: string, changed: boolean) => Dated[]
  periods?: Span[]
}): Impact | null {
  const periodOf = (d: Date) => periods.find((p) => d >= p.start && d < p.end)
  const a = periodOf(from)
  const b = periodOf(to)
  const otherPeriod = !!a && !!b && a !== b
  const ends = [key(from), key(to), key(origin ?? from)].sort()
  const last = ends[ends.length - 1]
  const months: ImpactMonth[] = []
  // the months with something in them, going far enough to see what happens to the following dates
  for (let m = ends[0], guard = 0; guard < 72 && (m <= last || months.length < SHOWN); m = next(m), guard++) {
    const before = datesIn(m, false)
    const after = datesIn(m, true)
    const changed = signature(before) !== signature(after)
    if (before.length || after.length) months.push({ month: m, before, after, changed })
  }
  if (!months.some((m) => m.changed)) return null
  return { months, from, to, periods: otherPeriod ? { from: a, to: b } : undefined }
}
