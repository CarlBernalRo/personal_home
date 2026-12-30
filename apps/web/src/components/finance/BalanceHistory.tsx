import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Scale } from 'lucide-react'
import { clsx } from 'clsx'
import { ADJUSTMENT_CAUSES, formatCOP } from '@/shared'
import type { AdjustmentCause } from '@/shared'
import { getAccountAdjustments, getAccountTransfers } from '@/lib/firestore'
import { SkeletonList } from '@/components/ui/Skeleton'
import { EmptyMark } from '@/components/ui/AppIcon'

type Row =
  | { kind: 'transfer'; id: string; date: Date; amount: number; fromId: string; toId: string; note: string }
  | { kind: 'adjust'; id: string; date: Date; difference: number; accountId: string; cause: AdjustmentCause; note: string; appBalance: number; bankBalance: number }

const day = (d: Date) => d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })
const causeLabel = (c: AdjustmentCause) => ADJUSTMENT_CAUSES.find(x => x.id === c)?.label ?? 'Sin causa'

/**
 * What moved money between the user's own accounts, and every descuadre with its cause. Answers "why does this account
 * hold what it holds" without mixing in spending: the cause tally on top is the typology to study descuadres over time.
 */
export function BalanceHistory({ userId, accounts, reloadKey }: { userId: string; accounts: { id: string; name: string }[]; reloadKey?: unknown }) {
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    let live = true
    Promise.all([getAccountTransfers(userId), getAccountAdjustments(userId)]).then(([ts, as]) => {
      if (!live) return
      const out: Row[] = [
        ...ts.map((t: any) => ({ kind: 'transfer' as const, id: t.id, date: t.date as Date, amount: t.amount, fromId: t.fromId, toId: t.toId, note: t.note ?? '' })),
        ...as.map((a: any) => ({ kind: 'adjust' as const, id: a.id, date: a.date as Date, difference: a.difference ?? 0, accountId: a.accountId, cause: a.cause ?? 'unknown', note: a.note ?? '', appBalance: a.appBalance, bankBalance: a.bankBalance })),
      ]
      out.sort((x, y) => +y.date - +x.date)
      setRows(out)
    }).catch(() => live && setRows([]))
    return () => { live = false }
  }, [userId, reloadKey])

  const name = (id: string) => accounts.find(a => a.id === id)?.name ?? 'Cuenta borrada'

  const tally = useMemo(() => {
    const m = new Map<AdjustmentCause, { n: number; sum: number }>()
    for (const r of rows ?? []) if (r.kind === 'adjust') {
      const t = m.get(r.cause) ?? { n: 0, sum: 0 }
      t.n++; t.sum += r.difference; m.set(r.cause, t)
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n)
  }, [rows])

  if (!rows) return <SkeletonList count={4} />
  if (!rows.length) return (
    <div className="rounded-3xl border border-line bg-s1 p-8 text-center">
      <EmptyMark name="bank" />
      <p className="text-sm font-semibold text-t1">Aún no hay traslados ni descuadres</p>
      <p className="mt-1 text-xs text-t2">Cuando muevas saldo entre cuentas o cuadres una cuenta con el banco, queda aquí con su motivo.</p>
    </div>
  )

  return (
    <div className="space-y-5">
      {tally.length > 0 && (
        <section aria-labelledby="descuadre-causas" className="rounded-3xl border border-line bg-s1 p-4 sm:p-5">
          <h2 id="descuadre-causas" className="text-base font-display text-t1">Por qué se descuadran tus cuentas</h2>
          <p className="mt-0.5 text-xs text-t2">Cada descuadre guardó su causa; así ves cuál se repite.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {tally.map(([c, t]) => (
              <li key={c} className="flex items-center justify-between gap-3 rounded-2xl bg-s2 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-t1">{causeLabel(c)}</span>
                  <span className="block text-[11px] text-t2">{t.n} {t.n === 1 ? 'vez' : 'veces'}</span>
                </span>
                <span className={clsx('flex-shrink-0 font-mono text-sm font-bold', t.sum < 0 ? 'text-danger' : 'text-pos')}>
                  {t.sum > 0 ? '+' : ''}{formatCOP(t.sum)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="historial-saldos">
        <h2 id="historial-saldos" className="mb-2 text-base font-display text-t1">Historial</h2>
        <ul className="space-y-2">
          {rows.map(r => (
            <li key={r.id} className="flex items-start gap-3 rounded-2xl border border-line bg-s1 px-4 py-3">
              <span className={clsx('mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl',
                r.kind === 'transfer' ? 'bg-info/15 text-info' : 'bg-hot/15 text-hot-fg')} aria-hidden>
                {r.kind === 'transfer' ? <ArrowLeftRight size={16} /> : <Scale size={16} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-sm font-semibold text-t1">
                    {r.kind === 'transfer' ? `${name(r.fromId)} → ${name(r.toId)}` : `Descuadre en ${name(r.accountId)}`}
                  </p>
                  <p className={clsx('flex-shrink-0 font-mono text-sm font-bold',
                    r.kind === 'transfer' ? 'text-t1' : r.difference < 0 ? 'text-danger' : 'text-pos')}>
                    {r.kind === 'transfer' ? formatCOP(r.amount) : `${r.difference > 0 ? '+' : ''}${formatCOP(r.difference)}`}
                  </p>
                </div>
                <p className="mt-0.5 text-[11px] text-t2">
                  {r.kind === 'transfer' ? 'Traslado' : causeLabel(r.cause)} · {day(r.date)}
                </p>
                {r.kind === 'adjust' && (
                  <p className="mt-0.5 text-[11px] text-t3">App {formatCOP(r.appBalance)} · banco {formatCOP(r.bankBalance)}</p>
                )}
                {r.note && <p className="mt-1 text-xs text-t2">{r.note}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
