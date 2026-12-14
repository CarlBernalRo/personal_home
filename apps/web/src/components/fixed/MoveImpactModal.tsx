import { useState } from 'react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { AlertTriangle, ArrowLeft, ArrowRight, Banknote, Bell, CalendarCheck, CalendarDays, ChevronRight, Layers, Receipt, Repeat, ShoppingBag, Users, Wallet, Waves, Zap, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import type { Impact } from './moveImpact'
import { MoveTimeline } from './MoveTimeline'

export type Scope = 'one' | 'all'
/** The "this and all the following" choice of something that repeats; `blocked` says why it can't be picked. */
export interface Series { detail: string; blocked?: string }

/** What is being moved, as it is set up: that is what decides how it can move. */
export interface MoveKind {
  type: 'fixed' | 'scheduled' | 'reminder' | 'additional' | 'occasional'
  label: string
  /** Traits of its configuration worth knowing before moving it. */
  traits: ('auto' | 'variable' | 'group' | 'arrears' | 'cash')[]
}

const TYPES: Record<MoveKind['type'], { icon: LucideIcon; box: string }> = {
  fixed: { icon: Repeat, box: 'border-sky-400/40 bg-sky-500/10 text-sky-300' },
  scheduled: { icon: CalendarCheck, box: 'border-violet-400/40 bg-violet-500/10 text-violet-300' },
  reminder: { icon: Bell, box: 'border-amber-400/40 bg-amber-500/10 text-amber-300' },
  additional: { icon: ShoppingBag, box: 'border-orange-500/45 bg-orange-500/10 text-orange-300' },
  occasional: { icon: Receipt, box: 'border-amber-400/40 bg-amber-500/10 text-amber-200' },
}
const TRAITS: Record<MoveKind['traits'][number], { icon: LucideIcon; label: string }> = {
  auto: { icon: Zap, label: 'Débito automático' },
  variable: { icon: Waves, label: 'Monto variable' },
  group: { icon: Users, label: 'Compartido en un grupo' },
  arrears: { icon: Layers, label: 'Con cuotas atrasadas' },
  cash: { icon: Banknote, label: 'En efectivo' },
}

const day = (d: Date) => format(d, 'd MMM', { locale: es })
const salaryLabel = (p: { start: Date; end: Date }) => `${day(p.start)} – ${day(new Date(p.end.getTime() - 86_400_000))}`
interface Props {
  title: string
  kind: MoveKind
  impact: Impact
  saving: boolean
  series?: Series
  scope: Scope
  /** Something that happens the moment it is saved. */
  warning?: string
  onScope: (s: Scope) => void
  onCancel: () => void
  onConfirm: () => void
}

/**
 * A change of date before saving it. What repeats first asks what to move (this date or all that follow); then, as
 * everything else, shows each month it touches before and after.
 */
export function MoveImpactModal({ title, kind, impact, saving, series, scope, warning, onScope, onCancel, onConfirm }: Props) {
  const twoSteps = !!series && !series.blocked
  const [choosing, setChoosing] = useState(twoSteps)
  const { icon: TypeIcon, box } = TYPES[kind.type]
  const options: { id: Scope; icon: LucideIcon; label: string; detail: string }[] = [
    { id: 'one', icon: CalendarDays, label: 'Mover solo esta fecha', detail: 'Las siguientes siguen como están.' },
    { id: 'all', icon: Repeat, label: 'Mover todas las fechas', detail: series?.detail ?? '' },
  ]

  return (
    <Modal open onClose={onCancel} title={choosing ? '¿Qué quieres mover?' : 'Confirmar cambio de fecha'}>
      <div className="space-y-4">
        <div className={clsx('flex items-start gap-3 rounded-2xl border p-3', box)}>
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-black/20"><TypeIcon size={20} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider">{kind.label}</p>
            <p className="truncate text-base font-bold text-white">{title}</p>
            <p className="flex items-center gap-1.5 text-sm text-[#d3dde3]">{day(impact.from)} <ArrowRight size={13} aria-label="pasa al" /> <strong className="text-white">{day(impact.to)}</strong></p>
            {kind.traits.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {kind.traits.map((t) => {
                  const { icon: Icon, label } = TRAITS[t]
                  return <li key={t} className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/20 px-2 py-0.5 text-[10px] font-semibold text-[#d3dde3]"><Icon size={11} aria-hidden="true" /> {label}</li>
                })}
              </ul>
            )}
          </div>
        </div>

        {twoSteps && <p className="text-[10px] font-bold uppercase tracking-wider text-[#8a93b8]">Paso {choosing ? 1 : 2} de 2{!choosing && ` · ${scope === 'all' ? 'todas las fechas' : 'solo esta fecha'}`}</p>}

        {choosing ? (
          <>
            <div className="space-y-2">
              {options.map(({ id, icon: Icon, label, detail }) => (
                <button key={id} type="button" onClick={() => { onScope(id); setChoosing(false) }} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-left transition hover:border-brand-400 hover:bg-brand-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                  <Icon size={22} className="flex-shrink-0 text-brand-300" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-[#f3f5f6]">{label}</span>
                    <span className="block text-xs text-[#cfd9e0]">{detail}</span>
                  </span>
                  <ChevronRight size={16} className="flex-shrink-0 text-[#8a93b8]" aria-hidden="true" />
                </button>
              ))}
            </div>
            <div className="modal-actions flex gap-2 pt-1">
              <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>Cancelar</Button>
            </div>
          </>
        ) : (
          <>
            {series?.blocked && <p className="text-xs text-[#cfd9e0]">{series.blocked}</p>}

            <MoveTimeline
              months={impact.months}
              ongoing={series && !series.blocked ? (scope === 'all' ? 'Y así en adelante. Los meses anteriores no cambian.' : 'De ahí en adelante no cambia nada.') : undefined}
            />

            {impact.periods && (
              <p className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-[#f3f5f6]">
                <Wallet size={14} className="mt-0.5 flex-shrink-0 text-amber-300" aria-hidden="true" />
                <span>Cambia el sueldo que lo cubre: del período <strong>{salaryLabel(impact.periods.from)}</strong> al de <strong>{salaryLabel(impact.periods.to)}</strong>.</span>
              </p>
            )}
            {warning && (
              <p className="flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-[#f3f5f6]">
                <AlertTriangle size={14} className="mt-0.5 flex-shrink-0 text-red-300" aria-hidden="true" />
                <span>{warning}</span>
              </p>
            )}

            <div className="modal-actions flex gap-2 pt-1">
              {twoSteps
                ? <Button type="button" variant="secondary" className="flex-1" onClick={() => setChoosing(true)} disabled={saving}><ArrowLeft size={14} /> Atrás</Button>
                : <Button type="button" variant="secondary" className="flex-1" onClick={onCancel} disabled={saving}>Cancelar</Button>}
              <Button type="button" className="flex-1" onClick={onConfirm} disabled={saving} notched>{saving ? 'Moviendo…' : !twoSteps ? 'Confirmar cambio' : scope === 'all' ? 'Mover todas' : 'Mover solo esta'}</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
