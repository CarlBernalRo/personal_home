import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { formatCOP } from '@/shared'
import { Avatar } from '@/components/ui/Avatar'

interface Props {
  plan: { from: string; to: string; amount: number }[]
  nameOf: (uid: string) => string
  photoOf: (uid: string) => string | null | undefined
  me: string
  movements: number
  total: number
  progress: number
  onReport: () => void
}

/**
 * The answer the group page exists for, in one band: who pays whom and how much, face to face. The rest of the page
 * (people, movements) explains it.
 */
export function SettleHero({ plan, nameOf, photoOf, me, movements, total, progress, onReport }: Props) {
  const shown = plan.slice(0, 3)
  const label = (uid: string) => nameOf(uid)
  return (
    <section aria-label="Quién le paga a quién" className="relative flex-shrink-0 overflow-hidden rounded-3xl p-5 text-on shadow-card sm:p-6" style={{ background: 'var(--grad-hero)' }}>
      <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-on/10" aria-hidden="true" />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        {plan.length === 0 ? (
          <div className="flex items-center gap-3">
            <CheckCircle2 size={34} aria-hidden="true" />
            <div>
              <p className="font-display text-2xl font-bold">Están a paz y salvo</p>
              <p className="text-sm text-on/85">Nadie le debe nada a nadie en este grupo.</p>
            </div>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {shown.map((p) => (
              <li key={`${p.from}-${p.to}`} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="flex items-center gap-2">
                  <Avatar name={label(p.from)} photoURL={photoOf(p.from) ?? null} size={44} className="!ring-on/70" />
                  <ArrowRight size={22} aria-hidden="true" className="text-on/80" />
                  <Avatar name={label(p.to)} photoURL={photoOf(p.to) ?? null} size={44} className="!ring-on/70" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-on/90">
                    {p.from === me ? `Le debes a ${label(p.to)}` : p.to === me ? `${label(p.from)} te debe` : `${label(p.from)} le debe a ${label(p.to)}`}
                  </span>
                  <span className="block font-display text-3xl font-bold tabular-nums sm:text-4xl">{formatCOP(p.amount)}</span>
                </span>
              </li>
            ))}
            {plan.length > shown.length && <li className="text-xs text-on/85">y {plan.length - shown.length} pagos más en el plan</li>}
          </ul>
        )}

        <div className="flex flex-col gap-3 lg:w-[300px]">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-on/90">
              <span>Ya cubierto</span><span className="tabular-nums">{progress}%</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-on/20" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Parte de los gastos del grupo ya cubierta">
              <div className="h-full rounded-full bg-sun" style={{ width: `${progress}%` }} />
            </div>
          </div>
          <p className="text-xs text-on/85">{movements} {movements === 1 ? 'movimiento' : 'movimientos'} · {formatCOP(total)} registrados</p>
          <button type="button" onClick={onReport} className="self-start rounded-full bg-on/15 px-4 py-2 text-xs font-bold text-on transition hover:bg-on/25">
            Ver el reporte de cuentas
          </button>
        </div>
      </div>
    </section>
  )
}
