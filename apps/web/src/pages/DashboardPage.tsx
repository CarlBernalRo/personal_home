import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChartPie } from 'lucide-react'
import { SalaryPanel } from '@/components/salary/SalaryPanel'
import { useDashboardData } from '@/hooks/useDashboardData'
import { useDefaultAccount } from '@/hooks/useDefaultAccount'
import { useDisplayName } from '@/hooks/useDisplayName'
import { DashboardSkeleton } from '@/components/dashboard/DashboardSkeleton'
import { PeriodSchedule } from '@/components/home/PeriodSchedule'
import { AccountCards, FreeHero, SharedSummary, UpcomingTickets, WeekStrip, dueItems } from '@/components/home/HomeBlocks'

function greeting(d = new Date()) {
  const h = d.getHours()
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
}

/**
 * Inicio answers one question: how am I doing today? What is free until the next salary, what is about to be paid,
 * where the money is and who owes whom. Beside it, the period as a vertical line. The history and the full distribution live in Reportes.
 */
export default function DashboardPage() {
  const data = useDashboardData()
  const name = useDisplayName()
  useDefaultAccount(data.salary, data.outlook ? data.outlook.computedCash : null)

  if (data.loading) return <DashboardSkeleton />

  const items = dueItems(data)
  const first = name.split(' ')[0]

  return (
    <div className="mx-auto max-w-[1180px] space-y-4 fade-in">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <p className="text-sm text-t3 first-letter:uppercase">{format(new Date(), "EEEE d 'de' MMMM", { locale: es })}</p>
          <h1 className="font-display text-2xl font-bold text-t1 sm:text-3xl">{greeting()}, {first}</h1>
        </div>
      </header>

      {/* a salary that arrived and is not confirmed yet asks for an action before anything else */}
      <div className="empty:hidden">
        <SalaryPanel variant="pending" salary={data.salary} expenses={data.fixed.expenses} paymentIndex={data.fixed.paymentIndex} />
      </div>

      <WeekStrip items={items} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-4 lg:col-span-8 xl:grid-cols-2 xl:items-start">
          <div className="xl:col-span-2"><FreeHero data={data} /></div>
          <UpcomingTickets items={items} />
          {/* who owes whom and where the money is: two short cards stacked beside the payments */}
          <div className="flex flex-col gap-4">
            <SharedSummary data={data} />
            <AccountCards data={data} />
          </div>
        </div>
        {/* the period as a vertical line, as tall as everything beside it */}
        <div className="lg:col-span-4 lg:self-stretch"><PeriodSchedule data={data} /></div>
      </div>

      <Link
        to="/reportes?vista=periodo"
        className="flex items-center gap-3 rounded-3xl border border-dashed border-line px-4 py-3 text-sm text-t2 transition hover:border-acc/50 hover:text-t1"
      >
        <ChartPie size={18} className="flex-shrink-0 text-acc-fg" aria-hidden="true" />
        <span className="flex-1">A dónde se fue el sueldo y cómo vas frente a otros meses</span>
        <span className="flex-shrink-0 font-semibold text-acc-fg">Reportes</span>
      </Link>
    </div>
  )
}
