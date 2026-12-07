import { type KeyboardEvent, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, LayoutGrid, PieChart, Receipt } from 'lucide-react'
import { clsx } from 'clsx'
import { useLayoutStore } from '@/store/layout'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { CurvedScrollContainer, FRAMED_PANE, PANE_SCROLL_PROPS } from '@/components/ui/CurvedScrollContainer'
import { MobileSectionBar } from '@/components/ui/MobileSections'
import { SalaryPanel } from '@/components/salary/SalaryPanel'
import { useDashboardData } from '@/hooks/useDashboardData'
import { useDefaultAccount } from '@/hooks/useDefaultAccount'
import { DashboardHeader } from '@/components/dashboard/DashboardHeader'
import { SidePanel } from '@/components/dashboard/SidePanel'
import { DashboardSkeleton } from '@/components/dashboard/DashboardSkeleton'
import { SalarySplit } from '@/components/dashboard/SalarySplit'
import { ScheduleTimeline } from '@/components/dashboard/ScheduleTimeline'
import { TrendChart } from '@/components/dashboard/TrendChart'
import { BalanceChart } from '@/components/dashboard/BalanceChart'
import { FixedZone } from '@/components/dashboard/FixedZone'
import { ExpensesZone } from '@/components/dashboard/ExpensesZone'
import { ExpensesSchedule } from '@/components/dashboard/ExpensesSchedule'

// the side panel holds the general picture; these tabs go into the detail
const TABS = [
  { id: 'agenda', label: 'Agenda', Icon: CalendarDays },
  { id: 'gastos', label: 'Gastos', Icon: Receipt },
  { id: 'resumen', label: 'Distribución', Icon: PieChart },
] as const

type TabId = (typeof TABS)[number]['id']

