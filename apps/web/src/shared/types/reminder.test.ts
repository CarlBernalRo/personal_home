import { describe, expect, it } from 'vitest'
import { formatReminderTime, moveReminderDate, moveReminderSeries, nextReminderDate, reminderAlertAt, reminderAlerts, reminderDates } from './reminder'

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)

describe('reminderDates', () => {
  it('a one-off reminder only on its day', () => {
    expect(reminderDates({ date: '2026-11-20', every: 0 }, d(2026, 11, 1), d(2026, 12, 1))).toEqual(['2026-11-20'])
    expect(reminderDates({ date: '2026-11-20', every: 0 }, d(2026, 12, 1), d(2027, 1, 1))).toEqual([])
  })
  it('every 3 months, found far from the first date', () => {
    expect(reminderDates({ date: '2026-01-15', every: 3 }, d(2027, 1, 1), d(2028, 1, 1))).toEqual(['2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15'])
  })
  it('on the 31st it falls on the last day of shorter months', () => {
    expect(reminderDates({ date: '2026-01-31', every: 1 }, d(2026, 2, 1), d(2026, 5, 1))).toEqual(['2026-02-28', '2026-03-31', '2026-04-30'])
  })
  it('nothing before its first date', () => {
    expect(reminderDates({ date: '2026-06-10', every: 1 }, d(2026, 1, 1), d(2026, 7, 1))).toEqual(['2026-06-10'])
  })
})

describe('nextReminderDate', () => {
  it('skips the dates already done', () => {
    const r = { date: '2026-11-01', every: 1, done: { '2026-12-01': { by: 'u', name: 'U', at: '' } } }
    expect(nextReminderDate(r, d(2026, 11, 20))).toBe('2027-01-01')
  })
})

describe('moving a reminder', () => {
  const monthly = { date: '2026-11-10', every: 1 }
  const dec = [d(2026, 12, 1), d(2027, 1, 1)] as const

  it('a one-off changes its date', () => {
    expect(moveReminderDate({ date: '2026-11-10', every: 0 }, '2026-11-10', '2026-11-20')).toEqual({ date: '2026-11-20' })
  })
  it('a repeating one changes only that date, and can be put back', () => {
    const change = moveReminderDate(monthly, '2026-12-10', '2027-01-05') as { moved: Record<string, string> }
    expect(change.moved).toEqual({ '2026-12-10': '2027-01-05' })
    const after = { ...monthly, ...change }
    expect(reminderDates(after, ...dec)).toEqual([])
    expect(reminderDates(after, d(2027, 1, 1), d(2027, 2, 1))).toEqual(['2027-01-05', '2027-01-10'])
    expect(moveReminderDate(after, '2027-01-05', '2027-01-06')).toEqual({ moved: { '2026-12-10': '2027-01-06' } })
    expect(moveReminderDate(after, '2027-01-05', null)).toEqual({ moved: {} })
  })
  it('never onto a day it already has', () => {
    expect(moveReminderDate(monthly, '2026-12-10', '2027-01-10')).toBeNull()
  })
})

describe('moving a reminder and all that follow', () => {
  it('the earlier dates stay; from that one on it follows the new day', () => {
    const r = { date: '2026-11-13', every: 1 }
    const after = { ...r, ...moveReminderSeries(r, '2027-01-13', '2027-01-14') }
    expect(reminderDates(after, d(2026, 11, 1), d(2027, 4, 1))).toEqual(['2026-11-13', '2026-12-13', '2027-01-14', '2027-02-14', '2027-03-14'])
    const again = { ...after, ...moveReminderSeries(after, '2027-03-14', '2027-03-20') }
    expect(reminderDates(again, d(2026, 12, 1), d(2027, 5, 1))).toEqual(['2026-12-13', '2027-01-14', '2027-02-14', '2027-03-20', '2027-04-20'])
  })
})

describe('reminder alerts', () => {
  it('defaults: 8 a.m. for a plain day; the evening before and 1 hour before for one with an hour', () => {
    expect(reminderAlerts({})).toEqual(['morning'])
    expect(reminderAlerts({ time: '06:00' })).toEqual(['day_before', '1h'])
    // an hour-based alert is dropped when the hour was taken away
    expect(reminderAlerts({ alerts: ['1h', 'day_before'] })).toEqual(['day_before'])
  })

  it('works out when each alert goes out (Colombia clock)', () => {
    const at = (a: Parameters<typeof reminderAlertAt>[2], time?: string) => reminderAlertAt('2027-01-28', time, a)?.toString()
    expect(at('day_before', '06:00')).toBe(new Date(2027, 0, 27, 19, 0).toString())
    expect(at('1h', '06:00')).toBe(new Date(2027, 0, 28, 5, 0).toString())
    expect(at('15m', '00:10')).toBe(new Date(2027, 0, 27, 23, 55).toString())
    expect(at('morning', '06:00')).toBeUndefined() // already over by 8 a.m.
    expect(at('morning')).toBe(new Date(2027, 0, 28, 8, 0).toString())
    expect(at('1h')).toBeUndefined() // no hour
    expect(formatReminderTime('06:00')).toBe('6:00 a. m.')
    expect(formatReminderTime('18:30')).toBe('6:30 p. m.')
  })
})
