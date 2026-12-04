import { formatCOP } from '@/shared'
import { AppIcon } from '@/components/ui/AppIcon'

export interface RankItem {
  key: string
  label: string
  icon: string
  color: string
  value: number
}

/** Ranked horizontal bars (Executive BI style): crisp hairline rows, tabular values, and bars in the colour of their category. */
export function RankBars({ items, label, onSelect }: { items: RankItem[]; label: string; onSelect?: (item: RankItem) => void }) {
  const total = items.reduce((s, i) => s + i.value, 0)
  const max = Math.max(...items.map((i) => i.value), 1)
  return (
    <ul className="divide-y divide-white/[0.06]" aria-label={label}>
      {items.map((i) => {
        const pct = total > 0 ? Math.round((i.value / total) * 100) : 0
        const Row = onSelect ? 'button' : 'div'
        return (
          <li key={i.key} className="min-w-0 py-2 first:pt-0 last:pb-0" title={`${i.label}: ${formatCOP(i.value)} · ${pct}%`}>
            <Row
              {...(onSelect ? { type: 'button' as const, onClick: () => onSelect(i), 'aria-label': `Ver el detalle de ${i.label}: ${formatCOP(i.value)}` } : {})}
              className={`block w-full text-left ${onSelect ? 'rounded-md -mx-1 px-1 py-0.5 hover:bg-white/[0.05] cursor-pointer' : ''}`}
            >
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 min-w-0 text-slate-200 font-medium">
                <AppIcon name={i.icon} size={13} className="flex-shrink-0 text-slate-400" />
                <span className="truncate">{i.label}</span>
              </span>
              <span className="flex-shrink-0 font-mono tabular-nums font-bold text-white">
                {formatCOP(i.value)} <span className="font-normal text-slate-400 text-[11px]">· {pct}%</span>
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-[2px] bg-[#23284d]" aria-hidden="true">
              <div
                className="h-full rounded-[2px] transition-all duration-500 bar-fill-in"
                style={{
                  width: `${Math.max(2, (i.value / max) * 100)}%`,
                  backgroundColor: i.color,
                }}
              />
            </div>
            </Row>
          </li>
        )
      })}
    </ul>
  )
}
