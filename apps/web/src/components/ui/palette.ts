/**
 * The one palette of every chart in the app (home, Mi dinero, Reportes), so a thing keeps its color wherever it shows.
 *
 * The same hues serve both themes: each one keeps 3:1 against the cards of the dark theme (#1e1236, #2a1a4a) and of the
 * light one (#ffffff), so a chart reads the same whichever theme is on. Colors that touch must stay apart for colorblind
 * and full-color readers (lightness band, chroma, CVD and normal-vision separation). Checked orders:
 * - stacks fixed → additional → occasional, and fixed → additional → household → occasional
 * - the salary donut fixed → additional → occasional → reserved → left (and back to fixed)
 * - income ↔ spent, positive ↔ negative
 * Never put additional (orange) next to income/reserved (yellow): those two are too alike.
 */

/** Categorical slots in fixed order, for groups with no meaning of their own (categories, concepts…). */
export const CAT = ['#3987e5', '#d95926', '#199e70', '#c98500', '#9467d6', '#d6457a'] as const
/** What a 7th group and beyond fold into. */
export const OTHER = '#6b7280'

/** Each kind of expense. */
export const KIND = {
  fixed: '#3987e5',
  additional: '#d95926',
  occasional: '#9467d6',
  household: '#199e70',
} as const

/** Money that comes in, goes out, is set aside or is left. */
export const MONEY = {
  income: '#c98500',
  spent: '#d6457a',
  reserved: '#c98500',
  left: '#199e70',
} as const

/** Polarity (it is in your favor / against you): always shown with a sign or a word too. */
export const POLARITY = { positive: '#3987e5', negative: '#d6457a' } as const

/** Reserved for states, never for a series; always with an icon or a word beside. */
export const STATUS = { good: '#0a9a20', warning: '#c27c00', critical: '#dc3c3d', neutral: '#6b7280' } as const
