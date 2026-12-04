import type { ReactNode } from 'react'
import { clsx } from 'clsx'
import { Inbox, ReceiptText, type LucideIcon } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { AppIcon } from '@/components/ui/AppIcon'
import { useMoneyMask } from '@/hooks/useMoneyMask'

export interface DetailRow {
  key: string
  label: string
  sub?: string
  amount: number
  /** AppIcon name and colour of the category it belongs to. */
  icon?: string
  color?: string
  badge?: { label: string; className: string }
  /** Anything else of the row (account, receipt), under it. */
  extra?: ReactNode
}

export interface Detail {
  title: string
  /** Colour and icon of what was clicked. */
  tone?: string
  icon?: LucideIcon
  /** What the big figure is. */
  caption?: string
  /** The big figure, when it is not simply the sum of the rows. */
  total?: number
  /** Part of a whole, drawn as a bar under the big figure. */
  share?: { pct: number; of: string }
  /** Figures shown above the list (a period's totals, for instance). */
  summary?: { label: string; value: number; color?: string }[]
  /** What the list is, when it is not obvious from the title. */
  listTitle?: string
  note?: string
  /** The rows are an addition and subtraction that ends in the total. */
  signed?: boolean
  rows: DetailRow[]
}

/** What a figure or a mark of a chart is made of. */
export function DetailModal({ detail, onClose }: { detail: Detail | null; onClose: () => void }) {
  const money = useMoneyMask()
  if (!detail) return null
  const { rows, signed } = detail
  const total = detail.total ?? rows.reduce((s, r) => s + r.amount, 0)
  const max = Math.max(...rows.map((r) => Math.abs(r.amount)), 1)
  const tone = detail.tone ?? '#0ea5e9'
  const Icon = detail.icon ?? ReceiptText
  return (
    <Modal open onClose={onClose} title={detail.title}>
      <div className="space-y-5">
        <div
          className="rounded-2xl border p-4"
          style={{ borderColor: `${tone}55`, background: `linear-gradient(135deg, ${tone}30, ${tone}08)` }}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${tone}33`, color: tone }} aria-hidden="true">
              <Icon size={22} />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-slate-300">{detail.caption ?? 'Total'}</p>
              <p className="break-words font-mono text-3xl font-extrabold tracking-tight text-white">{total < 0 ? '−' : ''}{money(Math.abs(total))}</p>
            </div>
          </div>
          {detail.share && (
            <div className="mt-3">
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/30" aria-hidden="true">
                <div className="bar-fill-in h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, detail.share.pct))}%`, backgroundColor: tone }} />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-300">{detail.share.pct}% de {detail.share.of}</p>
            </div>
          )}
        </div>

        {detail.summary && (
          <dl className="grid grid-cols-2 gap-2">
            {detail.summary.map((s) => (
              <div key={s.label} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                <dt className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  {s.color && <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />}
                  {s.label}
                </dt>
                <dd className="truncate font-mono text-sm font-bold text-white">{money(s.value)}</dd>
              </div>
            ))}
          </dl>
        )}

        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {detail.listTitle ?? 'Movimientos'}{signed ? '' : ` · ${rows.length}`}
          </p>
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 py-8 text-slate-400">
              <Inbox size={22} aria-hidden="true" />
              <p className="text-xs">No hay nada aquí.</p>
            </div>
          ) : (
            <ul className="stagger space-y-1.5">
              {rows.map((r) => {
                const color = r.color ?? tone
                const minus = signed && r.amount < 0
                return (
                  <li key={r.key} className="rounded-xl border border-white/[0.07] bg-white/[0.035] px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: `${color}26`, color }} aria-hidden="true">
                        {r.icon ? <AppIcon name={r.icon} size={17} /> : <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-100">{r.label}</span>
                        {(r.sub || r.badge) && (
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                            {r.badge && <span className={clsx('rounded-full border px-1.5 text-[10px] font-semibold', r.badge.className)}>{r.badge.label}</span>}
                            {r.sub}
                          </span>
                        )}
                      </span>
                      <span className={clsx('flex-shrink-0 font-mono text-sm font-bold', minus ? 'text-rose-300' : signed ? 'text-emerald-300' : 'text-white')}>
                        {signed ? (minus ? '− ' : '+ ') : ''}{money(Math.abs(r.amount))}
                      </span>
                    </div>
                    {r.extra && <div className="ml-12 mt-1">{r.extra}</div>}
                    {!signed && rows.length > 1 && (
                      <div className="ml-12 mt-1.5 h-1 rounded-full bg-white/[0.07]" aria-hidden="true">
                        <div className="bar-fill-in h-full rounded-full" style={{ width: `${(r.amount / max) * 100}%`, backgroundColor: color }} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {detail.note && <p className="text-[11px] leading-relaxed text-slate-400">{detail.note}</p>}
      </div>
    </Modal>
  )
}
