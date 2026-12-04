import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatCOP } from '@/shared'
import { ArrowRight, ArrowUpRight, Check, Home } from 'lucide-react'
import { Avatar } from '@/components/ui/Avatar'
import { useAuth } from '@/hooks/useAuth'

export interface HouseholdDebtCardRow {
  key: string
  householdId: string
  household: string
  /** Name of the debt. */
  debt: string
  /** Why it is here: its agreed date, or that it has none. */
  detail: string
  amount: number
}

/** Someone who still has to pay the user in a household. */
export interface HouseholdReceivableRow {
  key: string
  householdId: string
  household: string
  /** Who owes it. */
  name: string
  amount: number
  photo?: string | null
  color?: string
  /** The user's colour in that household. */
  myColor?: string
}

interface Props {
  title: string
  /** Small text next to the title, e.g. "día 1". */
  subtitle?: string
  rows: HouseholdDebtCardRow[]
  /** What the others owe the user in the same households: shown apart, it is money coming in, not a debt. */
  receivables?: HouseholdReceivableRow[]
  /** Extra line under the cards. */
  meta?: ReactNode
  note?: string
}

/**
 * How a household-debt expense is drawn everywhere (the day it falls on, and the current period's
 * summary): the total of the expense, and under it one card per household with its own debts, what the
 * others owe the user there, and a button that opens that household.
 */
export function HouseholdDebtCard({ title, subtitle, rows, receivables = [], meta, note }: Props) {
  const { user, profile } = useAuth()
  const myName = ((profile as any)?.displayName as string | undefined)?.split(' ')[0] || user?.displayName?.split(' ')[0] || 'Yo'
  const myPhoto = user?.photoURL ?? null
  const total = rows.reduce((sum, r) => sum + r.amount, 0)
  const totalIn = receivables.reduce((sum, r) => sum + r.amount, 0)

  const groups: { householdId: string; household: string; rows: HouseholdDebtCardRow[]; receivables: HouseholdReceivableRow[] }[] = []
  const groupOf = (householdId: string, household: string) => {
    let g = groups.find((x) => x.householdId === householdId)
    if (!g) groups.push(g = { householdId, household, rows: [], receivables: [] })
    return g
  }
  for (const r of rows) groupOf(r.householdId, r.household).rows.push(r)
  for (const r of receivables) groupOf(r.householdId, r.household).receivables.push(r)
  groups.sort((a, b) => a.household.localeCompare(b.household))

  return (
    <div className="rounded-xl border border-dashed border-amber-400/50 bg-gradient-to-br from-amber-500/[0.12] via-[#1f2445] to-[#1f2445] px-3 py-3 shadow-[0_0_28px_-14px_rgba(245,158,11,0.7)]">
      {/* what it is, and where it stands: what the user owes, what they are owed, or that they are even */}
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-amber-400/50 bg-amber-500/20 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.35)]" aria-hidden="true">
          <Home size={14} />
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-[#f3f5f6]">
          {title}
          {subtitle && <span className="text-[11px] font-normal text-[#cfd9e0]"> · {subtitle}</span>}
        </p>
        <span className="flex flex-shrink-0 flex-wrap items-center justify-end gap-1.5">
          {total > 0 && <span className="rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">Debes {formatCOP(total)}</span>}
          {totalIn > 0 && <span className="rounded-md border border-sky-400/50 bg-sky-500/15 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">Te deben {formatCOP(totalIn)}</span>}
          {total === 0 && totalIn === 0 && <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-500"><Check size={11} aria-hidden="true" /> Al día</span>}
        </span>
      </div>

      {/* one line per household, with its debts and who owes the user there, and a way into it */}
      {groups.length > 0 && (
        <ul className="mt-2.5 space-y-2 sm:pl-[38px]">
          {groups.map((g) => (
            <li key={g.householdId} className={`space-y-1 rounded-lg border border-white/10 border-l-2 bg-black/20 px-3 py-2 ${g.rows.length > 0 ? 'border-l-amber-400' : 'border-l-sky-400'}`}>
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-xs font-semibold text-[#dcf1eb]">{g.household}</span>
                <Link to={`/hogar?id=${g.householdId}`} className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-brand-300 transition hover:bg-white/5 hover:text-brand-200">
                  Ver grupo <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              </div>
              {g.rows.map((r) => (
                <div key={r.key} className="flex items-center justify-between gap-3 text-[11px]">
                  <span className="min-w-0 truncate text-[#d3dde3]">{r.debt}<span className="text-[#cfd9e0]/80"> · {r.detail}</span></span>
                  <span className="flex-shrink-0 font-mono text-amber-200">{formatCOP(r.amount)}</span>
                </div>
              ))}
              {/* like the household screen: face → face and the amount, in sky blue because it is owed to the user */}
              {g.receivables.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {g.receivables.map((r) => (
                    <span key={r.key} title={`${r.name} le debe a ${myName} ${formatCOP(r.amount)}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/[0.08] py-0.5 pl-1 pr-2.5 text-[11px] text-sky-200">
                      <Avatar name={r.name} photoURL={r.photo ?? null} color={r.color} size={18} className="!ring-0 flex-shrink-0" />
                      <span className="min-w-0 truncate font-semibold">{r.name}</span>
                      <ArrowRight size={11} className="flex-shrink-0 opacity-60" aria-label="le debe a" />
                      <Avatar name={myName} photoURL={myPhoto} color={r.myColor} size={18} className="!ring-0 flex-shrink-0" />
                      <span className="min-w-0 truncate font-semibold">{myName}</span>
                      <span className="flex-shrink-0 font-mono font-bold tabular-nums">{formatCOP(r.amount)}</span>
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {(meta || note) && (
        <div className="mt-2 space-y-0.5 border-t border-amber-400/20 pt-2 text-[11px] text-[#d3dde3] sm:pl-[38px]">
          {meta && <div>{meta}</div>}
          {note && <p className="italic">{note}</p>}
        </div>
      )}
    </div>
  )
}