export default function DashboardPage() {
  const data = useDashboardData()
  const formatCOP = useMoneyMask()
  const leftCollapsed = useLayoutStore((s) => s.leftCollapsed)
  const [params, setParams] = useSearchParams()
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({})
  const barAnchor = useRef<HTMLDivElement>(null)
  useDefaultAccount(data.salary, data.outlook ? data.outlook.computedCash : null)

  if (data.loading) return <DashboardSkeleton />

  const active: TabId = TABS.find((t) => t.id === params.get('vista'))?.id ?? TABS[0].id
  const open = (id: TabId) => setParams(id === TABS[0].id ? {} : { vista: id }, { replace: true })
  // phones: the side panel is one more section (the first one), so every section is reached from the bar on top
  const section: TabId | 'general' = TABS.find((t) => t.id === params.get('vista'))?.id ?? 'general'
  const openSection = (id: TabId | 'general') => {
    setParams(id === 'general' ? {} : { vista: id }, { replace: true })
    const a = barAnchor.current
    if (a && a.getBoundingClientRect().top < 0) a.scrollIntoView({ block: 'start' })
  }

  function onKeyDown(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = TABS[(TABS.findIndex((t) => t.id === active) + step + TABS.length) % TABS.length].id
    open(next)
    tabRefs.current[next]?.focus()
  }

  // each tab says its headline figure, so it is readable without opening it
  const metrics: Record<TabId, string | undefined> = {
    resumen: data.ledger ? `Gastos ${formatCOP(data.ledger.committed + data.ledger.additionalSpent + data.ledger.variableSpent)}` : undefined,
    gastos: data.fixedStats ? `${data.fixedStats.paid}/${data.fixedStats.count} fijos pagados` : undefined,
    agenda: 'Fechas del período',
  }

  return (
    <div className="flex flex-col lg:flex-row gap-4 fade-in text-slate-100 min-w-0 lg:h-full lg:min-h-0">
      <MobileSectionBar
        label="Secciones del inicio"
        anchor={barAnchor}
        active={section}
        onOpen={openSection}
        sections={[{ id: 'general' as const, label: 'Resumen', Icon: LayoutGrid }, ...TABS.map((t) => ({ id: t.id, label: t.label, Icon: t.Icon }))]}
      />

      <CurvedScrollContainer
        className={clsx(section !== 'general' && 'max-lg:hidden', 'lg:w-[370px] xl:w-[400px] lg:flex-shrink-0 lg:min-h-0', FRAMED_PANE, leftCollapsed && 'lg:hidden')}
        {...PANE_SCROLL_PROPS}
      >
        <div className="space-y-4">
          <DashboardHeader salaryMonth={data.salaryMonth} bounds={data.bounds} periodMode={data.salary.periodMode} />

          <div className="empty:hidden">
            <SalaryPanel variant="pending" salary={data.salary} expenses={data.fixed.expenses} paymentIndex={data.fixed.paymentIndex} />
          </div>

          <SidePanel data={data} />
        </div>
      </CurvedScrollContainer>

      {/* the tabs sit outside the scroll area, so nothing slides past above them */}
      <div className={clsx('flex flex-col min-w-0 lg:flex-1 lg:min-h-0', FRAMED_PANE, section === 'general' && 'max-lg:hidden')}>
        <div className="max-lg:hidden flex-shrink-0 lg:px-3 lg:pt-3 lg:pl-4 lg:pr-6 lg:pt-4">
          <div
            role="tablist"
            aria-label="Vistas del inicio"
            onKeyDown={onKeyDown}
            className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-[#141830]/95 p-1"
          >
            {TABS.map((t) => {
              const on = t.id === active
              return (
                <button
                  key={t.id}
                  ref={(el) => { tabRefs.current[t.id] = el }}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={on}
                  aria-controls="dashboard-panel"
                  tabIndex={on ? 0 : -1}
                  onClick={() => open(t.id)}
                  className={clsx(
                    'flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-center transition',
                    on ? 'bg-sky-500/15 text-sky-300' : 'text-slate-300 hover:bg-white/5',
                  )}
                >
                  <span className="flex max-w-full items-center gap-1.5 text-[11px] sm:text-sm font-semibold">
                    <t.Icon size={15} className="flex-shrink-0" aria-hidden="true" />
                    <span className="hidden md:inline truncate">{t.label}</span>
                  </span>
                  <span className="w-full truncate text-[10px] md:hidden">{t.label}</span>
                  {metrics[t.id] && <span className="hidden md:block w-full truncate text-[11px] font-mono text-slate-400">{metrics[t.id]}</span>}
                </button>
              )
            })}
          </div>
        </div>

        <CurvedScrollContainer className="lg:flex-1 lg:min-h-0 rounded-b-3xl" {...PANE_SCROLL_PROPS} corners="bottom-right">
          <div key={active} id="dashboard-panel" role="tabpanel" aria-labelledby={`tab-${active}`} className="space-y-4 fade-in">
            {active === 'resumen' && (
              <>
                {data.ledger && (
                  <dl className="stagger grid grid-cols-2 gap-3">
                    {[
                      { label: 'Ingresos del período', value: data.income },
                      { label: 'Llegarías al próximo sueldo con', value: data.outlook ? data.outlook.projection.endBalance : null },
                    ].map((x) => (
                      <div key={x.label} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.04] p-3">
                        <dt className="text-[11px] text-slate-400">{x.label}</dt>
                        <dd className="mt-0.5 truncate font-mono text-lg font-bold text-white">{x.value === null ? '—' : <AnimatedNumber value={x.value} format={formatCOP} fromZero duration={900} />}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <SalarySplit ledger={data.ledger} income={data.income} split={data.split} />
                <BalanceChart balanceCurve={data.balanceCurve} outlook={data.outlook} />
              </>
            )}

            {active === 'gastos' && (
              <>
                <TrendChart history={data.history} personal={data.salary.personal} />
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                  <FixedZone fixedStats={data.fixedStats} entries={data.entries} />
                  <ExpensesZone additional={data.additional} categories={data.categories} spendCurve={data.spendCurve} bounds={data.bounds} />
                </div>
              </>
            )}

            {active === 'agenda' && (
              <>
                <ScheduleTimeline salary={data.salary} expenses={data.fixed.expenses} paymentIndex={data.fixed.paymentIndex} />
                <ExpensesSchedule data={data} />
              </>
            )}
          </div>
        </CurvedScrollContainer>
      </div>
    </div>
  )
}
