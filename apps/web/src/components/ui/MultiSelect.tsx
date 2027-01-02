import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { clsx } from 'clsx'

export interface MultiOption {
  value: string
  label: string
  /** A coloured dot before the label. */
  color?: string
  /** An icon before the label (wins over the dot). */
  icon?: ReactNode
  /** A number shown at the end (e.g. how many records it has). */
  count?: number
}

interface Props {
  /** What is being filtered ("Tipo", "Cuentas"…). */
  label: string
  options: MultiOption[]
  /** The picked values; empty means all. */
  value: string[]
  onChange: (value: string[]) => void
  /** What the button says with nothing picked. */
  allLabel?: string
  className?: string
  /** On a phone, fill its cell (label on the left, what is picked on the right) — for a grid of filters. */
  block?: boolean
  /** On a phone, which edge the list opens from: 'end' for a filter in the right column, so it does not overflow. */
  align?: 'start' | 'end'
}

/**
 * A compact filter: one button that says what is picked ("Todos", "Fijos", "3 tipos") and opens a list of
 * checkboxes. Nothing picked means everything, so the list never ends up "empty".
 */
export function MultiSelect({ label, options, value, onChange, allLabel = 'Todos', className, block = false, align = 'start' }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const picked = options.filter((o) => value.includes(o.value))
  const summary = picked.length === 0 ? allLabel : picked.length === 1 ? picked[0].label : `${picked.length} seleccionados`
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])

  return (
    <div ref={ref} className={clsx('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        className={clsx(
          'items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] shadow-card transition',
          block ? 'inline-flex max-sm:flex max-sm:w-full' : 'inline-flex',
          picked.length > 0 ? 'border-acc bg-acc/10 text-t1 ring-1 ring-acc/30' : 'border-line bg-s1 text-t1 hover:border-acc/50',
        )}
      >
        <span className={clsx('text-[11px] text-t2', block && 'max-sm:mr-auto')}>{label}</span>
        {picked.length === 1 && (picked[0].icon ?? (picked[0].color && <span className="w-2 h-2 flex-shrink-0 rounded-full" style={{ backgroundColor: picked[0].color }} aria-hidden="true" />))}
        <span className={clsx('font-semibold truncate', block ? 'min-w-0 max-w-[10rem] max-sm:max-w-none' : 'max-w-[10rem]')}>{summary}</span>
        <ChevronDown size={13} className={clsx('text-t2 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <div id={id} role="listbox" aria-multiselectable="true" aria-label={label} className={clsx('absolute z-40 mt-1.5 w-64 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-xl border border-line bg-s1 p-1.5 shadow-2xl', align === 'end' ? 'left-0 max-sm:left-auto max-sm:right-0' : 'left-0')}>
          {options.map((o) => {
            const on = value.includes(o.value)
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => toggle(o.value)}
                className={clsx('w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition', on ? 'bg-acc/10 text-t1' : 'text-t2 hover:bg-s2 hover:text-t1')}
              >
                <span className={clsx('flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border', on ? 'border-brand-400 bg-brand-500 text-on' : 'border-white/25')} aria-hidden="true">
                  {on && <Check size={11} strokeWidth={3} />}
                </span>
                {o.icon ?? (o.color && <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: o.color }} aria-hidden="true" />)}
                <span className="flex-1 truncate font-medium">{o.label}</span>
                {o.count !== undefined && <span className="font-mono text-[10px] text-t2">{o.count}</span>}
              </button>
            )
          })}
          <div className="mt-1 flex items-center justify-between border-t border-white/[0.06] px-2.5 pt-1.5 pb-0.5">
            <button type="button" onClick={() => onChange([])} disabled={value.length === 0} className="text-[11px] font-semibold text-brand-300 hover:text-brand-200 disabled:opacity-40">
              Ver {allLabel.toLowerCase()}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="text-[11px] font-semibold text-t3 hover:text-white">Listo</button>
          </div>
        </div>
      )}
    </div>
  )
}
