import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'

/** The chip that names what a pending item is (its colour also tints the icon and the bar on the left). */
export function KindChip({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ color, borderColor: color + '55', backgroundColor: color + '14' }}>
      {children}
    </span>
  )
}

interface Props {
  ariaLabel: string
  /** Colour of the kind (hex): the bar, the icon box and the chip share it. */
  color: string
  Icon: LucideIcon
  title: ReactNode
  /** Right side, big: the amount with its sign. */
  amount: ReactNode
  amountTone: string
  /** Small line under the title: kind chip, date, category, who… */
  meta: ReactNode
  /** Explanations, the comment, family forwarding, tags: between the header and the footer. */
  children?: ReactNode
  /** Footer, left: usually the account it moves. */
  controls?: ReactNode
  /** Footer, right: Descartar / Confirmar. */
  actions: ReactNode
}

/**
 * One thing waiting to be confirmed, the same for every kind: a slim colour bar, the icon, what it is and how much on the
 * first line, the explanations under it, and a footer with the account on the left and the buttons on the right.
 */
export function PendingShell({ ariaLabel, color, Icon, title, amount, amountTone, meta, children, controls, actions }: Props) {
  return (
    <article aria-label={ariaLabel} className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#1f2445] transition-colors hover:border-white/20">
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: color }} aria-hidden="true" />
      <div className="space-y-3 p-4 pl-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl border" style={{ color, borderColor: color + '44', backgroundColor: color + '1a' }} aria-hidden="true">
            <Icon size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-base font-bold leading-snug text-[#f3f5f6]">{title}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-[#d3dde3]">{meta}</div>
          </div>
          <p className={clsx('flex-shrink-0 text-right font-mono text-lg font-bold leading-tight tabular-nums', amountTone)}>{amount}</p>
        </div>

        {children}

        <div className="flex flex-wrap items-end gap-3 border-t border-white/[0.06] pt-3">
          {controls && <div className="min-w-[220px] flex-1">{controls}</div>}
          <div className="ml-auto flex flex-shrink-0 items-center gap-2">{actions}</div>
        </div>
      </div>
    </article>
  )
}
