import { useMemo, useState } from 'react'
import { CalendarCheck, ChevronRight, Lock, PiggyBank, Repeat, ShoppingBag, TriangleAlert, Wallet, type LucideIcon } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { FIXED_EXPENSE_CATEGORIES, PERSONAL_CATEGORIES } from '@/shared'
import { DetailModal, type Detail } from './DetailModal'
import { clsx } from 'clsx'
import type { DashboardData } from '@/hooks/useDashboardData'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { DashCard, EmptyNote, SERIES } from './shared'

interface Part {
  key: string
  label: string
  value: number
  color: string
}

type SliceKey = 'fixed' | 'additional' | 'occasional' | 'reserved' | 'left'

const SLICE: Record<SliceKey, { icon: LucideIcon; list: string; note?: string }> = {
  fixed: { icon: CalendarCheck, list: 'Gastos fijos del período', note: 'Incluye lo ya pagado y lo que falta por pagar en este período.' },
  additional: { icon: ShoppingBag, list: 'Gastos adicionales' },
  occasional: { icon: Repeat, list: 'Gastos de tus ocasionales' },
  reserved: { icon: Lock, list: 'Apartado por ocasional', note: 'Es lo que aún no gastas de tus presupuestos ocasionales; sigue disponible hasta que cierre el período.' },
  left: { icon: PiggyBank, list: 'Cómo se llega a esta cifra' },
}

