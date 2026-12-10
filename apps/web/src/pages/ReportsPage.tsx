import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { clsx } from 'clsx'
import { CalendarCheck, ChartPie, Landmark, ListTree, Scale } from 'lucide-react'
import { useSalary } from '@/hooks/useSalary'
import { useFixedData } from '@/hooks/useFixedData'
import { useHouseholdOwed } from '@/hooks/useHouseholdOwed'
import { useTags } from '@/hooks/useTags'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import { fixedOccurrences, reportPeriods, type Names } from '@/lib/reports'
import { Segmented } from '@/components/reports/kit'
import { FlowReport } from '@/components/reports/FlowReport'
import { SpendExplorer } from '@/components/reports/SpendExplorer'
import { FixedReport } from '@/components/reports/FixedReport'
import { AccountsReport } from '@/components/reports/AccountsReport'

const TABS = [
  { id: 'resumen', label: 'Resumen', icon: Scale, what: 'Ingresos, gastos y lo que quedó' },
  { id: 'gastos', label: 'Gastos', icon: ListTree, what: 'De lo general a cada movimiento' },
  { id: 'fijos', label: 'Gastos fijos', icon: CalendarCheck, what: 'Puntualidad y estimado vs. pagado' },
  { id: 'cuentas', label: 'Cuentas', icon: Landmark, what: 'Entradas y salidas de cada cuenta' },
] as const
type Tab = (typeof TABS)[number]['id']

const RANGES = [3, 6, 12] as const
const RANGE_KEY = 'reports-range'

/**
 * Reportes: the user's money analysed over their last pay periods, each report going from the most general figure
 * down to every movement. Everything comes from the same records Mi dinero, Fijos and the groups use.
 */
export default function ReportsPage() {
  const salary = useSalary()
  const fixed = useFixedData()
  const household = useHouseholdOwed(true)
  const { tags } = useTags()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some((t) => t.id === params.get('vista')) ? params.get('vista') : 'resumen') as Tab
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('vista', t); return n }, { replace: true })

  const [range, setRangeState] = useState<number>(() => {
    const v = Number(localStorage.getItem(RANGE_KEY))
    return (RANGES as readonly number[]).includes(v) ? v : 6
  })
  const setRange = (v: number) => { setRangeState(v); setFocus(null); try { localStorage.setItem(RANGE_KEY, String(v)) } catch { /* private mode */ } }
  const [focus, setFocus] = useState<number | null>(null)

  const loading = salary.loading || fixed.loading || household.loading
  const periods = useMemo(
    () => (loading ? [] : reportPeriods(salary, fixed.expenses, fixed.paymentIndex, household.abonos, range)),
    [loading, salary, fixed.expenses, fixed.paymentIndex, household.abonos, range],
  )
  const occurrences = useMemo(() => (loading ? [] : fixedOccurrences(fixed.expenses, fixed.paymentIndex, periods)), [loading, fixed.expenses, fixed.paymentIndex, periods])

  const names = useMemo<Names>(() => ({
    tag: (id) => tags.find((t) => t.id === id)?.name ?? 'Etiqueta borrada',
    account: (id) => salary.accounts.find((a) => a.id === id)?.name ?? 'Cuenta borrada',
  }), [tags, salary.accounts])
  const tagColor = useCallback((id: string) => tags.find((t) => t.id === id)?.color, [tags])

  function openPeriod(i: number) { setFocus(i); setTab('gastos') }

  return (
    <div className="space-y-4 max-w-[1280px] mx-auto">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 mb-1 notch-sm bg-white/[0.04] border border-white/[0.08]">
            <ChartPie size={11} className="text-orange-300" />
            <span className="font-pixel text-[8px] text-orange-300 uppercase tracking-widest">Análisis</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Reportes</h1>
          <p className="text-xs text-[#d3dde3] mt-1">Tus últimos períodos de sueldo analizados, desde el total hasta cada movimiento.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-[#cfd9e0]">Rango</span>
          <Segmented label="Rango de períodos" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: `${r} períodos` }))} />
        </div>
      </header>

      {/* the reports */}
      <div role="tablist" aria-label="Reportes" className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {TABS.map((t) => {
          const Icon = t.icon
          const active = t.id === tab
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={clsx(
                'flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-colors',
                active ? 'border-brand-500/50 bg-brand-500/15' : 'border-white/10 bg-[#181c36] hover:bg-[#1f2445]',
              )}
            >
              <Icon size={18} className={active ? 'text-brand-300' : 'text-[#cfd9e0]'} aria-hidden="true" />
              <span className="min-w-0">
                <span className={clsx('block text-[13px] font-bold', active ? 'text-[#f3f5f6]' : 'text-[#d3dde3]')}>{t.label}</span>
                <span className="block truncate text-[10px] text-[#cfd9e0]">{t.what}</span>
              </span>
            </button>
          )
        })}
      </div>

      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} key={tab} className="slide-up">
        {loading ? (
          <div className="space-y-4" role="status" aria-label="Cargando tus reportes">
            <SkeletonBlock figure lines={2} />
            <SkeletonBlock lines={6} />
          </div>
        ) : tab === 'resumen' ? (
          <FlowReport periods={periods} names={names} onOpenPeriod={openPeriod} />
        ) : tab === 'gastos' ? (
          <SpendExplorer periods={periods} names={names} focus={focus} onFocus={setFocus} tagColor={tagColor} />
        ) : tab === 'fijos' ? (
          <FixedReport periods={periods} occurrences={occurrences} />
        ) : (
          <AccountsReport periods={periods} names={names} />
        )}
      </div>
    </div>
  )
}
