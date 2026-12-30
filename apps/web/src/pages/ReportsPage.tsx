import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { clsx } from 'clsx'
import { CalendarCheck, CalendarRange, ChevronLeft, ChevronRight, Landmark, ListTree, Scale, SlidersHorizontal } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { monthKey, shiftMonth } from '@/shared'
import { MoneyReport } from '@/components/money/MoneyReport'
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
import { PeriodReport } from '@/components/reports/PeriodReport'

const TABS = [
  { id: 'periodo', label: 'Este período', icon: CalendarRange, what: 'Distribución, cronograma y tendencia' },
  { id: 'armar', label: 'Arma tu reporte', icon: SlidersHorizontal, what: 'Elige qué incluir y compáralo' },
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
  const tab = (TABS.some((t) => t.id === params.get('vista')) ? params.get('vista') : 'periodo') as Tab
  const setTab = (t: Tab) => setParams((p) => { const n = new URLSearchParams(p); n.set('vista', t); return n }, { replace: true })

  const [range, setRangeState] = useState<number>(() => {
    const v = Number(localStorage.getItem(RANGE_KEY))
    return (RANGES as readonly number[]).includes(v) ? v : 6
  })
  const setRange = (v: number) => { setRangeState(v); setFocus(null); try { localStorage.setItem(RANGE_KEY, String(v)) } catch { /* private mode */ } }
  const [focus, setFocus] = useState<number | null>(null)
  // "Arma tu reporte" looks at one pay period at a time, named by the month it ends in (as Mi dinero does)
  const salaryMonth = salary.currentPeriod ? monthKey(new Date(salary.currentPeriod.end.getTime() - 86_400_000)) : monthKey(new Date())
  const [pickedMonth, setPickedMonth] = useState<string | null>(null)
  const month = pickedMonth ?? salaryMonth
  const [ry, rm] = month.split('-').map(Number)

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
          <h1 className="font-display text-2xl font-bold text-t1 sm:text-3xl">Reportes</h1>
          <p className="mt-1 text-sm text-t3">Cómo vas a lo largo del tiempo: el período actual en detalle y tus últimos períodos de sueldo.</p>
        </div>
        {tab === 'armar' ? (
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setPickedMonth(shiftMonth(month, -1))} className="rounded-lg border border-line bg-s2 p-2 hover:bg-s3 transition" aria-label="Período anterior"><ChevronLeft size={16} /></button>
            <span className="min-w-[140px] text-center text-sm font-semibold capitalize text-t1">{format(new Date(ry, rm - 1, 1), 'MMMM yyyy', { locale: es })}</span>
            <button type="button" onClick={() => setPickedMonth(shiftMonth(month, 1))} className="rounded-lg border border-line bg-s2 p-2 hover:bg-s3 transition" aria-label="Período siguiente"><ChevronRight size={16} /></button>
          </div>
        ) : (
        <div className={clsx('flex items-center gap-2', tab === 'periodo' && 'invisible')}>
          <span className="text-[11px] font-semibold text-t2">Rango</span>
          <Segmented label="Rango de períodos" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: `${r} períodos` }))} />
        </div>
        )}
      </header>

      {/* the reports */}
      <div role="tablist" aria-label="Reportes" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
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
                active ? 'border-transparent bg-acc text-on shadow-[0_10px_22px_-12px_rgb(124_58_237/0.9)]' : 'border-line bg-s1 hover:bg-s2',
              )}
            >
              <Icon size={18} className={active ? 'text-on' : 'text-acc-fg'} aria-hidden="true" />
              <span className="min-w-0">
                <span className={clsx('block text-[13px] font-bold', active ? 'text-on' : 'text-t1')}>{t.label}</span>
                <span className={clsx('block truncate text-[11px]', active ? 'text-on/85' : 'text-t3')}>{t.what}</span>
              </span>
            </button>
          )
        })}
      </div>

      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label} key={tab} className="slide-up">
        {tab === 'periodo' ? (
          <PeriodReport />
        ) : loading ? (
          <div className="space-y-4" role="status" aria-label="Cargando tus reportes">
            <SkeletonBlock figure lines={2} />
            <SkeletonBlock lines={6} />
          </div>
        ) : tab === 'armar' ? (
          <MoneyReport salary={salary} expenses={fixed.expenses} paymentIndex={fixed.paymentIndex} abonos={household.abonos} month={month} />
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
