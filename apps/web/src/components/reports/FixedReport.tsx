import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts'
import { AlarmClock, CalendarCheck, CheckCircle2, ChevronRight, CircleDollarSign, Clock, XCircle } from 'lucide-react'
import { formatCOP } from '@/shared'
import { categoryLabel, type FixedOccurrence, type ReportPeriod } from '@/lib/reports'
import { CAT, CHART, STATUS, Card, DataTable, Empty, Kpi, Legend, SURFACE, Segmented, TooltipBox, pct } from './kit'

const STATE = {
  'on-time': { label: 'A tiempo', color: STATUS.good, icon: CheckCircle2 },
  late: { label: 'Tarde', color: STATUS.warning, icon: AlarmClock },
  unpaid: { label: 'Sin pagar', color: STATUS.critical, icon: XCircle },
  upcoming: { label: 'Por venir', color: STATUS.neutral, icon: Clock },
} as const
const ORDER = ['on-time', 'late', 'unpaid', 'upcoming'] as const

type By = 'category' | 'concept'
interface Agg { key: string; label: string; occ: FixedOccurrence[]; estimated: number; paid: number; onTime: number; late: number; unpaid: number; avgDelay: number | null }

function aggregate(occ: FixedOccurrence[], by: By): Agg[] {
  const map = new Map<string, FixedOccurrence[]>()
  for (const o of occ) {
    const k = by === 'category' ? o.category : o.feId
    map.set(k, [...(map.get(k) ?? []), o])
  }
  return [...map.entries()].map(([key, list]) => {
    const done = list.filter((o) => o.status === 'on-time' || o.status === 'late')
    const delays = done.map((o) => o.delay).filter((d): d is number => d !== null)
    return {
      key, occ: list, label: by === 'category' ? categoryLabel(key) : list[0].concept,
      estimated: done.reduce((s, o) => s + o.estimated, 0),
      paid: done.reduce((s, o) => s + o.paid, 0),
      onTime: list.filter((o) => o.status === 'on-time').length,
      late: list.filter((o) => o.status === 'late').length,
      unpaid: list.filter((o) => o.status === 'unpaid').length,
      avgDelay: delays.length ? delays.reduce((s, d) => s + d, 0) / delays.length : null,
    }
  }).sort((a, b) => b.paid + b.estimated - (a.paid + a.estimated))
}

/**
 * How the fixed bills went: how many were paid on time, late or not at all in each period, and for each category and
 * bill what was paid against what was estimated. From the category down to each month's payment.
 */
