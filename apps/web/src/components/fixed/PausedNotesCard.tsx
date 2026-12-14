import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { ChevronRight, NotebookText, PauseCircle } from 'lucide-react'
import { clsx } from 'clsx'
import { Disclosure } from '@/components/ui/Disclosure'
import { isPaused, monthKey } from '@/shared'

interface Props {
  expenses: any[]
  onManage: () => void
}

const monthName = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return format(new Date(y, mo - 1, 1), 'MMM yyyy', { locale: es })
}

type Tab = 'paused' | 'notes'

/**
 * Expenses switched off (now or from a coming month) and the notes left on them. Two different things, so one is shown at
 * a time; a note is one line until it is opened, so a long agreement does not push everything else down.
 */
export function PausedNotesCard({ expenses, onManage }: Props) {
  const current = monthKey(new Date())

  const paused = useMemo(
    () => expenses.filter((e) => !e.oneTime && !e.archivedAt).flatMap((e) => { // a scheduled payment is switched off after its month by design
      const ranges: { from: string; until?: string }[] = e.pauses ?? []
      // the range that is active now, else the next one that starts later
      const range = ranges.find((r) => r.from <= current && (!r.until || current < r.until))
        ?? [...ranges].filter((r) => r.from > current).sort((a, b) => a.from.localeCompare(b.from))[0]
      return range ? [{ e, range, now: isPaused(e, current) }] : []
    }).sort((a, b) => Number(b.now) - Number(a.now) || a.range.from.localeCompare(b.range.from)),
    [expenses, current],
  )
  const noted = useMemo(() => expenses.filter((e) => !e.archivedAt && (e.notes ?? '').trim()), [expenses])

  const [tab, setTab] = useState<Tab>(paused.length > 0 ? 'paused' : 'notes')
  const [openNote, setOpenNote] = useState<string | null>(null)

  if (paused.length === 0 && noted.length === 0) return null
  const shown: Tab = tab === 'paused' && paused.length === 0 ? 'notes' : tab === 'notes' && noted.length === 0 ? 'paused' : tab

  const count = (Icon: typeof PauseCircle, n: number, label: string) => n > 0 && (
    <span className="inline-flex items-center gap-1" title={`${n} ${label}`}><Icon size={13} aria-hidden="true" /> {n}</span>
  )

  return (
    <Disclosure
      id="money-paused-notes"
      icon={PauseCircle}
      title="Pausados y notas"
      summary={<span className="inline-flex items-center gap-2.5 text-xs">{count(PauseCircle, paused.length, 'pausados')}{count(NotebookText, noted.length, 'con anotaciones')}</span>}
      summaryTone="text-[#d3dde3]"
    >
      {paused.length > 0 && noted.length > 0 && (
        <div role="tablist" aria-label="Pausados o anotaciones" className="flex gap-1 rounded-full border border-white/10 bg-[#141830] p-0.5">
          {([['paused', 'Pausados', paused.length], ['notes', 'Anotaciones', noted.length]] as const).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={shown === id}
              onClick={() => setTab(id)}
              className={clsx('flex-1 rounded-full px-3 py-1 text-[11px] font-semibold transition', shown === id ? 'bg-sky-500 text-white' : 'text-[#d3dde3] hover:bg-white/5')}
            >
              {label} <span className="font-mono opacity-75">{n}</span>
            </button>
          ))}
        </div>
      )}

      {shown === 'paused' && (
        <ul className="divide-y divide-white/[0.06]">
          {paused.map(({ e, range, now }) => (
            <li key={e.id}>
              <button type="button" onClick={onManage} title="Reactivarlo o cambiar las fechas, en la configuración" className="flex w-full items-center gap-2.5 py-2 text-left transition hover:bg-white/[0.03]">
                <PauseCircle size={15} className={clsx('flex-shrink-0', now ? 'text-amber-300' : 'text-[#cfd9e0]')} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#f0fae8]">{e.concept}</span>
                <span className={clsx('flex-shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold', now ? 'border-amber-300/30 bg-amber-400/10 text-amber-200' : 'border-white/15 text-[#d3dde3]')}>
                  {now ? (range.until ? `hasta ${monthName(range.until)}` : 'sin fecha de fin') : `desde ${monthName(range.from)}`}
                </span>
                <ChevronRight size={14} className="flex-shrink-0 text-[#cfd9e0]" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {shown === 'notes' && (
        <ul className="divide-y divide-white/[0.06]">
          {noted.map((e) => {
            const text = e.notes.trim() as string
            const open = openNote === e.id
            const long = text.includes('\n') || text.length > 48
            return (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => long && setOpenNote(open ? null : e.id)}
                  aria-expanded={long ? open : undefined}
                  className={clsx('flex w-full items-start gap-2.5 py-2 text-left', long ? 'transition hover:bg-white/[0.03]' : 'cursor-default')}
                >
                  <NotebookText size={15} className="mt-0.5 flex-shrink-0 text-brand-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[#f0fae8]">{e.concept}</span>
                    <span className={clsx('mt-0.5 block text-[11px] text-[#d3dde3]', open ? 'whitespace-pre-line break-words' : 'truncate')}>{open ? text : text.split('\n')[0]}</span>
                  </span>
                  {long && <ChevronRight size={14} className={clsx('mt-0.5 flex-shrink-0 text-[#cfd9e0] transition-transform', open && 'rotate-90')} aria-hidden="true" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <button type="button" onClick={onManage} className="text-[11px] font-semibold text-brand-300 transition hover:text-brand-200">
        Cambiar en la configuración de gastos fijos
      </button>
    </Disclosure>
  )
}
