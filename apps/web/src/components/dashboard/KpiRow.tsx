import { Link } from 'react-router-dom'
import { differenceInCalendarDays, format } from 'date-fns'
import { es } from 'date-fns/locale'
import type { ReactNode } from 'react'
import { AlertCircle, Landmark, PiggyBank, Flag, Coins, TriangleAlert, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'
import type { DashboardData } from '@/hooks/useDashboardData'
import { IconTip } from '@/components/ui/IconTip'
import { SegmentedBar } from '@/components/ui/SegmentedBar'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { topAccounts } from '@/shared'
import { SERIES } from './shared'

interface TileProps {
  label: string
  value: string
  numericValue?: number | null
  hint: string
  icon: LucideIcon
  tone: string
  valueClass?: string
  warn?: boolean
  info: string
  wide?: boolean
  compact?: boolean
  extra?: ReactNode
  spark?: number[]
}

function Sparkline({ points, color, fullWidth = false }: { points: number[]; color: string; fullWidth?: boolean }) {
  if (points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const w = fullWidth ? 120 : 68
  const h = fullWidth ? 20 : 24
  const coords = points
    .map((v, idx) => {
      const x = (idx / (points.length - 1)) * w
      const y = h - 2 - ((v - min) / span) * (h - 4)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg
      width={fullWidth ? '100%' : w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="flex-shrink-0 opacity-85"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  )
}

function Tile({ label, value, numericValue, hint, icon: Icon, tone, valueClass, warn, info, wide, compact, extra, spark }: TileProps) {
  return (
    <div
      className={clsx(
        'relative h-full flex flex-col rounded-xl p-3.5 min-w-0 transition-all duration-200 border',
        warn
          ? 'bg-rose-500/[0.08] border-rose-500/65 shadow-[0_0_24px_-8px_rgba(244,63,94,0.45)]'
          : 'bg-[#181c36] border-white/[0.08] hover:border-sky-400/35 hover:bg-[#1c2140]',
        wide && 'col-span-2 lg:col-span-1',
      )}
    >
      {warn && (
        <span
          aria-hidden="true"
          className="absolute -right-1.5 -top-1.5 w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-lg"
        >
          <AlertCircle size={12} />
        </span>
      )}
      <div className="flex items-start justify-between gap-1.5 mb-2">
        <span className="text-[11px] leading-tight font-semibold text-slate-300">{label}</span>
        <IconTip text={info} className="inline-flex flex-shrink-0 cursor-help focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400">
          <div
            className="w-6 h-6 rounded-md flex items-center justify-center"
            style={{ backgroundColor: tone + '22', border: `1px solid ${tone}45`, color: tone }}
          >
            <Icon size={13} aria-hidden="true" />
          </div>
        </IconTip>
      </div>

      <div className={clsx('min-w-0', !compact && 'flex items-end justify-between gap-2')}>
        <div className="min-w-0">
          <p
            className={clsx(
              'font-extrabold font-mono tabular-nums tracking-tight leading-tight whitespace-nowrap',
              compact ? 'text-[17px]' : 'text-xl sm:text-2xl',
              valueClass ?? 'text-white',
            )}
            title={value}
          >
            {numericValue !== undefined && numericValue !== null ? <AnimatedNumber value={numericValue} /> : value}
          </p>
          <p className="mt-1 text-[11px] leading-snug text-slate-400 flex items-start gap-1 min-w-0">
            {warn && <TriangleAlert size={11} className="text-rose-400 flex-shrink-0 mt-0.5" aria-hidden="true" />}
            <span>{hint}</span>
          </p>
        </div>
        {!compact && spark && spark.length >= 2 && <Sparkline points={spark} color={warn ? SERIES.negative : tone} />}
      </div>

      {(extra || (compact && spark && spark.length >= 2)) && (
        <div className="mt-auto pt-2.5 space-y-2">
          {extra}
          {compact && spark && spark.length >= 2 && (
            <Sparkline points={spark} color={warn ? SERIES.negative : tone} fullWidth />
          )}
        </div>
      )}
    </div>
  )
}

const shortDate = (d: Date) => format(d, "d 'de' MMM", { locale: es })

/** Headline BI KPI strip with inline sparklines and alert highlighting. */
export function KpiRow({
  outlook, ledger, income, salary, balanceCurve, history, compact = false,
}: Pick<DashboardData, 'outlook' | 'ledger' | 'income' | 'salary'> & {
  balanceCurve?: DashboardData['balanceCurve']
  history?: DashboardData['history']
  compact?: boolean
}) {
  const formatCOP = useMoneyMask()
  const hasSalary = !!salary.currentPeriod
  const accounts = topAccounts(salary.accounts as { id: string; name: string; balance: number; color?: string; parentId?: string }[])
  const accountsTotal = accounts.reduce((sum, a) => sum + a.balance, 0)

  if (!outlook && !ledger) {
    return (
      <div className="rounded-xl bg-[#181c36] border border-sky-500/30 p-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center flex-shrink-0" aria-hidden="true">
            <Coins size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white">Aún no hay un sueldo confirmado</p>
            <p className="text-xs text-slate-400">Confírmalo arriba o configura tus fechas de pago para ver tu resumen del período.</p>
          </div>
        </div>
        <Link
          to="/perfil"
          className="self-start sm:self-auto rounded-lg px-4 py-2 bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold interactive-press"
        >
          Configurar sueldo
        </Link>
      </div>
    )
  }

  const left = ledger?.remaining ?? 0
  const pay = outlook?.projection.nextPay
  const days = pay ? differenceInCalendarDays(pay.date, new Date()) : 0
  const end = outlook?.projection.endBalance ?? 0
  const carry = ledger?.carryIn ?? 0

  const balanceSpark = balanceCurve?.slice(-10).map((b) => b.balance)
  const incomeSpark = history?.slice(-6).map((h) => h.income)
  const leftSpark = history?.slice(-6).map((h) => h.left)

  return (
    <div className={compact ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-2 lg:grid-cols-4 gap-3.5'} aria-label="Indicadores del período" role="group">
      <Tile
        compact={compact}
        label={accounts.length > 0 ? 'Dinero en tus cuentas' : 'Dinero en cuenta'}
        value={accounts.length > 0 ? formatCOP(accountsTotal) : outlook ? formatCOP(outlook.cash) : '—'}
        numericValue={accounts.length > 0 ? accountsTotal : outlook ? outlook.cash : null}
        info="Lo que hay en tus cuentas hoy: lo que entró en cada una (sueldos e ingresos), menos lo que pagaste desde ella, más o menos lo que moviste entre cuentas."
        hint={accounts.length > 0 ? `${accounts.length} ${accounts.length === 1 ? 'cuenta activa' : 'cuentas activas'}` : outlook ? 'Lo que tienes hoy' : 'Sin sueldo confirmado'}
        extra={accounts.length > 1 && accounts.some((x) => x.balance > 0) ? (
          <SegmentedBar
            showValue
            className="mt-2.5 !h-6 !p-0 !border-0 !bg-transparent"
            label="Reparto del dinero entre tus cuentas"
            parts={accounts.map((x) => ({ key: x.id, label: x.name, value: Math.max(x.balance, 0), color: x.color ?? '#0ea5e9' }))}
          />
        ) : undefined}
        icon={Landmark}
        wide={!compact}
        tone="#0ea5e9"
        valueClass="text-sky-300"
        spark={balanceSpark}
      />
      <Tile
        compact={compact}
        label="Te queda del período"
        value={ledger ? formatCOP(left) : '—'}
        numericValue={ledger ? left : null}
        hint={carry !== 0 ? `Incluye ${carry > 0 ? 'arrastre' : 'déficit'} ${formatCOP(Math.abs(carry))}` : 'Tras fijos, gastos y reservas'}
        info="Lo que sobra de este período de sueldo después de los fijos pendientes, los gastos adicionales y lo reservado para ocasionales."
        icon={PiggyBank}
        tone="#22c55e"
        valueClass={left < 0 ? 'text-rose-300' : 'text-emerald-300'}
        warn={left < 0}
        spark={leftSpark}
      />
      <Tile
        compact={compact}
        label="Llegarías con"
        value={outlook ? formatCOP(end) : '—'}
        numericValue={outlook ? end : null}
        hint={pay ? `${shortDate(pay.date)} · ${days <= 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días`}` : 'Sin próxima fecha de pago'}
        info="Con cuánto dinero llegas el día del próximo sueldo si pagas todo lo pendiente y respetas lo reservado para ocasionales."
        icon={Flag}
        tone={SERIES.income}
        valueClass={end < 0 ? 'text-rose-300' : 'text-amber-200'}
        warn={end < 0}
        spark={balanceSpark}
      />
      <Tile
        compact={compact}
        label="Ingresos del período"
        value={hasSalary ? formatCOP(income) : '—'}
        numericValue={hasSalary ? income : null}
        hint={ledger && ledger.extraTotal > 0 ? `Incluye ${formatCOP(ledger.extraTotal)} extra` : 'Sueldo del período'}
        info="Todo lo que entró en este período: tu sueldo más los ingresos adicionales."
        icon={Coins}
        wide={!compact}
        tone="#8b5cf6"
        valueClass="text-violet-200"
        spark={incomeSpark}
      />
    </div>
  )
}
