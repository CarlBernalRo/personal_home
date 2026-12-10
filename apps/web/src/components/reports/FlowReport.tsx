import { useMemo, type ReactNode } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts'
import { ArrowDownCircle, ArrowUpCircle, Lightbulb, PiggyBank, Scale, TrendingUp } from 'lucide-react'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { formatCOP } from '@/shared'
import { categoryLabel, lastClosedIndex, groupSpends, type Names, type ReportPeriod } from '@/lib/reports'
import { CAT, CHART, POLARITY, Card, Change, DataTable, Empty, FLOW, Kpi, Legend, SURFACE, TooltipBox, compactCOP, pct } from './kit'

/** Saved / short polarity: two hues that read as opposite, always with a sign and a word. */
const POLE = { up: POLARITY.positive, down: POLARITY.negative }

interface Row { label: string; range: string; income: number; spent: number; left: number; current: boolean; index: number }

function FlowTip({ active, payload }: TooltipProps<number, string>) {
  const r = active ? (payload?.[0]?.payload as Row | undefined) : undefined
  if (!r) return null
  return (
    <TooltipBox
      title={`${r.range}${r.current ? ' · en curso' : ''}`}
      rows={[
        { color: FLOW.income, name: 'Ingresos', value: formatCOP(r.income) },
        { color: FLOW.spent, name: 'Gastos', value: formatCOP(r.spent) },
      ]}
      footer={<span>{r.left >= 0 ? 'Te sobró' : 'Te faltó'} <b className="font-mono text-[#f3f5f6]">{formatCOP(Math.abs(r.left))}</b> · toca para ver el detalle</span>}
    />
  )
}

/**
 * The big picture: what came in against what went out in each pay period, what was left, and a few sentences that
 * point at what changed. Tapping a period opens it in the expense explorer.
 */