/** Executive BI Donut + tabular breakdown of where the period's money went. */
export function SalarySplit({ ledger, income, split }: Pick<DashboardData, 'ledger' | 'income' | 'split'>) {
  const formatCOP = useMoneyMask()
  const [active, setActive] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)

  const model = useMemo(() => {
    if (!ledger) return null
    const parts: Part[] = [
      { key: 'fixed', label: 'Gastos fijos', value: ledger.committed, color: SERIES.fixed },
      { key: 'additional', label: 'Adicionales', value: ledger.additionalSpent, color: SERIES.additional },
      { key: 'occasional', label: 'Ocasionales', value: ledger.variableSpent, color: SERIES.occasional },
      { key: 'reserved', label: 'Reservado', value: ledger.variableReserved, color: SERIES.reserved },
      { key: 'left', label: 'Te queda', value: Math.max(0, ledger.remaining), color: SERIES.left },
    ]
    const used = parts.reduce((s, p) => s + p.value, 0)
    const available = income + ledger.carryIn
    const whole = Math.max(used, available)
    return { parts, whole, overrun: ledger.remaining < 0 ? -ledger.remaining : 0, available }
  }, [ledger, income])

  if (!model || model.whole <= 0) {
    return (
      <DashCard title="¿A dónde se fue el sueldo?" eyebrow="Distribución del período" info="Cómo se reparte tu sueldo del período: fijos, gastos adicionales, ocasionales, lo reservado y lo que te queda." icon={Wallet} tone={SERIES.left}>
        <EmptyNote icon={Wallet}>Confirma tu sueldo para ver cómo se reparte el período.</EmptyNote>
      </DashCard>
    )
  }

  const { parts, whole, overrun, available } = model
  const shown = parts.filter((p) => p.value > 0)
  const pct = (v: number) => (v / whole) * 100
  const activePart = active ? parts.find((p) => p.key === active) : null

  function show(p: Part) {
    if (!ledger) return
    const key = p.key as SliceKey
    const meta = SLICE[key]
    const base: Omit<Detail, 'rows'> = {
      title: p.label, caption: p.label, tone: p.color, icon: meta.icon, listTitle: meta.list, note: meta.note,
      share: { pct: Math.round(pct(p.value)), of: 'tu base disponible' },
    }
    if (key === 'left') {
      const math = [
        { key: 'salary', label: 'Sueldo', amount: income - ledger.extraTotal, color: SERIES.income },
        { key: 'extra', label: 'Ingresos adicionales', amount: ledger.extraTotal, color: SERIES.income },
        { key: 'carry', label: ledger.carryIn >= 0 ? 'Sobrante del período anterior' : 'Déficit del período anterior', amount: ledger.carryIn, color: ledger.carryIn >= 0 ? SERIES.income : SERIES.negative },
        { key: 'fixed', label: 'Gastos fijos', amount: -ledger.committed, color: SERIES.fixed },
        { key: 'additional', label: 'Adicionales', amount: -ledger.additionalSpent, color: SERIES.additional },
        { key: 'occasional', label: 'Ocasionales', amount: -ledger.variableSpent, color: SERIES.occasional },
        { key: 'reserved', label: 'Reservado', amount: -ledger.variableReserved, color: SERIES.reserved },
      ]
      const short = ledger.remaining < 0
      setDetail({
        ...base, signed: true, total: ledger.remaining, rows: math.filter((r) => r.amount !== 0),
        caption: short ? 'Te falta' : 'Te queda', tone: short ? SERIES.negative : p.color,
        share: short ? undefined : base.share,
      })
      return
    }
    const catalog: readonly { id: string; label: string; icon: string; color: string }[] = key === 'fixed' ? FIXED_EXPENSE_CATEGORIES : PERSONAL_CATEGORIES
    setDetail({
      ...base,
      total: p.value,
      rows: split[key].map((x) => {
        const cat = catalog.find((c) => c.id === x.category) ?? catalog[catalog.length - 1]
        return {
          key: x.key, label: x.label, amount: x.amount, icon: cat.icon, color: cat.color,
          sub: [cat.label, x.date ? format(x.date, "d 'de' MMM", { locale: es }) : ''].filter(Boolean).join(' · '),
        }
      }),
    })
  }
  const clickable = (p: Part) => p.key === 'left' || p.value > 0

  // SVG Donut ring geometry (radius 50, circumference ≈ 314.16)
  const R = 50
  const C = 2 * Math.PI * R
  let acc = 0
  const slices = shown.map((p) => {
    const frac = p.value / whole
    const len = frac * C
    const offset = -acc * C
    acc += frac
    return { ...p, len, offset, share: Math.round(frac * 100) }
  })

  return (
    <DashCard
      title="¿A dónde se fue el sueldo?"
      eyebrow="Distribución del período"
      info="Cómo se reparte tu sueldo del período: fijos, gastos adicionales, ocasionales, lo reservado y lo que te queda."
      icon={Wallet}
      tone={SERIES.fixed}
    >
      {/* Top summary strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-white/[0.06]">
        <p className="text-xs text-slate-400">
          Base disponible:{' '}
          <AnimatedNumber value={available} format={formatCOP} className="font-mono font-bold text-white" />
          {ledger && ledger.carryIn !== 0 && (
            <span className="text-slate-500">
              {' '}({ledger.carryIn > 0 ? '+' : '−'} {formatCOP(Math.abs(ledger.carryIn))} arrastre)
            </span>
          )}
        </p>
        {overrun > 0 && (
          <span className="sched-alert inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300" style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>
            <TriangleAlert size={12} aria-hidden="true" />
            Exceso de {formatCOP(overrun)}
          </span>
        )}
      </div>

      {/* BI Donut + Breakdown Table */}
      <div className="grid grid-cols-1 md:grid-cols-[152px_1fr] gap-5 items-center">
        {/* Donut Ring */}
        <div
          className="relative w-[140px] h-[140px] mx-auto flex items-center justify-center"
          onMouseLeave={() => setActive(null)}
        >
          <svg viewBox="0 0 132 132" className="w-full h-full -rotate-90" role="img" aria-label="Gráfico circular de distribución del sueldo">
            <circle cx="66" cy="66" r={R} fill="none" stroke="rgb(var(--s3))" strokeWidth="16" />
            {slices.map((s) => (
              <circle
                key={s.key}
                cx="66"
                cy="66"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth={active === s.key ? 19 : 16}
                strokeDasharray={`${Math.max(0, s.len - 2)} ${C}`}
                strokeDashoffset={s.offset}
                className={clsx('donut-draw transition-all duration-200 cursor-pointer', active && active !== s.key && 'opacity-35')}
                onMouseEnter={() => setActive(s.key)}
                onClick={() => show(s)}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 truncate max-w-[84px]">
              {activePart ? activePart.label : 'Total'}
            </span>
            <span className="text-lg font-extrabold font-mono tabular-nums text-white leading-tight">
              {activePart ? `${Math.round(pct(activePart.value))}%` : '100%'}
            </span>
          </div>
        </div>

        {/* Breakdown Table */}
        <ul className="stagger divide-y divide-white/[0.06] min-w-0">
          {parts.map((p) => {
            const share = Math.round(pct(p.value))
            return (
              <li key={p.key} className="py-0.5">
                <button
                  type="button"
                  disabled={!clickable(p)}
                  onClick={() => show(p)}
                  onMouseEnter={() => p.value > 0 && setActive(p.key)}
                  onMouseLeave={() => setActive(null)}
                  aria-label={`Ver el detalle de ${p.label}: ${formatCOP(p.value)}`}
                  className={clsx(
                    'grid w-full grid-cols-[1fr_auto_36px_14px] items-center gap-2 rounded-lg px-2 py-1.5 text-left transition enabled:hover:bg-white/[0.06] disabled:cursor-default disabled:opacity-50',
                    active && active !== p.key && 'opacity-45',
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-[2px] flex-shrink-0" style={{ backgroundColor: p.color }} aria-hidden="true" />
                    <span className="text-xs font-medium text-slate-200 truncate">{p.label}</span>
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-white text-right">{formatCOP(p.value)}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-400 text-right">{share}%</span>
                  <ChevronRight size={14} className={clsx('text-slate-500', !clickable(p) && 'invisible')} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {parts[3].value > 0 && (
        <p className="text-[11px] text-slate-400">
          “Reservado” es lo que aún no gastas de tus presupuestos ocasionales; sigue disponible hasta que cierre el período.
        </p>
      )}
      <DetailModal detail={detail} onClose={() => setDetail(null)} />
    </DashCard>
  )
}
