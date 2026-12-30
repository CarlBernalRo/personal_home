import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Heart, Banknote, Bell, CalendarCheck, CalendarClock, CalendarPlus, ChevronRight, Coins, Inbox, Plus, Scale, ShoppingBag, Users, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'
import { Modal } from '@/components/ui/Modal'
import { useMyHouseholds, type MyHousehold } from '@/hooks/useMyHouseholds'
import { useFamily } from '@/hooks/useFamily'

type GroupAction = 'gasto' | 'abono'

function Tile({ icon: Icon, color, title, hint, onClick }: { icon: LucideIcon; color: string; title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[96px] flex-col items-start gap-2 rounded-2xl border border-line bg-s2 p-3 text-left transition hover:border-acc/50 hover:bg-s3 active:scale-[0.97]">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ color, backgroundColor: color + '26' }} aria-hidden="true"><Icon size={18} /></span>
      <span>
        <span className="block text-sm font-semibold leading-tight text-t1">{title}</span>
        <span className="mt-0.5 block text-[11px] leading-tight text-t2">{hint}</span>
      </span>
    </button>
  )
}

/** The sheet's content; apart so the households are only read once the sheet is opened. */
function Actions({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate()
  const { family } = useFamily()
  const households = useMyHouseholds(true).filter((h) => !h.archived)
  const [choosing, setChoosing] = useState<GroupAction | null>(null)
  const go = (to: string) => { onDone(); navigate(to) }
  const groupGo = (h: MyHousehold, action: GroupAction) => go(`/hogar?id=${h.id}&nuevo=${action}`)
  const inGroup = (action: GroupAction) => {
    if (households.length === 1) groupGo(households[0], action)
    else if (households.length === 0) go('/hogar')
    else setChoosing(action)
  }

  if (choosing) {
    return (
      <div className="space-y-2">
        <button type="button" onClick={() => setChoosing(null)} className="flex items-center gap-1.5 text-xs font-semibold text-brand-300">
          <ArrowLeft size={14} /> Volver
        </button>
        <p className="text-sm text-t1">¿En qué grupo?</p>
        {households.map((h) => (
          <button key={h.id} type="button" onClick={() => groupGo(h, choosing)} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-s2 px-3 py-3.5 text-left active:bg-white/10">
            <Users size={18} className="text-sky-300" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-t1">{h.name}</span>
            <ChevronRight size={16} className="text-t2" aria-hidden="true" />
          </button>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-xs font-semibold text-t3">Mi dinero</p>
        <div className="grid grid-cols-2 gap-2">
          <Tile icon={CalendarCheck} color="#3b82f6" title="Pagar un fijo" hint="Arriendo, servicios…" onClick={() => go('/dinero?nuevo=pagar')} />
          <Tile icon={CalendarClock} color="#f59e0b" title="Ocasional" hint="Gasolina, mercado…" onClick={() => go('/dinero?nuevo=ocasional')} />
          <Tile icon={ShoppingBag} color="#ff7a59" title="Gasto" hint="Almuerzo, compras…" onClick={() => go('/dinero?nuevo=gasto')} />
          <Tile icon={Banknote} color="#65a30d" title="Ingreso" hint="Bono, venta, extra" onClick={() => go('/dinero?nuevo=ingreso')} />
          <Tile icon={CalendarPlus} color="#7c3aed" title="Programar pago" hint="Uno en una fecha" onClick={() => go('/dinero?nuevo=programar')} />
          <Tile icon={Bell} color="#d61f69" title="Recordatorio" hint="Sin dinero" onClick={() => go('/dinero?nuevo=recordatorio')} />
          <Tile icon={ArrowLeftRight} color="#0ea5e9" title="Traslado" hint="Entre tus cuentas" onClick={() => go('/dinero?nuevo=traslado')} />
          <Tile icon={Scale} color="#db2777" title="Descuadre" hint="Cuadrar con el banco" onClick={() => go('/dinero?nuevo=descuadre')} />
          {family && family.members.length > 1 && <Tile icon={Heart} color="#ec4899" title="A un familiar" hint="Transferirle dinero" onClick={() => go('/dinero?nuevo=familia')} />}
        </div>
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold text-t3">Con otros</p>
        <div className="grid grid-cols-2 gap-2">
          <Tile icon={Users} color="#8b5cf6" title="Gasto compartido" hint="Se reparte en un grupo" onClick={() => inGroup('gasto')} />
          <Tile icon={Coins} color="#f59e0b" title="Abonar" hint="Pagar lo que debes" onClick={() => inGroup('abono')} />
        </div>
      </div>
      <button type="button" onClick={() => go('/pendientes')} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 px-3 py-3 text-left active:bg-white/10">
        <Inbox size={18} className="text-amber-300" aria-hidden="true" />
        <span className="flex-1 text-sm font-semibold text-t1">Pendientes por confirmar</span>
        <ChevronRight size={16} className="text-t2" aria-hidden="true" />
      </button>
    </div>
  )
}

/** The sheet with everything that can be registered, from any screen. */
export function RegisterSheet({ onClose }: { onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="¿Qué quieres registrar?">
      <Actions onDone={onClose} />
    </Modal>
  )
}

/** "N" opens the register sheet, unless the person is typing or a dialog is already open. */
function useRegisterShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'n' && e.key !== 'N') return
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      open()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
}

/** Desktop: the "Registrar" button that always sits in the top bar (shortcut N). */
export function RegisterButton() {
  const [open, setOpen] = useState(false)
  useRegisterShortcut(useCallback(() => setOpen(true), []))
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-keyshortcuts="N"
        title="Registrar (atajo de teclado: N)"
        className="inline-flex h-10 flex-shrink-0 items-center gap-2 rounded-full bg-[image:var(--grad-hero)] pl-3 pr-4 text-sm font-bold text-on shadow-[0_8px_22px_-8px_rgb(214_31_105/0.7)] transition hover:brightness-110 active:scale-[0.97]"
      >
        <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
        Registrar
      </button>
      {open && <RegisterSheet onClose={() => setOpen(false)} />}
    </>
  )
}

/** The round "+" in the middle of the phone's bottom bar: register anything from any screen. */
export function QuickActionButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={clsx('flex flex-1 justify-center', className)}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Registrar"
        aria-haspopup="dialog"
        className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full border-4 border-canvas bg-[image:var(--grad-hero)] text-on shadow-[0_10px_24px_-8px_rgb(214_31_105/0.75)] transition active:scale-95"
      >
        <Plus size={26} strokeWidth={2.5} />
      </button>
      {open && <RegisterSheet onClose={() => setOpen(false)} />}
    </div>
  )
}
