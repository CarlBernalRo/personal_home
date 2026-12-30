/**
 * The one palette of every chart in the app (home, Mi dinero, Reportes), so a thing keeps its color wherever it shows.
 *
 * The same hues serve both themes: each one keeps 3:1 against the cards of the dark theme (#1e1236, #2a1a4a) and of the
 * light one (#ffffff), so a chart reads the same whichever theme is on. Colors that touch must stay apart for colorblind
 * and full-color readers (lightness band, chroma, CVD and normal-vision separation). Checked orders:
 * - stacks fixed → additional → occasional, and fixed → additional → household → occasional
 * - the salary donut fixed → additional → occasional → reserved → left (and back to fixed)
 * - income ↔ spent, positive ↔ negative
 * The hues are the Fiesta ones (violet fixed, magenta additional, amber occasional, sky shared, teal-green money in, coral
 * spent); the weak pairs left (magenta ↔ teal for deuteranopes, sky ↔ teal for tritanopes) always carry a label or sign.
 */

/** Categorical slots in fixed order, for groups with no meaning of their own (categories, concepts…). */
export const CAT = ['#8b5cf6', '#ea5a32', '#1f8ad6', '#c98500', '#d6338a', '#0f9f7a'] as const
/** What a 7th group and beyond fold into. */
export const OTHER = '#6b7280'

/** Each kind of expense. */
export const KIND = {
  fixed: '#8b5cf6',
  additional: '#d6338a',
  occasional: '#c98500',
  household: '#1f8ad6',
} as const

/** Money that comes in, goes out, is set aside or is left. */
export const MONEY = {
  income: '#0f9f7a',
  spent: '#ea5a32',
  reserved: '#1f8ad6',
  left: '#0f9f7a',
} as const

/** Polarity (it is in your favor / against you): always shown with a sign or a word too. */
export const POLARITY = { positive: '#0f9f7a', negative: '#d6338a' } as const

/** Reserved for states, never for a series; always with an icon or a word beside. */
export const STATUS = { good: '#0a9a20', warning: '#c27c00', critical: '#dc3c3d', neutral: '#6b7280' } as const
