import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarCheck, CircleCheck, Clock, TriangleAlert, Zap, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'
import type { DashboardData } from '@/hooks/useDashboardData'
import { FIXED_EXPENSE_CATEGORIES, formatCOP } from '@/shared'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { STATUS_META, entryStatusLabel, type StatusKey } from '@/components/fixed/status'
import { DashCard, EmptyNote } from './shared'
import { RankBars, type RankItem } from './RankBars'
import { DetailModal, type Detail } from './DetailModal'

const STATE_ICON: Partial<Record<StatusKey, LucideIcon>> = { paid: CircleCheck, overdue: TriangleAlert, 'due-soon': Clock, pending: CalendarCheck }

/** Fixed expenses of the period: progress, states and where the money goes. */
export function FixedZone({ fixedStats: s, entries }: Pick<DashboardData, 'fixedStats' | 'entries'>) {
  const byCategory = useMemo<RankItem[]>(() => {
    const sums = new Map<string, number>()
    for (const e of entries) {
      const amount = e.owed.length === 0 ? (e.payment?.paidAmount ?? 0) : e.total
      const cat = (e.fe.category as string) || 'otro'
      sums.set(cat, (sums.get(cat) ?? 0) + amount)
    }
    return [...sums.entries()]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, value]) => {
        const c = FIXED_EXPENSE_CATEGORIES.find((x) => x.id === id) ?? FIXED_EXPENSE_CATEGORIES[FIXED_EXPENSE_CATEGORIES.length - 1]
        return { key: id, label: c.label, icon: c.icon, color: c.color, value }
      })
  }, [entries])

  const [detail, setDetail] = useState<Detail | null>(null)
  // the same buckets fixedSummary counts, so each list adds up to its figure
  const stateOf = (e: (typeof entries)[number]): StatusKey =>
    e.owed.length === 0 ? 'paid' : e.arrears.length > 0 || e.status === 'overdue' ? 'overdue' : e.status === 'due-soon' ? 'due-soon' : 'pending'
  function show(title: string, match: (e: (typeof entries)[number]) => boolean) {
    setDetail({
      title,
      caption: 'Suma de estos fijos',
      tone: '#3987e5',
      icon: CalendarCheck,
      listTitle: 'Gastos fijos',
      rows: entries.filter(match).map((e, i) => ({
        key: `${e.fe.id}-${e.hostMonth}-${i}`,
        label: e.fe.concept,
        icon: FIXED_EXPENSE_CATEGORIES.find((c) => c.id === e.fe.category)?.icon,
        color: FIXED_EXPENSE_CATEGORIES.find((c) => c.id === e.fe.category)?.color,
        // a crossed payment counts as paid, but says it was crossed and with whom
        badge: stateOf(e) === 'paid' && (e.payment as any)?.crossed
          ? { label: entryStatusLabel(e as any), className: STATUS_META.crossed.chip }
          : { label: STATUS_META[stateOf(e)].label, className: STATUS_META[stateOf(e)].chip },
        sub: [e.payment?.auto ? 'automático' : '', e.due ? format(e.due, "d 'de' MMM", { locale: es }) : ''].filter(Boolean).join(' · '),
        amount: e.owed.length === 0 ? (e.payment?.paidAmount ?? 0) : e.total,
      })),
    })
  }

  const pctCount = s.count > 0 ? Math.round((s.paid / s.count) * 100) : 0
  const pctAmount = s.totalAmount > 0 ? Math.round((s.paidAmount / s.totalAmount) * 100) : 0

  // Counts by state; they add up to `count`, so the thin bar is a true split of the whole
  const states: { key: StatusKey; count: number }[] = [
    { key: 'paid', count: s.paid },
    { key: 'overdue', count: s.overdue },
    { key: 'due-soon', count: s.dueSoon },
    { key: 'pending', count: s.coming },
  ]

  return (
    <DashCard title="Gastos fijos" info="Estado de tus gastos fijos del mes: cuántos van pagados, cuáles están vencidos y en qué categorías se va el dinero." icon={CalendarCheck} tone="#3987e5" to="/dinero" linkLabel="Ver en Mi dinero">
      {s.count === 0 ? (
        <EmptyNote icon={CalendarCheck}>No tienes gastos fijos este período.</EmptyNote>
      ) : (
        <>
          <div>
            <div className="flex items-end justify-between gap-3">
              <button type="button" onClick={() => show('Todos los gastos fijos', () => true)} className="text-3xl font-extrabold font-mono text-white tracking-tight leading-none hover:text-sky-300 transition">
                <AnimatedNumber value={s.paid} format={String} sensitive={false} fromZero duration={700} /><span className="text-sm font-normal text-slate-400"> / {s.count} pagados</span>
              </button>
              <p className="text-right text-xs font-mono text-slate-300 min-w-0 truncate">
                {formatCOP(s.paidAmount)} <span className="text-slate-500">de {formatCOP(s.totalAmount)}</span>
              </p>
            </div>
            {/* Thin segmented bar, 8px, no text: the chips below carry the figures */}
            <div
              className="grow-x mt-2 flex gap-0.5 h-2 w-full"
              role="img"
              aria-label={`${pctCount}% de los fijos pagados (${pctAmount}% del monto). ${states.map((x) => `${STATUS_META[x.key].label}: ${x.count}`).join(', ')}`}
            >
              {states.filter((x) => x.count > 0).map((x) => (
                <div key={x.key} className="h-full rounded-full" style={{ width: `${(x.count / s.count) * 100}%`, backgroundColor: STATUS_META[x.key].dot }} />
              ))}
            </div>
            <ul className="stagger mt-2.5 flex flex-wrap gap-1.5">
              {states.map((x) => {
                const Icon = STATE_ICON[x.key]
                return (
                  <li key={x.key}>
                    <button type="button" disabled={x.count === 0} onClick={() => show(`Fijos · ${STATUS_META[x.key].label}`, (e) => stateOf(e) === x.key)} className={clsx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold enabled:hover:brightness-125 disabled:opacity-50', STATUS_META[x.key].chip)}>
                      {Icon && <Icon size={11} aria-hidden="true" />}
                      {STATUS_META[x.key].label} <span className="font-mono">{x.count}</span>
                    </button>
                  </li>
                )
              })}
              {s.auto > 0 && (
                <li>
                  <button type="button" onClick={() => show('Fijos pagados automáticamente', (e) => e.owed.length === 0 && !!e.payment?.auto)} className={clsx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold hover:brightness-125', STATUS_META.auto.chip)}>
                    <Zap size={11} aria-hidden="true" /> Automáticos <span className="font-mono">{s.auto}</span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          {s.overdue > 0 && (
            <p className="sched-alert flex items-start gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-200" style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>
              <TriangleAlert size={14} className="flex-shrink-0 mt-px" aria-hidden="true" />
              <span>{s.overdue} {s.overdue === 1 ? 'pago vencido' : 'pagos vencidos'} por <span className="font-mono font-bold">{formatCOP(s.overdueAmount)}</span>. Aún debes {formatCOP(s.owedAmount)} en total.</span>
            </p>
          )}

          {byCategory.length > 0 && (
            <div className="pt-1 border-t border-white/[0.06]">
              <p className="text-[11px] font-semibold text-slate-400 mb-2">Por categoría</p>
              <RankBars items={byCategory} label="Gastos fijos por categoría" onSelect={(c) => show(`Fijos · ${c.label}`, (e) => ((e.fe.category as string) || 'otro') === c.key)} />
            </div>
          )}
        </>
      )}
      <DetailModal detail={detail} onClose={() => setDetail(null)} />
    </DashCard>
  )
}