export function FixedReport({ periods, occurrences }: { periods: ReportPeriod[]; occurrences: FixedOccurrence[] }) {
  const [by, setBy] = useState<By>('category')
  const [open, setOpen] = useState<{ by: By; key: string; label: string } | null>(null)

  const rows = useMemo(() => periods.map((p) => {
    const list = occurrences.filter((o) => o.periodMonth === p.month)
    const r: Record<string, any> = { label: p.label, range: p.range, current: p.current }
    for (const s of ORDER) r[s] = list.filter((o) => o.status === s).length
    return r
  }), [periods, occurrences])

  const due = occurrences.filter((o) => o.status !== 'upcoming')
  const onTime = due.filter((o) => o.status === 'on-time').length
  const late = due.filter((o) => o.status === 'late')
  const unpaid = due.filter((o) => o.status === 'unpaid')
  const paidList = due.filter((o) => o.status === 'on-time' || o.status === 'late')
  const estimated = paidList.reduce((s, o) => s + o.estimated, 0)
  const paid = paidList.reduce((s, o) => s + o.paid, 0)

  const scoped = open ? occurrences.filter((o) => (open.by === 'category' ? o.category : o.feId) === open.key) : occurrences
  const level: By | 'occ' = !open ? by : open.by === 'category' ? 'concept' : 'occ'
  const aggs = useMemo(() => (level === 'occ' ? [] : aggregate(scoped, level)), [scoped, level])

  if (occurrences.length === 0) return <Card title="Gastos fijos"><Empty icon={CalendarCheck}>No hay gastos fijos en este rango.</Empty></Card>

  function Tip({ active, payload }: TooltipProps<number, string>) {
    const r = active ? (payload?.[0]?.payload as Record<string, any> | undefined) : undefined
    if (!r) return null
    return <TooltipBox title={`${r.range}${r.current ? ' · en curso' : ''}`} rows={ORDER.filter((s) => r[s] > 0).map((s) => ({ color: STATE[s].color, name: STATE[s].label, value: `${r[s]} pago${r[s] === 1 ? '' : 's'}` }))} />
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stagger">
        <Kpi icon={CheckCircle2} tone={STATE['on-time'].color} label="Pagados a tiempo" value={`${pct(onTime, due.length)}%`} hint={`${onTime} de ${due.length} que ya vencieron`} />
        <Kpi icon={AlarmClock} tone={STATE.late.color} label="Pagados tarde" value={late.length}
          hint={late.length ? `en promedio ${Math.round(late.reduce((s, o) => s + (o.delay ?? 0), 0) / late.length)} días después` : 'ninguno, ¡bien!'} />
        <Kpi icon={XCircle} tone={STATE.unpaid.color} label="Vencidos sin pagar" value={unpaid.length} hint={unpaid.length ? formatCOP(unpaid.reduce((s, o) => s + o.estimated, 0)) + ' estimado' : 'estás al día'} />
        <Kpi icon={CircleDollarSign} tone={CAT[0]} label="Pagado vs. estimado" value={formatCOP(paid)}
          hint={estimated > 0 ? `${paid >= estimated ? '+' : '−'}${formatCOP(Math.abs(paid - estimated))} (${paid >= estimated ? 'más' : 'menos'} que lo estimado)` : undefined} />
      </div>

      <Card title="Puntualidad por período" subtitle="Cuántos pagos fijos hubo en cada período y cómo se pagaron." icon={CalendarCheck} tone={STATE['on-time'].color}>
        <Legend items={ORDER.map((s) => ({ label: STATE[s].label, color: STATE[s].color }))} />
        <div className="h-[230px] w-full min-w-0" role="img" aria-label={`Pagos fijos por período. ${rows.map((r) => `${r.label}: ${ORDER.map((s) => `${r[s]} ${STATE[s].label.toLowerCase()}`).join(', ')}`).join('; ')}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="26%">
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="label" tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }} />
              <YAxis tick={CHART.tick} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} wrapperStyle={{ zIndex: 30, outline: 'none' }} />
              {ORDER.map((s, i) => <Bar key={s} dataKey={s} stackId="s" fill={STATE[s].color} stroke={SURFACE} strokeWidth={2} maxBarSize={28} radius={i === ORDER.length - 1 ? [4, 4, 0, 0] : undefined} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <DataTable caption="Pagos fijos por período" head={['Período', ...ORDER.map((s) => STATE[s].label)]} rows={rows.map((r) => [r.label, ...ORDER.map((s) => String(r[s]))])} />
      </Card>

      <Card
        title="Detalle de los fijos"
        subtitle={level === 'occ' ? 'Cada mes de este gasto: cuándo vencía, cuándo se pagó y por cuánto.' : 'Lo pagado frente a lo estimado. Toca una fila para bajar un nivel.'}
        icon={CircleDollarSign}
        tone={CAT[0]}
        actions={!open ? <Segmented label="Ver por" size="sm" value={by} onChange={setBy} options={[{ value: 'category', label: 'Categoría' }, { value: 'concept', label: 'Concepto' }]} /> : undefined}
      >
        <nav aria-label="Ruta" className="flex flex-wrap items-center gap-1 text-xs -mt-1">
          <button type="button" onClick={() => setOpen(null)} className={clsx('px-2 py-1 rounded-lg font-semibold', open ? 'text-brand-300 hover:bg-white/5' : 'text-[#f3f5f6] bg-white/[0.06]')}>Todos los fijos</button>
          {open && <><ChevronRight size={13} className="text-[#8b93a1]" aria-hidden="true" /><span className="px-2 py-1 rounded-lg font-semibold text-[#f3f5f6] bg-white/[0.06]">{open.label}</span></>}
        </nav>

        {level === 'occ' ? (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#cfd9e0]">
                  <th className="py-2 px-1 font-semibold">Mes</th><th className="py-2 px-1 font-semibold">Vencía</th><th className="py-2 px-1 font-semibold">Pagado el</th>
                  <th className="py-2 px-1 font-semibold">Estado</th><th className="py-2 px-1 font-semibold text-right">Estimado</th><th className="py-2 px-1 font-semibold text-right">Pagado</th>
                </tr>
              </thead>
              <tbody>
                {[...scoped].sort((a, b) => b.occMonth.localeCompare(a.occMonth)).map((o) => {
                  const st = STATE[o.status]
                  const Icon = st.icon
                  return (
                    <tr key={o.occMonth} className="border-t border-white/[0.06]">
                      <td className="py-2 px-1 text-[#f3f5f6] capitalize">{format(new Date(`${o.occMonth}-02`), 'MMM yyyy', { locale: es })}</td>
                      <td className="py-2 px-1 text-[#d3dde3]">{o.due ? format(o.due, 'd MMM', { locale: es }) : '—'}</td>
                      <td className="py-2 px-1 text-[#d3dde3]">{o.paidAt ? format(o.paidAt, 'd MMM', { locale: es }) : '—'}{o.paidByOther && <span className="text-[#8b93a1]"> · lo pagó otra persona del grupo</span>}</td>
                      <td className="py-2 px-1"><span className="inline-flex items-center gap-1 text-[#f3f5f6]"><Icon size={13} style={{ color: st.color }} aria-hidden="true" />{st.label}{o.status === 'late' && o.delay ? ` (${o.delay} d)` : ''}</span></td>
                      <td className="py-2 px-1 text-right font-mono text-[#d3dde3]">{formatCOP(o.estimated)}</td>
                      <td className="py-2 px-1 text-right font-mono font-semibold text-[#f3f5f6]">{o.status === 'on-time' || o.status === 'late' ? formatCOP(o.paid) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <ol className="space-y-1">
            {aggs.map((a) => {
              const diff = a.paid - a.estimated
              const total = a.onTime + a.late + a.unpaid
              return (
                <li key={a.key}>
                  <button type="button" onClick={() => setOpen({ by: level, key: a.key, label: a.label })} className="group w-full rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.04] transition-colors">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-[13px] font-semibold text-[#f3f5f6]">{a.label}</span>
                      <span className="flex items-center gap-2 flex-shrink-0">
                        <span className="font-mono text-[13px] font-bold text-[#f3f5f6]">{formatCOP(a.paid)}</span>
                        <ChevronRight size={14} className="text-[#8b93a1] group-hover:text-[#f3f5f6]" aria-hidden="true" />
                      </span>
                    </div>
                    {/* punctuality as a segmented bar (the same states and colors as the chart) */}
                    {total > 0 && (
                      <div className="mt-1.5 flex h-1.5 gap-[2px] rounded-full overflow-hidden" aria-hidden="true">
                        {(['on-time', 'late', 'unpaid'] as const).map((s) => {
                          const n = s === 'on-time' ? a.onTime : s === 'late' ? a.late : a.unpaid
                          return n > 0 ? <span key={s} className="h-full" style={{ width: `${(n / total) * 100}%`, backgroundColor: STATE[s].color }} /> : null
                        })}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[#cfd9e0]">
                      <span>{a.onTime} a tiempo · {a.late} tarde{a.unpaid ? ` · ${a.unpaid} sin pagar` : ''}</span>
                      {a.estimated > 0 && <span className={clsx(Math.abs(diff) / a.estimated < 0.03 ? '' : diff > 0 ? 'text-red-300' : 'text-emerald-300')}>
                        {Math.abs(diff) / a.estimated < 0.03 ? 'como lo estimado' : `${diff > 0 ? '+' : '−'}${formatCOP(Math.abs(diff))} vs. estimado`}
                      </span>}
                      {a.avgDelay !== null && a.late > 0 && <span>retraso promedio {Math.round(a.avgDelay)} d</span>}
                    </div>
                  </button>
                </li>
              )
            })}
          </ol>
        )}
      </Card>
    </div>
  )
}
