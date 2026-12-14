import { forwardRef, useCallback, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { addDays, addMonths, format, isSameDay, startOfMonth, startOfWeek } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { clsx } from 'clsx'

/**
 * A date (yyyy-MM-dd) or month (yyyy-MM) field with its own calendar, the same on every phone and desktop (the native one
 * differs per browser and on some never opens). A hidden real input holds the value, so it works both controlled
 * (value + onChange) and with react-hook-form's `register` (ref).
 */
type Props = InputHTMLAttributes<HTMLInputElement> & { mode: 'date' | 'month' }

const iso = (d: Date, mode: 'date' | 'month') => format(d, mode === 'date' ? 'yyyy-MM-dd' : 'yyyy-MM')
const parse = (v: string): Date | null => {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(v)
  return m ? new Date(+m[1], +m[2] - 1, m[3] ? +m[3] : 1) : null
}
const label = (v: string, mode: 'date' | 'month') => {
  const d = parse(v)
  if (!d) return mode === 'date' ? 'Elegir fecha' : 'Elegir mes'
  if (mode === 'month') return format(d, 'MMMM yyyy', { locale: es })
  const today = new Date()
  const rel = isSameDay(d, today) ? 'Hoy · ' : isSameDay(d, addDays(today, -1)) ? 'Ayer · ' : isSameDay(d, addDays(today, 1)) ? 'Mañana · ' : ''
  return rel + format(d, rel ? "d 'de' MMM" : "EEE d 'de' MMM yyyy", { locale: es })
}

export const DateField = forwardRef<HTMLInputElement, Props>(({ mode, value, defaultValue, onChange, onBlur, disabled, min, max, className, ...rest }, ref) => {
  const inner = useRef<HTMLInputElement | null>(null)
  const [own, setOwn] = useState(() => String(value ?? defaultValue ?? ''))
  const [open, setOpen] = useState(false)
  const current = value !== undefined ? String(value) : own
  const [shown, setShown] = useState<Date>(() => startOfMonth(parse(current) ?? new Date()))

  // react-hook-form writes `el.value = …` on reset/setValue without any event: watch the setter so the label follows
  const setRefs = useCallback((el: HTMLInputElement | null) => {
    inner.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }, [ref])
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const desc = Object.getOwnPropertyDescriptor(el, 'value') ?? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
    Object.defineProperty(el, 'value', { configurable: true, get: () => desc.get!.call(el), set: (v) => { desc.set!.call(el, v); setOwn(String(v)) } })
    setOwn(desc.get!.call(el) as string)
    return () => { Object.defineProperty(el, 'value', desc) }
  }, [])

  const pick = (d: Date) => {
    const el = inner.current
    if (!el) return
    const next = iso(d, mode)
    // through the native setter and a real event, so both React's onChange and the form library notice it
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, next)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    setOwn(next)
    setOpen(false)
  }
  const toggle = () => {
    if (!open) setShown(startOfMonth(parse(current) ?? new Date()))
    setOpen((o) => !o)
  }
  const outside = (d: Date) => (min !== undefined && iso(d, mode) < String(min)) || (max !== undefined && iso(d, mode) > String(max))
  const selected = parse(current)
  const today = new Date()

  const days = Array.from({ length: 42 }, (_, i) => addDays(startOfWeek(shown, { weekStartsOn: 1 }), i))
  const weeks = days[35].getMonth() === shown.getMonth() ? days : days.slice(0, 35)
  const chip = 'rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-40'

  return (
    <div>
      <input {...rest} ref={setRefs} type="text" tabIndex={-1} aria-hidden="true" className="sr-only" defaultValue={value === undefined ? defaultValue : undefined} value={value} onChange={onChange ?? (() => {})} onBlur={onBlur} />
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={disabled} onClick={toggle} aria-expanded={open}
          className={clsx('flex min-h-[42px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/15 bg-[#1f2445] px-3 text-left text-sm font-semibold text-[#f0fae8] transition disabled:opacity-50', open ? 'border-brand-400' : 'hover:border-white/30', className)}>
          <CalendarDays size={16} className="flex-shrink-0 text-brand-300" aria-hidden="true" />
          <span className="min-w-0 truncate first-letter:uppercase">{label(current, mode)}</span>
        </button>
        {mode === 'date' && !disabled && [['Hoy', 0], ['Ayer', -1]].map(([text, offset]) => {
          const d = addDays(today, offset as number)
          const on = !!selected && isSameDay(selected, d)
          return <button key={text} type="button" disabled={outside(d)} onClick={() => pick(d)} aria-pressed={on} className={clsx(chip, 'min-h-[42px]', on ? 'border-brand-400/60 bg-brand-500/20 text-brand-200' : 'border-white/10 bg-[#1f2445] text-[#d3dde3] hover:border-white/30')}>{text}</button>
        })}
      </div>

      {open && !disabled && (
        <div className="mt-2 rounded-xl border border-white/10 bg-[#141830] p-2 fade-in" data-no-swipe>
          <div className="mb-1 flex items-center justify-between">
            <button type="button" aria-label="Anterior" onClick={() => setShown(addMonths(shown, mode === 'date' ? -1 : -12))} className="rounded-lg p-2 text-[#d3dde3] hover:bg-white/10"><ChevronLeft size={16} /></button>
            <span className="text-sm font-bold capitalize text-[#f0fae8]">{format(shown, mode === 'date' ? 'MMMM yyyy' : 'yyyy', { locale: es })}</span>
            <button type="button" aria-label="Siguiente" onClick={() => setShown(addMonths(shown, mode === 'date' ? 1 : 12))} className="rounded-lg p-2 text-[#d3dde3] hover:bg-white/10"><ChevronRight size={16} /></button>
          </div>
          {mode === 'date' ? (
            <div className="grid grid-cols-7 gap-0.5 text-center">
              {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i} className="py-1 text-[10px] font-bold text-[#8a93b8]">{d}</span>)}
              {weeks.map((d) => {
                const on = !!selected && isSameDay(d, selected)
                return (
                  <button key={d.getTime()} type="button" disabled={outside(d)} onClick={() => pick(d)} aria-label={format(d, "d 'de' MMMM yyyy", { locale: es })} aria-pressed={on}
                    className={clsx('h-9 rounded-lg text-xs font-semibold transition disabled:opacity-25', on ? 'bg-sky-500 text-white' : isSameDay(d, today) ? 'border border-brand-400/60 text-brand-200' : d.getMonth() === shown.getMonth() ? 'text-[#f0fae8] hover:bg-white/10' : 'text-[#6b73a0] hover:bg-white/5')}>
                    {d.getDate()}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              {Array.from({ length: 12 }, (_, m) => new Date(shown.getFullYear(), m, 1)).map((d) => {
                const on = !!selected && d.getFullYear() === selected.getFullYear() && d.getMonth() === selected.getMonth()
                return <button key={d.getMonth()} type="button" disabled={outside(d)} onClick={() => pick(d)} aria-pressed={on} className={clsx('h-10 rounded-lg text-xs font-semibold capitalize transition disabled:opacity-25', on ? 'bg-sky-500 text-white' : 'text-[#f0fae8] hover:bg-white/10')}>{format(d, 'MMM', { locale: es })}</button>
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
})
DateField.displayName = 'DateField'
