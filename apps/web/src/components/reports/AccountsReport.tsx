import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from 'recharts'
import { ChevronRight, Landmark } from 'lucide-react'
import { clsx } from 'clsx'
import { formatCOP } from '@/shared'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { NO_ACCOUNT, groupSpends, type Names, type ReportPeriod } from '@/lib/reports'
import { CHART, Card, DataTable, Empty, FLOW, Legend, TooltipBox, compactCOP, pct } from './kit'

interface Acc { key: string; label: string; inflow: number; outflow: number; byPeriod: { inflow: number; outflow: number }[] }

/**
 * Money in and out of each account in the range: incomes deposited and every spend paid from it. Picking an account
 * shows it period by period and what it paid for. Transfers between the user's own accounts are not counted (the money
 * does not leave them).
 */
export function AccountsReport({ periods, names }: { periods: ReportPeriod[]; names: Names }) {
  const money = useMoneyMask()
  const [picked, setPicked] = useState<string | null>(null)

  const accounts = useMemo<Acc[]>(() => {
    const map = new Map<string, Acc>()
    const get = (key: string) => {
      let a = map.get(key)
      if (!a) { a = { key, label: key === NO_ACCOUNT ? 'Sin cuenta' : names.account(key), inflow: 0, outflow: 0, byPeriod: periods.map(() => ({ inflow: 0, outflow: 0 })) }; map.set(key, a) }
      return a
    }
    periods.forEach((p, i) => {
      for (const x of p.inflows) { const a = get(x.accountId || NO_ACCOUNT); a.inflow += x.amount; a.byPeriod[i].inflow += x.amount }
      for (const s of p.spends) { const a = get(s.accountId || NO_ACCOUNT); a.outflow += s.amount; a.byPeriod[i].outflow += s.amount }
    })
    return [...map.values()].sort((a, b) => b.inflow + b.outflow - (a.inflow + a.outflow))
  }, [periods, names])

  const current = accounts.find((a) => a.key === picked) ?? null
  const chartRows = current
    ? periods.map((p, i) => ({ label: p.label, range: p.range, inflow: current.byPeriod[i].inflow, outflow: current.byPeriod[i].outflow }))
    : accounts.map((a) => ({ label: a.label, range: a.label, inflow: a.inflow, outflow: a.outflow, key: a.key }))
  const cats = useMemo(() => (current ? groupSpends(periods.map((p) => ({ spends: p.spends.filter((s) => (s.accountId || NO_ACCOUNT) === current.key) })), 'category', names) : []), [current, periods, names])
  const catTotal = cats.reduce((s, c) => s + c.total, 0)

  if (accounts.length === 0) return <Card title="Cuentas"><Empty icon={Landmark}>No hay movimientos en tus cuentas en este rango.</Empty></Card>

  function Tip({ active, payload }: TooltipProps<number, string>) {
    const r = active ? (payload?.[0]?.payload as typeof chartRows[number] | undefined) : undefined
    if (!r) return null
    return (
      <TooltipBox title={r.range} rows={[{ color: FLOW.income, name: 'Entró', value: formatCOP(r.inflow) }, { color: FLOW.spent, name: 'Salió', value: formatCOP(r.outflow) }]}
        footer={<span>Neto <b className="font-mono text-[#f3f5f6]">{r.inflow - r.outflow >= 0 ? '+' : '−'}{formatCOP(Math.abs(r.inflow - r.outflow))}</b>{!current && ' · toca para ver esta cuenta'}</span>} />
    )
  }

  return (
    <div className="space-y-4">
      <Card
        title={current ? `${current.label}, período a período` : 'Entradas y salidas por cuenta'}
        subtitle={current ? 'Lo que entró y lo que se pagó desde esta cuenta en cada período.' : 'Ingresos depositados y gastos pagados desde cada cuenta. Toca una para verla en detalle.'}
        icon={Landmark}
        tone={FLOW.income}
      >
        <nav aria-label="Ruta" className="flex flex-wrap items-center gap-1 text-xs -mt-1">
          <button type="button" onClick={() => setPicked(null)} className={clsx('px-2 py-1 rounded-lg font-semibold', current ? 'text-brand-300 hover:bg-white/5' : 'text-[#f3f5f6] bg-white/[0.06]')}>Todas las cuentas</button>
          {current && <><ChevronRight size={13} className="text-[#8b93a1]" aria-hidden="true" /><span className="px-2 py-1 rounded-lg font-semibold text-[#f3f5f6] bg-white/[0.06]">{current.label}</span></>}
        </nav>
        <Legend items={[{ label: 'Entró', color: FLOW.income }, { label: 'Salió', color: FLOW.spent }]} />
        <div className="h-[260px] w-full min-w-0" role="img" aria-label={`Entradas y salidas. ${chartRows.map((r) => `${r.label}: entró ${formatCOP(r.inflow)}, salió ${formatCOP(r.outflow)}`).join('; ')}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartRows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="24%" barGap={2} style={{ cursor: current ? 'default' : 'pointer' }}
              onClick={(s) => { const r = s?.activePayload?.[0]?.payload as { key?: string } | undefined; if (!current && r?.key) setPicked(r.key) }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="label" tick={CHART.tick} tickLine={false} axisLine={{ stroke: CHART.axis }} interval={0} tickFormatter={(v: string) => (v.length > 12 ? v.slice(0, 11) + '…' : v)} />
              <YAxis tick={CHART.tick} tickLine={false} axisLine={false} width={52} tickFormatter={compactCOP} />
              <Tooltip content={<Tip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} wrapperStyle={{ zIndex: 30, outline: 'none' }} />
              <Bar dataKey="inflow" name="Entró" fill={FLOW.income} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="outflow" name="Salió" fill={FLOW.spent} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <DataTable caption="Entradas y salidas" head={[current ? 'Período' : 'Cuenta', 'Entró', 'Salió', 'Neto']} rows={chartRows.map((r) => [r.label, r.inflow, r.outflow, r.inflow - r.outflow])} />
        <p className="text-[11px] text-[#8b93a1]">Los traslados entre tus propias cuentas no se cuentan: ese dinero no sale de tus manos.</p>
      </Card>

      {!current ? (
        <Card title="Resumen por cuenta" icon={Landmark} tone={FLOW.income}>
          <ol className="space-y-1">
            {accounts.map((a) => {
              const net = a.inflow - a.outflow
              return (
                <li key={a.key}>
                  <button type="button" onClick={() => setPicked(a.key)} className="group w-full rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.04] transition-colors flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-[#f3f5f6]">{a.label}</span>
                      <span className="block text-[11px] text-[#cfd9e0]">entró {money(a.inflow)} · salió {formatCOP(a.outflow)}</span>
                    </span>
                    <span className="flex items-center gap-2 flex-shrink-0">
                      <span className="font-mono text-[13px] font-bold text-[#f3f5f6]">{net >= 0 ? '+' : '−'}{money(Math.abs(net))}</span>
                      <ChevronRight size={14} className="text-[#8b93a1] group-hover:text-[#f3f5f6]" aria-hidden="true" />
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </Card>
      ) : (
        <Card title={`En qué se usó ${current.label}`} subtitle={`${formatCOP(catTotal)} pagados desde esta cuenta en el rango`} icon={Landmark} tone={FLOW.spent}>
          {cats.length === 0 ? <Empty icon={Landmark}>No se pagó nada desde esta cuenta.</Empty> : (
            <ol className="space-y-2">
              {cats.map((c) => (
                <li key={c.key}>
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="truncate font-semibold text-[#f3f5f6]">{c.label}</span>
                    <span className="flex-shrink-0"><span className="font-mono font-bold text-[#f3f5f6]">{formatCOP(c.total)}</span> <span className="text-[11px] text-[#cfd9e0]">{pct(c.total, catTotal)}%</span></span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div className="h-full rounded-full grow-x" style={{ width: `${Math.max(2, pct(c.total, cats[0].total))}%`, backgroundColor: FLOW.spent }} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}
    </div>
  )
}
