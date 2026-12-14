import { useState, type ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'

const key = (id: string) => `disclosure:${id}`
const read = (id: string, fallback: boolean) => {
  try { const v = localStorage.getItem(key(id)); return v === null ? fallback : v === '1' } catch { return fallback }
}

interface Props {
  /** Remembers whether it was left open (per device), so each person keeps the panel the way they like it. */
  id: string
  title: string
  icon?: LucideIcon
  /** The one figure that matters, always visible on the row even while it is closed. */
  summary?: ReactNode
  summaryTone?: string
  defaultOpen?: boolean
  /** 'card': a row that is its own card · 'inline': a quiet text button inside another card. */
  variant?: 'card' | 'inline'
  /** Always visible under the row, open or not (a warning that must not hide). */
  alert?: ReactNode
  children: ReactNode
}

/**
 * Progressive disclosure for dense panels: the row says what it is and its headline figure; the detail opens with a tap.
 * The height animates with a CSS grid (no layout work in JS), and what is closed is not focusable.
 */
export function Disclosure({ id, title, icon: Icon, summary, summaryTone, defaultOpen = false, variant = 'card', alert, children }: Props) {
  const [open, setOpen] = useState(() => read(id, defaultOpen))
  const toggle = () => {
    const next = !open
    setOpen(next)
    try { localStorage.setItem(key(id), next ? '1' : '0') } catch { /* private mode: it just starts closed next time */ }
  }
  const panelId = `disclosure-${id}`

  const row = (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={panelId}
      className={clsx(
        'flex w-full items-center gap-3 text-left transition',
        variant === 'card' ? 'px-4 py-3 hover:bg-white/[0.03] sm:px-5' : 'py-1.5 text-[#cfd9e0] hover:text-white',
      )}
    >
      {Icon && variant === 'card' && <Icon size={15} className="flex-shrink-0 text-brand-400" aria-hidden="true" />}
      <span className={clsx('min-w-0 truncate', variant === 'card' ? 'flex-1 text-xs font-semibold text-[#d3dde3]' : 'text-[11px] font-semibold')}>{title}</span>
      {summary !== undefined && <span className={clsx('flex-shrink-0 font-mono text-sm font-bold tabular-nums', summaryTone ?? 'text-[#f0fae8]')}>{summary}</span>}
      <ChevronDown size={15} className={clsx('flex-shrink-0 text-[#cfd9e0] transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
    </button>
  )

  const body = (
    <div id={panelId} style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows 200ms ease' }}>
      <div className="min-h-0 overflow-hidden" {...(open ? {} : { inert: '' as unknown as boolean })}>
        <div className={variant === 'card' ? 'space-y-3 border-t border-white/10 px-4 pb-4 pt-3 sm:px-5' : 'space-y-3 pt-2'}>{children}</div>
      </div>
    </div>
  )

  if (variant === 'inline') return <div>{row}{body}</div>
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#181c36] shadow-xl">
      {row}
      {alert && <div className="px-4 pb-3 sm:px-5">{alert}</div>}
      {body}
    </div>
  )
}