export function FlowReport({ periods, names, onOpenPeriod }: { periods: ReportPeriod[]; names: Names; onOpenPeriod: (index: number) => void }) {
  const money = useMoneyMask()
  const rows = useMemo<Row[]>(() => periods.map((p, index) => ({ label: p.label, range: p.range, income: p.income, spent: p.spent, left: p.income - p.spent, current: p.current, index })), [periods])

  const income = rows.reduce((s, r) => s + r.income, 0)
  const spent = rows.reduce((s, r) => s + r.spent, 0)
  const closed = rows.filter((r) => !r.current)
  const last = closed[closed.length - 1]
  const before = closed.slice(0, -1)
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
  const savingRate = pct(income - spent, income)

  // ── What stands out ──
  const insights = useMemo(() => {
    const out: ReactNode[] = []
    if (periods.length === 0) return out
    const cats = groupSpends(periods, 'category', names)
    if (cats[0]) out.push(<>Lo que más pesa es <b>{cats[0].label}</b>: {formatCOP(cats[0].total)}, el {pct(cats[0].total, spent)}% de todo lo gastado.</>)
    // the category that grew the most in the last closed period against the average of the earlier ones
    const lastIdx = lastClosedIndex(periods)
    if (lastIdx > 0) {
      let best: { label: string; diff: number; now: number } | null = null
      for (const c of cats) {
        const prev = avg(c.byPeriod.slice(0, lastIdx))
        const now = c.byPeriod[lastIdx]
        if (prev > 0 && now - prev > (best?.diff ?? 0) && now > prev * 1.15) best = { label: c.label, diff: now - prev, now }
      }
      if (best) out.push(<>En {periods[lastIdx].label} <b>{best.label}</b> subió {formatCOP(best.diff)} frente a su promedio (gastaste {formatCOP(best.now)}).</>)
    }
    const all = periods.flatMap((p) => p.spends)
    const top = all.reduce<typeof all[number] | null>((m, s) => (!m || s.amount > m.amount ? s : m), null)
    if (top) out.push(<>El gasto más grande fue <b>{top.concept}</b> ({categoryLabel(top.category)}) por {formatCOP(top.amount)}, el {format(top.date, "d 'de' MMMM", { locale: es })}.</>)
    const short = rows.filter((r) => !r.current && r.left < 0)
    if (short.length) out.push(`En ${short.length} de ${closed.length} períodos cerrados gastaste más de lo que entró (${short.map((r) => r.label).join(', ')}).`)
    else if (closed.length) out.push('En todos los períodos cerrados te sobró dinero. ¡Bien!')
    const dayAvg = closed.length ? avg(closed.map((r) => r.spent)) / 30 : 0
    if (dayAvg > 0) out.push(`En promedio gastas unos ${formatCOP(Math.round(dayAvg))} al día.`)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periods, names, spent])

  if (!rows.some((r) => r.income > 0 || r.spent > 0)) return <Card title="Flujo de dinero"><Empty icon={Scale}>Todavía no hay ingresos ni gastos en este rango.</Empty></Card>

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stagger">
        <Kpi icon={ArrowDownCircle} tone={FLOW.income} label="Ingresos del rango" value={money(income)}
          hint={last ? <Change now={last.income} before={avg(before.map((r) => r.income))} invert suffix="en el último período" /> : undefined} />
        <Kpi icon={ArrowUpCircle} tone={FLOW.spent} label="Gastos del rango" value={formatCOP(spent)}
          hint={last ? <Change now={last.spent} before={avg(before.map((r) => r.spent))} suffix="en el último período" /> : undefined} />
        <Kpi icon={Scale} tone={income - spent >= 0 ? POLE.up : POLE.down} label={income - spent >= 0 ? 'Te sobró' : 'Te faltó'} value={money(Math.abs(income - spent))}
          hint={`promedio ${formatCOP(Math.round(Math.abs(avg(rows.map((r) => r.left)))))} por período`} />
        <Kpi icon={PiggyBank} tone={CAT[4]} label="Tasa de ahorro" value={income > 0 ? `${savingRate}%` : '—'} hint="de lo que entró, lo que no se gastó" />
      </div>

      <Card title="Ingresos frente a gastos" subtitle="Cada par de barras es un período de sueldo. Toca uno para ver en qué se fue." icon={TrendingUp} tone={FLOW.income}>
        <Legend items={[{ label: 'Ingresos', color: FLOW.income }, { label: 'Gastos', color: FLOW.spent }]} />
        <div className="h-[260px] w-full min-w-0" role="img" aria-label={`Ingresos y gastos por período. ${rows.map((r) => `${r.label}: ingresos ${formatCOP(r.income)}, gastos ${formatCOP(r.spent)}`).join('; ')}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="24%" barGap={2} style={{ cursor: 'pointer' }}
              onClick={(s) => { const r = s?.activePayload?.[0]?.payload as Row | undefined; if (r) onOpenPeriod(r.index) }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="label" tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }} />
              <YAxis tick={CHART.tick} tickLine={false} axisLine={false} width={52} tickFormatter={compactCOP} />
              <Tooltip content={<FlowTip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} wrapperStyle={{ zIndex: 30, outline: 'none' }} />
              <Bar dataKey="income" name="Ingresos" fill={FLOW.income} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="spent" name="Gastos" fill={FLOW.spent} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <DataTable caption="Ingresos y gastos por período" head={['Período', 'Ingresos', 'Gastos', 'Resultado']}
          rows={rows.map((r) => [`${r.label} (${r.range})${r.current ? ' · en curso' : ''}`, r.income, r.spent, r.left])} />
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Lo que quedó en cada período" subtitle="Arriba de la línea te sobró; abajo, gastaste más de lo que entró." icon={Scale} tone={POLE.up}>
          <Legend items={[{ label: 'Te sobró', color: POLE.up }, { label: 'Te faltó', color: POLE.down }]} />
          <div className="h-[220px] w-full min-w-0" role="img" aria-label={`Resultado por período. ${rows.map((r) => `${r.label}: ${r.left >= 0 ? 'sobró' : 'faltó'} ${formatCOP(Math.abs(r.left))}`).join('; ')}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="30%" style={{ cursor: 'pointer' }}
                onClick={(s) => { const r = s?.activePayload?.[0]?.payload as Row | undefined; if (r) onOpenPeriod(r.index) }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="label" tick={CHART.tick} tickLine={false} axisLine={false} />
                <YAxis tick={CHART.tick} tickLine={false} axisLine={false} width={52} tickFormatter={compactCOP} />
                <ReferenceLine y={0} stroke={CHART.axis} />
                <Tooltip content={<FlowTip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} wrapperStyle={{ zIndex: 30, outline: 'none' }} />
                <Bar dataKey="left" maxBarSize={26} stroke={SURFACE} strokeWidth={1}>
                  {rows.map((r) => <Cell key={r.index} fill={r.left >= 0 ? POLE.up : POLE.down} radius={(r.left >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4]) as any} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Lo más destacado" subtitle="Lectura rápida del rango elegido." icon={Lightbulb} tone={CAT[3]}>
          <ul className="space-y-2.5">
            {insights.map((t, i) => (
              <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-[#d3dde3]">
                <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#c98500] flex-shrink-0" aria-hidden="true" />
                <span className="[&_b]:text-[#f3f5f6] [&_b]:font-semibold">{t}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
