import { useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts'
import { ChevronRight, Layers, ListTree, ReceiptText, X } from 'lucide-react'
import { formatCOP } from '@/shared'
import { KIND_LABEL, categoryLabel, lastClosedIndex, groupSpends, keysOf, type Group, type Level, type Names, type ReportPeriod, type Spend, type SpendKind } from '@/lib/reports'
import { CAT, CHART, Card, Change, DataTable, Empty, KIND_COLOR, Legend, OTHER, SURFACE, Segmented, TooltipBox, compactCOP, pct } from './kit'

type Top = 'kind' | 'category' | 'tag' | 'account'

/** Each way of looking at the spending goes from its most general level down to every movement. */
const HIERARCHY: Record<Top, Level[]> = {
  kind: ['kind', 'category', 'concept', 'movement'],
  category: ['category', 'concept', 'movement'],
  tag: ['tag', 'category', 'concept', 'movement'],
  account: ['account', 'kind', 'concept', 'movement'],
}
const LEVEL_LABEL: Record<Level, string> = { kind: 'Tipo', category: 'Categoría', tag: 'Etiqueta', account: 'Cuenta', concept: 'Concepto', movement: 'Movimiento' }
const LEVEL_PLURAL: Record<Level, string> = { kind: 'Tipos de gasto', category: 'Categorías', tag: 'Etiquetas', account: 'Cuentas', concept: 'Conceptos', movement: 'Movimientos' }
const TOP_OPTIONS: { value: Top; label: string }[] = [
  { value: 'kind', label: 'Por tipo de gasto' },
  { value: 'category', label: 'Por categoría' },
  { value: 'tag', label: 'Por etiqueta' },
  { value: 'account', label: 'Por cuenta' },
]
/** Groups drawn with their own color; the rest fold into "Otros". */
const MAX_SERIES = CAT.length

interface Step { level: Level; key: string; label: string }

const matches = (s: Spend, path: Step[]) => path.every((st) => keysOf(s, st.level).includes(st.key))

export function SpendExplorer({ periods, names, focus, onFocus, tagColor }: {
  periods: ReportPeriod[]
  names: Names
  /** One period picked (index in `periods`), or null for the whole range. */
  focus: number | null
  onFocus: (i: number | null) => void
  tagColor: (id: string) => string | undefined
}) {
  const [top, setTop] = useState<Top>('kind')
  const [path, setPath] = useState<Step[]>([])
  const [depth, setDepth] = useState(0)
  const levels = HIERARCHY[top]
  const level = levels[Math.max(depth, path.length)]
  useEffect(() => { setPath([]); setDepth(0) }, [top])

  // the spends inside the path, per period
  const scoped = useMemo(() => periods.map((p) => ({ ...p, spends: p.spends.filter((s) => matches(s, path)) })), [periods, path])
  const groups = useMemo(() => groupSpends(scoped, level, names), [scoped, level, names])

  // colors follow each group (worked out over the whole range, so picking a period does not repaint them)
  const color = useMemo(() => {
    const map = new Map<string, string>()
    groups.slice(0, MAX_SERIES).forEach((g, i) => {
      map.set(g.key, level === 'kind' ? KIND_COLOR[g.key as SpendKind] : level === 'tag' ? tagColor(g.key) ?? CAT[i] : CAT[i])
    })
    return (key: string) => map.get(key) ?? OTHER
  }, [groups, level, tagColor])

  const shown = level === 'movement' ? [] : groups.slice(0, MAX_SERIES)
  const folded = level === 'movement' ? [] : groups.slice(MAX_SERIES)
  const chartRows = scoped.map((p, i) => {
    const row: Record<string, any> = { label: p.label, range: p.range, index: i, current: p.current, total: 0 }
    for (const g of shown) row[g.key] = g.byPeriod[i]
    row.__other = folded.reduce((s, g) => s + g.byPeriod[i], 0)
    row.total = level === 'movement' ? p.spends.reduce((s, x) => s + x.amount, 0) : shown.reduce((s, g) => s + g.byPeriod[i], 0) + row.__other
    return row
  })

  // the ranking: the whole range, or only the period picked
  const ranked: Group[] = useMemo(() => {
    if (focus === null) return groups
    return groupSpends([scoped[focus]], level, names).map((g) => ({ ...g, byPeriod: groups.find((x) => x.key === g.key)?.byPeriod ?? g.byPeriod }))
  }, [focus, groups, scoped, level, names])
  const rankTotal = ranked.reduce((s, g) => s + g.total, 0)
  const multiTag = level === 'tag' && scoped.some((p) => p.spends.some((s) => s.tagIds.length > 1))

  function drill(g: Group) {
    if (level === 'movement') return
    const idx = levels.indexOf(level)
    setPath([...path, { level, key: g.key, label: g.label }])
    setDepth(idx + 1)
  }
  function jump(i: number) { setPath(path.slice(0, i)); setDepth(i) }

  const movements = level === 'movement'
    ? (focus === null ? scoped.flatMap((p) => p.spends) : scoped[focus].spends).slice().sort((a, b) => b.date.getTime() - a.date.getTime())
    : []

  function Tip({ active, payload }: TooltipProps<number, string>) {
    const r = active ? (payload?.[0]?.payload as Record<string, any> | undefined) : undefined
    if (!r) return null
    const rows = level === 'movement'
      ? [{ name: 'Total', value: formatCOP(r.total), strong: true }]
      : [
        ...shown.filter((g) => r[g.key] > 0).map((g) => ({ color: color(g.key), name: g.label, value: formatCOP(r[g.key]) })),
        ...(r.__other > 0 ? [{ color: OTHER, name: `Otros (${folded.length})`, value: formatCOP(r.__other) }] : []),
      ]
    return <TooltipBox title={`${r.range}${r.current ? ' · en curso' : ''}`} rows={rows} footer={level === 'movement' ? 'Toca para ver solo este período' : <span>Total <b className="font-mono text-[#f3f5f6]">{formatCOP(r.total)}</b> · toca para ver este período</span>} />
  }

  const totalAll = chartRows.reduce((s, r) => s + r.total, 0)

  return (
    <div className="space-y-4">
      <Card
        title="Explorador de gastos"
        subtitle="Elige cómo agrupar y qué tan detallado verlo. Toca una barra o una fila para bajar un nivel."
        icon={ListTree}
        tone={CAT[1]}
        actions={<Segmented label="Agrupar" value={top} options={TOP_OPTIONS} onChange={setTop} size="sm" />}
      >
        {/* level of detail: from the most general to every movement */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[11px] font-semibold text-[#cfd9e0]">Nivel de detalle</span>
          <Segmented
            label="Nivel de detalle"
            value={levels.indexOf(level)}
            onChange={(i) => (i < path.length ? jump(i) : setDepth(i))}
            options={levels.map((l, i) => ({ value: i, label: LEVEL_LABEL[l], title: i === 0 ? 'Lo más general' : i === levels.length - 1 ? 'Lo más detallado' : undefined }))}
            size="sm"
          />
          <span className="text-[10px] text-[#8b93a1]">general → detallado</span>
        </div>

        {/* where we are */}
        <nav aria-label="Ruta" className="flex flex-wrap items-center gap-1 text-xs">
          <button type="button" onClick={() => jump(0)} className={clsx('px-2 py-1 rounded-lg font-semibold', path.length ? 'text-brand-300 hover:bg-white/5' : 'text-[#f3f5f6] bg-white/[0.06]')}>Todos los gastos</button>
          {path.map((st, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              <ChevronRight size={13} className="text-[#8b93a1]" aria-hidden="true" />
              <button type="button" onClick={() => jump(i + 1)} className={clsx('px-2 py-1 rounded-lg font-semibold max-w-[200px] truncate', i === path.length - 1 ? 'text-[#f3f5f6] bg-white/[0.06]' : 'text-brand-300 hover:bg-white/5')}>
                <span className="text-[#8b93a1] font-normal">{LEVEL_LABEL[st.level]}:</span> {st.label}
              </button>
            </span>
          ))}
          {focus !== null && (
            <button type="button" onClick={() => onFocus(null)} className="ml-auto inline-flex items-center gap-1 rounded-full border border-brand-500/40 bg-brand-500/15 px-2.5 py-1 text-[11px] font-semibold text-brand-300 hover:bg-brand-500/25">
              Solo {periods[focus]?.label} <X size={12} aria-hidden="true" /><span className="sr-only">Quitar filtro de período</span>
            </button>
          )}
        </nav>

        {totalAll === 0 ? (
          <Empty icon={Layers}>No hay gastos aquí en el rango elegido.</Empty>
        ) : (
          <>
            {level !== 'movement' && (
              <Legend items={[...shown.map((g) => ({ label: g.label, color: color(g.key) })), ...(folded.length ? [{ label: `Otros (${folded.length})`, color: OTHER }] : [])]} />
            )}
            <div className="h-[260px] w-full min-w-0" role="img" aria-label={`Gasto por período agrupado por ${LEVEL_LABEL[level].toLowerCase()}. ${chartRows.map((r) => `${r.label}: ${formatCOP(r.total)}`).join('; ')}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="26%" style={{ cursor: 'pointer' }}
                  onClick={(s) => { const r = s?.activePayload?.[0]?.payload as { index: number } | undefined; if (r) onFocus(focus === r.index ? null : r.index) }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="label" tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }} />
                  <YAxis tick={CHART.tick} tickLine={false} axisLine={false} width={52} tickFormatter={compactCOP} />
                  <Tooltip content={<Tip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} wrapperStyle={{ zIndex: 30, outline: 'none' }} />
                  {level === 'movement'
                    ? <Bar dataKey="total" name="Total" fill={CAT[1]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    : [...shown.map((g) => g.key), ...(folded.length ? ['__other'] : [])].map((k, i, all) => (
                      <Bar key={k} dataKey={k} stackId="s" fill={k === '__other' ? OTHER : color(k)} stroke={SURFACE} strokeWidth={2} maxBarSize={28}
                        radius={i === all.length - 1 ? [4, 4, 0, 0] : undefined} fillOpacity={1} />
                    ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            {focus !== null && <p className="text-[11px] text-[#cfd9e0] -mt-2">El gráfico muestra todos los períodos; la lista de abajo, solo <b className="text-[#f3f5f6]">{periods[focus]?.range}</b>.</p>}
          </>
        )}
      </Card>

      {totalAll > 0 && level !== 'movement' && (
        <Card
          title={`${LEVEL_PLURAL[level]}, de mayor a menor gasto`}
          subtitle={`${formatCOP(rankTotal)} en ${focus === null ? 'el rango' : periods[focus]?.label}${multiTag ? ' · un gasto con varias etiquetas cuenta en cada una' : ''}`}
          icon={Layers}
          tone={CAT[0]}
        >
          <ol className="space-y-1">
            {ranked.map((g) => {
              const c = color(g.key)
              const avg = g.byPeriod.reduce((s, x) => s + x, 0) / Math.max(1, g.byPeriod.length)
              const lastIdx = lastClosedIndex(periods)
              const now = focus ?? lastIdx
              const prev = now > 0 ? g.byPeriod.slice(0, now).reduce((s, x) => s + x, 0) / now : 0
              return (
                <li key={g.key}>
                  <button type="button" onClick={() => drill(g)} className="group w-full rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.04] focus-visible:bg-white/[0.06] transition-colors">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-[3px] flex-shrink-0" style={{ backgroundColor: c }} aria-hidden="true" />
                        <span className="truncate text-[13px] font-semibold text-[#f3f5f6]">{g.label}</span>
                        <span className="hidden sm:inline text-[11px] text-[#8b93a1] flex-shrink-0">{g.count} mov.</span>
                      </span>
                      <span className="flex items-center gap-2 flex-shrink-0">
                        <span className="font-mono text-[13px] font-bold text-[#f3f5f6]">{formatCOP(g.total)}</span>
                        <span className="w-10 text-right text-[11px] text-[#cfd9e0]">{pct(g.total, rankTotal)}%</span>
                        <ChevronRight size={14} className="text-[#8b93a1] group-hover:text-[#f3f5f6]" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div className="h-full rounded-full grow-x" style={{ width: `${Math.max(2, pct(g.total, ranked[0]?.total ?? 1))}%`, backgroundColor: c }} />
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[#cfd9e0]">
                      <span>promedio {formatCOP(Math.round(avg))} por período</span>
                      {now > 0 && <Change now={g.byPeriod[now]} before={prev} suffix={`en ${periods[now]?.label} que su promedio`} />}
                    </div>
                  </button>
                </li>
              )
            })}
          </ol>
          <DataTable caption="Gasto por grupo y período" head={[LEVEL_LABEL[level], ...periods.map((p) => p.label), 'Total']}
            rows={groups.map((g) => [g.label, ...g.byPeriod, g.total])} />
        </Card>
      )}

      {level === 'movement' && movements.length > 0 && (
        <Card title="Movimientos" subtitle={`${movements.length} movimientos · ${formatCOP(movements.reduce((s, m) => s + m.amount, 0))}`} icon={ReceiptText} tone={CAT[1]}>
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#cfd9e0]">
                  <th className="py-2 px-1 font-semibold">Fecha</th>
                  <th className="py-2 px-1 font-semibold">Concepto</th>
                  <th className="py-2 px-1 font-semibold hidden sm:table-cell">Tipo</th>
                  <th className="py-2 px-1 font-semibold hidden md:table-cell">Categoría</th>
                  <th className="py-2 px-1 font-semibold hidden md:table-cell">Cuenta</th>
                  <th className="py-2 px-1 font-semibold text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => (
                  <tr key={m.id} className="border-t border-white/[0.06]">
                    <td className="py-2 px-1 text-[#cfd9e0] whitespace-nowrap">{format(m.date, 'd MMM yy', { locale: es })}</td>
                    <td className="py-2 px-1 text-[#f3f5f6] font-medium">{m.concept}</td>
                    <td className="py-2 px-1 hidden sm:table-cell">
                      <span className="inline-flex items-center gap-1.5 text-[#d3dde3]"><span className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: KIND_COLOR[m.kind] }} aria-hidden="true" />{KIND_LABEL[m.kind]}</span>
                    </td>
                    <td className="py-2 px-1 text-[#d3dde3] hidden md:table-cell">{categoryLabel(m.category)}</td>
                    <td className="py-2 px-1 text-[#d3dde3] hidden md:table-cell">{m.accountId ? names.account(m.accountId) : '—'}</td>
                    <td className="py-2 px-1 text-right font-mono font-semibold text-[#f3f5f6] whitespace-nowrap">{formatCOP(m.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
