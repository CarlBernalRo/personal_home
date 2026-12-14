import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { Zap, Hand, CircleCheck } from 'lucide-react'
import { formatCOP, type PayProjection } from '@/shared'

const shortDate = (d: Date) => format(d, "d 'de' MMM", { locale: es })

/**
 * Of what is still to pay before the next salary: what the bank debits by itself and what is on you. What was already
 * debited by itself this period is no longer ahead, so it is said apart (otherwise "se debita solo: $0" reads as if none had).
 */
export function AutoManualCard({ projection, paidAuto }: { projection: PayProjection; paidAuto?: { total: number; count: number } }) {
  const auto = projection.outflows.filter((o) => o.auto)
  const manual = projection.outflows.filter((o) => !o.auto)
  const done = paidAuto && paidAuto.count > 0 ? paidAuto : null
  if (auto.length === 0 && manual.length === 0 && !done) return null

  return (
    <div className="rounded-2xl border border-white/10 bg-[#181c36] p-4 sm:p-5 space-y-3 shadow-xl">
      <p className="text-xs font-semibold text-[#d3dde3]">Lo que falta por pagar · hasta el {shortDate(projection.nextPay.date)}</p>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3">
          <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-cyan-200"><Zap size={12} /> Se debitará solo</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-cyan-100">{formatCOP(projection.autoTotal)}</p>
          <p className="text-[10px] text-[#cfd9e0]">{auto.length} {auto.length === 1 ? 'pago' : 'pagos'}</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#c7ccd1]"><Hand size={12} /> Lo pagas tú</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-[#f0fae8]">{formatCOP(projection.manualTotal)}</p>
          <p className="text-[10px] text-[#cfd9e0]">{manual.length} {manual.length === 1 ? 'pago' : 'pagos'}</p>
        </div>
      </div>

      {done && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-[#dcf1eb]">
          <CircleCheck size={14} className="flex-shrink-0 text-[#6ee7b7]" aria-hidden="true" />
          <span>Ya debitados solos: <span className="font-mono font-bold">{formatCOP(done.total)}</span> · {done.count} {done.count === 1 ? 'pago' : 'pagos'}</span>
        </p>
      )}

      {auto.length > 0 && (
        <div className="stagger space-y-1 border-t border-white/10 pt-2">
          <p className="text-[10px] uppercase tracking-wider text-[#cfd9e0]">Ten el saldo para estos débitos</p>
          {auto.map((o) => (
            <div key={o.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-cyan-100">{o.concept} <span className="text-[#cfd9e0]">· {shortDate(o.date)}</span></span>
              <span className="font-mono text-cyan-200 flex-shrink-0">{formatCOP(o.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
