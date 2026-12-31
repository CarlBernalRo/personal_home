import { useState } from 'react'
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
  // a day picked in the week strip: "Vienen estos pagos" shows only that day
  const [day, setDay] = useState<Date | null>(null)
  useDefaultAccount(data.salary, data.outlook ? data.outlook.computedCash : null)

  if (data.loading) return <DashboardSkeleton />

  const items = dueItems(data)
  const first = name.split(' ')[0]

  return (
    <div className="flex flex-col gap-4 fade-in lg:h-full lg:min-h-0">
      {/* greeting and the coming week share the first row on wide screens */}
      <div className="flex flex-shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:gap-6">
        <header className="flex flex-shrink-0 items-end justify-between gap-4 xl:block">
          <div>
            <p className="text-sm text-t3 first-letter:uppercase">{format(new Date(), "EEEE d 'de' MMMM", { locale: es })}</p>
            <h1 className="font-display text-xl font-bold text-t1">{greeting()}, {first}</h1>
          </div>
          <Link to="/reportes?vista=periodo" className="inline-flex flex-shrink-0 items-center gap-1.5 text-xs font-semibold text-acc-fg hover:underline xl:mt-1">
            <ChartPie size={14} aria-hidden="true" /> A dónde se fue el sueldo
          </Link>
        </header>
        <div className="min-w-0 xl:flex-1"><WeekStrip items={items} selected={day} onPick={setDay} /></div>
      </div>

      {/* a salary that arrived and is not confirmed yet asks for an action before anything else */}
      <div className="flex-shrink-0 empty:hidden">
        <SalaryPanel variant="pending" salary={data.salary} expenses={data.fixed.expenses} paymentIndex={data.fixed.paymentIndex} />
      </div>

      {/* Three columns that fill the screen, each scrolling on its own if it needs to:
          how the period goes and where the money is · what to pay and who owes whom · the period day by day */}
      <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-7 lg:min-h-0 lg:overflow-y-auto xl:col-span-5 [&>*]:h-auto [&>*]:shrink-0">
          <div className="lg:flex-1 lg:[&>section]:min-h-full"><FreeHero data={data} /></div>
          <AccountCards data={data} />
        </div>
        <div className="flex flex-col gap-4 lg:col-span-5 lg:min-h-0 xl:col-span-4 [&>*:last-child]:h-auto [&>*:last-child]:shrink-0">
          <UpcomingTickets items={items} fill day={day} onClearDay={() => setDay(null)} />
          <SharedSummary data={data} />
        </div>
        <div className="lg:col-span-12 lg:min-h-0 xl:col-span-3"><PeriodSchedule data={data} /></div>
      </div>
    </div>
  )
}
