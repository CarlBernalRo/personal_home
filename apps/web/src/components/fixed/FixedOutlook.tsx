import { differenceInCalendarDays, format } from 'date-fns'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { es } from 'date-fns/locale'
import { CalendarClock, TriangleAlert } from 'lucide-react'
import { clsx } from 'clsx'
import { type PayProjection } from '@/shared'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { Disclosure } from '@/components/ui/Disclosure'

interface Props {
  cash: number
  projection: PayProjection
}

const longDate = (d: Date) => format(d, "d 'de' MMMM", { locale: es })

/** What the account will hold the day the next salary arrives, and where it would run short. */
export function FixedOutlook({ cash, projection }: Props) {
  const { nextPay, pendingTotal, reserved, endBalance, shortfallOn } = projection
  const days = differenceInCalendarDays(nextPay.date, new Date())
  const short = endBalance < 0
  const cop = useMoneyMask()

  const rows: { label: string; value: number; tone?: string }[] = [
    { label: 'En tus cuentas hoy', value: cash, tone: 'text-sky-300' },
    { label: 'Fijos que faltan por pagar', value: -pendingTotal },
    ...(reserved > 0 ? [{ label: 'Apartado para ocasionales', value: -reserved, tone: 'text-amber-300' }] : []),
  ]

  const alert = short ? (
    <p className="sched-alert flex items-start gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-red-300" style={{ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties}>
      <TriangleAlert size={14} className="flex-shrink-0 mt-0.5" />
      {shortfallOn
        ? `Te quedarías sin fondos el ${longDate(shortfallOn)}: faltan ${cop(-endBalance)} para cubrir todo.`
        : `Los pagos alcanzan, pero no con lo reservado para ocasionales: faltan ${cop(-endBalance)}.`}
    </p>
  ) : undefined

  return (
    <Disclosure
      id="money-outlook"
      icon={CalendarClock}
      title={`Próximo sueldo · ${days === 1 ? 'mañana' : `${days} d`}`}
      summary={<><span className="mr-1.5 hidden text-[10px] font-normal uppercase tracking-wider text-[#cfd9e0] sm:inline">llegas con</span><AnimatedNumber value={endBalance} format={cop} sensitive={false} fromZero duration={900} /></>}
      summaryTone={short ? 'text-red-400' : 'text-brand-300'}
      alert={alert}
    >
      <p className="text-[11px] text-[#cfd9e0]">Tu próximo sueldo llega el {longDate(nextPay.date)}.</p>
      <div className="space-y-1 text-xs font-mono">
        {rows.map((r) => (
          <p key={r.label} className="flex justify-between gap-3 text-[#c7ccd1]">
            <span>{r.label}</span>
            <span className={clsx('font-bold', r.tone ?? 'text-[#f0fae8]')}>{r.value < 0 ? '−' : ''}{cop(Math.abs(r.value))}</span>
          </p>
        ))}
      </div>
    </Disclosure>
  )
}
