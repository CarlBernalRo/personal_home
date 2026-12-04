import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarRange, Sparkles } from 'lucide-react'

const DAY_MS = 86_400_000

interface DashboardHeaderProps {
  salaryMonth: string
  bounds: { start: Date; end: Date }
  periodMode: string
}

/**
 * Header block for the Home dashboard: period badge, month/year title,
 * and date range pill.
 */
export function DashboardHeader({ salaryMonth, bounds, periodMode }: DashboardHeaderProps) {
  const periodLabel = `${format(bounds.start, 'd MMM', { locale: es })} – ${format(new Date(bounds.end.getTime() - DAY_MS), 'd MMM', { locale: es })}`
  const [y, m] = salaryMonth.split('-').map(Number)
  const monthLabel = format(new Date(y, m - 1, 1), 'MMMM', { locale: es })

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 notch-sm bg-brand-500/10 border border-brand-500/30 text-brand-400 font-pixel text-[8px] uppercase tracking-wider glow-brand-sm">
          <Sparkles size={10} aria-hidden="true" />
          <span>{periodMode === 'calendar' ? 'Mes calendario' : 'Período de sueldo'}</span>
        </div>
      </div>

      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#f0fae8] capitalize truncate">
          {monthLabel} <span className="text-brand-400">{y}</span>
        </h1>
        <p className="mt-1.5 inline-flex items-center gap-2 notch-sm px-3 py-1.5 bg-brand-500/10 border border-brand-500/30 text-sm font-mono font-semibold text-brand-200">
          <CalendarRange size={14} className="text-brand-400" aria-hidden="true" />
          {periodLabel}
        </p>
      </div>
    </div>
  )
}
