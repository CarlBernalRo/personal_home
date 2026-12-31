import { useId, useState } from 'react'
import { clsx } from 'clsx'
import { ChevronDown, Clock, X } from 'lucide-react'
import { formatReminderTime } from '@/shared'

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]

/** "HH:mm" (24 h) ↔ the parts people pick: hour 1–12, minute and a. m. / p. m. */
function split(v: string): { h: number; m: number; pm: boolean } | null {
  const [hh, mm] = v.split(':').map(Number)
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null
  return { h: hh % 12 === 0 ? 12 : hh % 12, m: mm, pm: hh >= 12 }
}
function join(h: number, m: number, pm: boolean): string {
  const hh = (h % 12) + (pm ? 12 : 0)
  return `${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * A time of day, picked in the app's own style instead of the browser's clock: the hours 1 to 12, the minutes every 5,
 * and a. m. / p. m. It opens in place under the field (no floating menu to fall off a dialog), and can be cleared.
 * `value` is "HH:mm" in 24 h, or '' for no time.
 */
export function TimePicker({ label, value, onChange, placeholder = 'Sin hora' }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const cur = split(value)
  const pick = (part: { h?: number; m?: number; pm?: boolean }) => {
    // the first touch on an empty field starts on the hour picked, on the dot, in the morning (noon counts as p. m.)
    const h = part.h ?? cur?.h ?? 8
    const m = part.m ?? cur?.m ?? 0
    const pm = part.pm ?? cur?.pm ?? (part.h === 12)
    onChange(join(h, m, pm))
  }
  const cell = (on: boolean) => clsx(
    'rounded-xl py-2 text-sm font-semibold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acc',
    on ? 'bg-acc text-on shadow-[0_6px_14px_-8px_rgb(124_58_237/0.9)]' : 'bg-s2 text-t1 hover:bg-acc/15',
  )

  return (
    <div className="space-y-1.5">
      <span id={`${id}-l`} className="block text-xs font-semibold text-t2">{label}</span>
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={`${id}-p`}
          aria-labelledby={`${id}-l`}
          className={clsx(
            'flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border bg-s2 px-3 py-2.5 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acc',
            open ? 'border-acc' : 'border-line hover:border-acc/50',
          )}
        >
          <Clock size={16} className={value ? 'text-acc-fg' : 'text-t3'} aria-hidden="true" />
          <span className={clsx('flex-1 font-semibold', value ? 'text-t1' : 'text-t3')}>{value ? formatReminderTime(value) : placeholder}</span>
          <ChevronDown size={16} className={clsx('text-t3 transition', open && 'rotate-180')} aria-hidden="true" />
        </button>
        {value && (
          <button type="button" onClick={() => { onChange(''); setOpen(false) }} aria-label="Quitar la hora"
            className="flex items-center gap-1 rounded-xl border border-line bg-s1 px-3 text-xs font-semibold text-t2 transition hover:border-danger/50 hover:text-danger">
            <X size={14} aria-hidden="true" /> Sin hora
          </button>
        )}
      </div>

      {open && (
        <div id={`${id}-p`} className="expand-in space-y-3 rounded-2xl border border-line bg-s1 p-3 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-t3">Hora</p>
            <div role="radiogroup" aria-label="Mañana o tarde" className="flex gap-1 rounded-full bg-s2 p-0.5">
              {([['a. m.', false], ['p. m.', true]] as const).map(([t, pm]) => (
                <button key={t} type="button" role="radio" aria-checked={!!cur && cur.pm === pm} onClick={() => pick({ pm })}
                  className={clsx('rounded-full px-3 py-1 text-xs font-bold transition', cur && cur.pm === pm ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}>
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {HOURS.map((h) => <button key={h} type="button" aria-pressed={cur?.h === h} onClick={() => pick({ h })} className={cell(cur?.h === h)}>{h}</button>)}
          </div>
          <p className="text-[11px] font-semibold text-t3">Minutos</p>
          <div className="grid grid-cols-6 gap-1.5">
            {MINUTES.map((m) => <button key={m} type="button" aria-pressed={cur?.m === m} onClick={() => pick({ m })} className={cell(cur?.m === m)}>:{String(m).padStart(2, '0')}</button>)}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <span className="text-xs text-t2">{value ? <>A las <b className="text-t1">{formatReminderTime(value)}</b>, hora de Colombia</> : 'Elige la hora'}</span>
            <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-acc px-4 py-1.5 text-xs font-bold text-on transition hover:brightness-110">Listo</button>
          </div>
        </div>
      )}
    </div>
  )
}
