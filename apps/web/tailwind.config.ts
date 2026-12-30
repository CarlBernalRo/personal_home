import type { Config } from 'tailwindcss'
import plugin from 'tailwindcss/plugin'
import twColors from 'tailwindcss/colors'

/*
 * Theme system ("Fiesta"): every colour is a CSS variable holding "r g b", so a class like `bg-amber-500/15` keeps its
 * opacity and still follows the theme. `data-theme="dark" | "light"` on <html> picks the values (see index.css).
 *
 * - Semantic tokens (canvas, s1…, t1…, acc…) are the vocabulary for new code: surfaces, text, accents and states.
 * - The Tailwind palettes keep working; in the light theme they are mirrored, so a light tint written for the dark
 *   theme (text-amber-300, bg-red-950/40) turns into a dark tone on light paper (text-amber-700, bg-red-50/40).
 * - `white` is the "ink" overlay: white on the dark theme, the dark ink on the light one, so borders and washes such as
 *   `border-white/10` or `bg-white/5` stay visible in both. Text that must stay white on a coloured fill uses `text-on`.
 */

const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'] as const
type Shade = (typeof SHADES)[number]

const NEUTRAL = ['slate', 'gray', 'zinc', 'neutral', 'stone'] as const
const CHROMA = [
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet',
  'purple', 'fuchsia', 'pink', 'rose',
] as const

// the light theme reads each shade from another one of the same palette
const MIRROR: Record<Shade, Shade> = {
  50: '950', 100: '900', 200: '800', 300: '700', 400: '600', 500: '500', 600: '400', 700: '300', 800: '200', 900: '100', 950: '50',
}
// coloured palettes: light tints become dark tones for text, while the mid shades used as fills (buttons, bars) stay
// saturated enough to carry white text
const CHROMA_LIGHT: Record<Shade, Shade> = {
  50: '950', 100: '900', 200: '800', 300: '700', 400: '700', 500: '600', 600: '600', 700: '700', 800: '200', 900: '100', 950: '50',
}

const rgb = (hex: string) => {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ')
}

type Scale = Record<Shade, string>
const scales: Record<string, Scale> = {}
for (const name of [...NEUTRAL, ...CHROMA]) scales[name] = (twColors as unknown as Record<string, Scale>)[name]
// the brand is the violet of the new identity
scales.brand = twColors.violet as Scale

const dark: Record<string, string> = {}
const light: Record<string, string> = {}
const colors: Record<string, Record<string, string>> = {}
for (const [name, scale] of Object.entries(scales)) {
  const map = (NEUTRAL as readonly string[]).includes(name) ? MIRROR : CHROMA_LIGHT
  colors[name] = {}
  for (const s of SHADES) {
    dark[`--${name}-${s}`] = rgb(scale[s])
    light[`--${name}-${s}`] = rgb(scale[map[s]])
    colors[name][s] = `rgb(var(--${name}-${s}) / <alpha-value>)`
  }
}

const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`

export default {
  // hover: utilities apply only on devices that can hover (no sticky "hover" after a tap on a phone)
  future: { hoverOnlyWhenSupported: true },
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ...colors,
        white: v('ink-overlay'),
        // semantic tokens
        canvas: v('canvas'),
        s1: v('s1'),
        s2: v('s2'),
        s3: v('s3'),
        line: v('line'),
        t1: v('t1'),
        t2: v('t2'),
        t3: v('t3'),
        acc: { DEFAULT: v('acc'), fg: v('acc-fg') },
        hot: { DEFAULT: v('hot'), fg: v('hot-fg') },
        sun: v('sun'),
        coral: v('coral'),
        pos: v('pos'),
        warn: v('warn'),
        danger: v('danger'),
        info: v('info'),
        /** text that sits on a strong coloured fill: always white */
        on: v('on'),
        /** dark text that sits on a bright fill (amber, lime): always dark */
        ink: v('ink'),
      },
      fontFamily: {
        sans: ['Manrope', 'system-ui', 'sans-serif'],
        display: ['Unbounded', 'Manrope', 'system-ui', 'sans-serif'],
        // amounts were set in a monospace face; they keep their column alignment with tabular figures instead
        mono: ['Manrope', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({
        ':root, :root[data-theme="dark"]': dark,
        ':root[data-theme="light"]': light,
      })
    }),
  ],
} satisfies Config
