import { useMemo } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { formatCOP } from '@/shared'

export interface RiverMove { date: Date; amount: number; label: string }

interface Props {
  /** First day of the period and the day the next salary arrives (exclusive end). */
  start: Date
  end: Date
  today: Date
  /** What the accounts hold right now. */
  cash: number
  /** Money that moved the accounts between `start` and now (+ in, − out). */
  past: RiverMove[]
  /** Fixed payments still to leave before `end`. */
  ahead: RiverMove[]
  /** Held back for occasional spends: it leaves before the next salary. */
  reserved: number
}

const DAY = 86_400_000
const W = 1000
const H = 220
const PAD = 14

/**
 * The period as a river: the money in the accounts day by day, what already happened as a solid line and the fixed
 * payments still to come dashed, down to the day the next salary lands. Each big drop carries its name.
 */
export function BalanceRiver({ start, end, today, cash, past, ahead, reserved }: Props) {
  const model = useMemo(() => {
    const t0 = start.getTime()
    const t1 = Math.max(end.getTime(), t0 + DAY)
    const now = Math.min(Math.max(today.getTime(), t0), t1)
    // walk back from today to know what the accounts held when the period opened
    const pastSorted = past.filter((m) => m.date.getTime() >= t0 && m.date.getTime() <= now).sort((a, b) => +a.date - +b.date)
    const opening = cash - pastSorted.reduce((s, m) => s + m.amount, 0)
    const solid: [number, number][] = [[t0, opening]]
    let bal = opening
    for (const m of pastSorted) { solid.push([+m.date, bal]); bal += m.amount; solid.push([+m.date, bal]) }
    solid.push([now, bal])

    const aheadSorted = ahead.filter((m) => +m.date < t1).sort((a, b) => +a.date - +b.date)
    const dashed: [number, number][] = [[now, bal]]
    let fb = bal
    for (const m of aheadSorted) { const t = Math.max(+m.date, now); dashed.push([t, fb]); fb += m.amount; dashed.push([t, fb]) }
    const endBalance = fb - reserved
    dashed.push([t1 - DAY / 2, fb]); dashed.push([t1, endBalance])

    const all = [...solid, ...dashed].map((p) => p[1])
    const lo = Math.min(0, ...all)
    const hi = Math.max(...all, 1)
    const x = (t: number) => ((t - t0) / (t1 - t0)) * W
    const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo)) * (H - PAD * 2)
    const path = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ')

    // labels: the two biggest past moves, the heaviest day ahead and where it ends
    const byDay = new Map<string, { t: number; amount: number; n: number; label: string }>()
    for (const m of aheadSorted) {
      const k = m.date.toDateString()
      const d = byDay.get(k) ?? { t: Math.max(+m.date, now), amount: 0, n: 0, label: m.label }
      d.amount += m.amount; d.n++; byDay.set(k, d)
    }
    const heavy = [...byDay.values()].sort((a, b) => a.amount - b.amount)[0]
    const big = [...pastSorted].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 2)
    const marks = [
      ...big.map((m) => ({ t: +m.date, v: m.amount, title: m.label, tone: m.amount >= 0 ? 'text-pos' : 'text-hot-fg' })),
      ...(heavy ? [{ t: heavy.t, v: heavy.amount, title: heavy.n > 1 ? `${format(new Date(heavy.t), 'd MMM', { locale: es })} · ${heavy.n} fijos` : heavy.label, tone: 'text-sun' }] : []),
    ].sort((a, b) => a.t - b.t).map((m, i) => {
      const pts = [...solid, ...dashed].filter((p) => p[0] <= m.t)
      const v = pts.length ? pts[pts.length - 1][1] : opening
      return { ...m, n: i + 1, left: (x(m.t) / W) * 100, top: (y(v) / H) * 100 }
    })

    return { solid: path(solid), dashed: path(dashed), area: `${path(solid)} L${x(now)},${H} L0,${H} Z`, areaAhead: `${path(dashed)} L${W},${H} L${x(now)},${H} Z`, nowX: x(now), zeroY: y(0), lo, marks, endBalance, bal }
  }, [start, end, today, cash, past, ahead, reserved])

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => new Date(start.getTime() + f * (end.getTime() - start.getTime() - DAY)))

  return (
    <section aria-label="Tu saldo a lo largo del período" className="relative overflow-hidden rounded-3xl border border-line bg-s1 p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-t2">Hoy tienes</p>
          <p className="font-display text-3xl font-bold tabular-nums text-t1 sm:text-4xl">{formatCOP(model.bal)}</p>
          <p className="text-xs text-t2">
            Llegarías al {format(end, "d 'de' MMM", { locale: es })} con{' '}
            <b className={model.endBalance < 0 ? 'text-danger' : 'text-pos'}>{model.endBalance < 0 ? '−' : ''}{formatCOP(Math.abs(model.endBalance))}</b>
            {reserved > 0 && <> · ya descontado lo reservado ({formatCOP(reserved)})</>}
          </p>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-t2">
          <li className="flex items-center gap-1.5"><span className="h-1 w-5 rounded-full bg-acc-fg" aria-hidden="true" />Lo que pasó</li>
          <li className="flex items-center gap-1.5"><span className="h-0 w-5 border-t-2 border-dashed border-sun" aria-hidden="true" />Lo que viene</li>
          <li className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-coral" aria-hidden="true" />Hoy</li>
        </ul>
      </div>

      <div className="relative mt-4 h-[130px] sm:h-[150px]">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="river-past" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="rgb(var(--acc-fg))" stopOpacity="0.45" /><stop offset="1" stopColor="rgb(var(--acc-fg))" stopOpacity="0" /></linearGradient>
            <linearGradient id="river-ahead" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="rgb(var(--sun))" stopOpacity="0.25" /><stop offset="1" stopColor="rgb(var(--sun))" stopOpacity="0" /></linearGradient>
          </defs>
          {model.lo < 0 && <line x1="0" x2={W} y1={model.zeroY} y2={model.zeroY} stroke="rgb(var(--danger))" strokeOpacity="0.5" strokeDasharray="4 6" vectorEffect="non-scaling-stroke" />}
          <path d={model.area} fill="url(#river-past)" />
          <path d={model.areaAhead} fill="url(#river-ahead)" />
          <path d={model.solid} fill="none" stroke="rgb(var(--acc-fg))" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <path d={model.dashed} fill="none" stroke="rgb(var(--sun))" strokeWidth="2.5" strokeDasharray="7 6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <line x1={model.nowX} x2={model.nowX} y1="0" y2={H} stroke="rgb(var(--coral))" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {model.marks.map((m) => (
          <span
            key={m.n}
            className="pointer-events-none absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-s1 bg-t1 text-[11px] font-bold text-canvas shadow-card"
            style={{ left: `${m.left}%`, top: `${m.top}%` }}
            aria-hidden="true"
          >
            {m.n}
          </span>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-t3">
        {ticks.map((t, i) => <span key={i}>{format(t, 'd MMM', { locale: es })}</span>)}
      </div>
      {model.marks.length > 0 && (
        <ol className="mt-3 flex flex-wrap gap-2">
          {model.marks.map((m) => (
            <li key={m.n} className="flex min-w-0 items-center gap-2 rounded-full border border-line bg-s2 py-1 pl-1 pr-3 text-xs">
              <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-t1 text-[11px] font-bold text-canvas">{m.n}</span>
              <b className={`font-display ${m.tone}`}>{m.v >= 0 ? '+' : '−'}{formatCOP(Math.abs(m.v))}</b>
              <span className="truncate text-t2">{m.title}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
