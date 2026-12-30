import type { ReactNode } from 'react'
import { useDashboardData } from '@/hooks/useDashboardData'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import { SalarySplit } from '@/components/dashboard/SalarySplit'
import { BalanceChart } from '@/components/dashboard/BalanceChart'
import { TrendChart } from '@/components/dashboard/TrendChart'
import { FixedZone } from '@/components/dashboard/FixedZone'
import { ExpensesZone } from '@/components/dashboard/ExpensesZone'
import { ScheduleTimeline } from '@/components/dashboard/ScheduleTimeline'
import { ExpensesSchedule } from '@/components/dashboard/ExpensesSchedule'

function Part({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-display text-lg font-semibold text-t1">{title}</h2>
        <p className="text-sm text-t3">{hint}</p>
      </div>
      {children}
    </section>
  )
}

/** The current pay period in depth: where the salary went, the money left day by day, the schedule and the trends. */
export function PeriodReport() {
  const data = useDashboardData()
  const money = useMoneyMask()
  if (data.loading) {
    return (
      <div className="space-y-4" role="status" aria-label="Cargando el período">
        <SkeletonBlock figure lines={2} />
        <SkeletonBlock lines={6} />
      </div>
    )
  }
  return (
    <div className="space-y-8">
      <Part title="A dónde se fue el sueldo" hint="Cómo se reparte lo que entró: fijos, adicionales, ocasionales, lo reservado y lo que queda.">
        {data.ledger && (
          <dl className="grid grid-cols-2 gap-3">
            {[
              { label: 'Ingresos del período', value: data.income },
              { label: 'Llegarías al próximo sueldo con', value: data.outlook ? data.outlook.projection.endBalance : null },
            ].map((x) => (
              <div key={x.label} className="min-w-0 rounded-2xl border border-line bg-s1 p-4">
                <dt className="text-xs text-t3">{x.label}</dt>
                <dd className="mt-1 truncate font-display text-xl font-bold tabular-nums text-t1">
                  {x.value === null ? '—' : <AnimatedNumber value={x.value} format={money} fromZero duration={900} />}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <SalarySplit ledger={data.ledger} income={data.income} split={data.split} />
          <BalanceChart balanceCurve={data.balanceCurve} outlook={data.outlook} />
        </div>
      </Part>

      <Part title="Cronograma del período" hint="Cuándo cae cada pago y qué salió cada día.">
        <ScheduleTimeline salary={data.salary} expenses={data.fixed.expenses} paymentIndex={data.fixed.paymentIndex} />
        <ExpensesSchedule data={data} />
      </Part>

      <Part title="Gastos frente a otros períodos" hint="Cómo va este período comparado con los anteriores.">
        <TrendChart history={data.history} personal={data.salary.personal} />
        <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-2">
          <FixedZone fixedStats={data.fixedStats} entries={data.entries} />
          <ExpensesZone additional={data.additional} categories={data.categories} spendCurve={data.spendCurve} bounds={data.bounds} />
        </div>
      </Part>
    </div>
  )
}
