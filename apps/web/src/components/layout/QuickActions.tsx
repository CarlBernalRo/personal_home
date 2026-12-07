import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, Heart, Banknote, Bell, CalendarPlus, ChevronRight, Coins, Inbox, Plus, ShoppingBag, Users, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'
import { Modal } from '@/components/ui/Modal'
import { useMyHouseholds, type MyHousehold } from '@/hooks/useMyHouseholds'
import { useFamily } from '@/hooks/useFamily'

type GroupAction = 'gasto' | 'abono'

function Tile({ icon: Icon, color, title, hint, onClick }: { icon: LucideIcon; color: string; title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[96px] flex-col items-start gap-2 rounded-2xl border border-white/10 bg-[#1f2445] p-3 text-left transition active:scale-[0.97] active:bg-white/10">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ color, backgroundColor: color + '22' }} aria-hidden="true"><Icon size={18} /></span>
      <span>
        <span className="block text-sm font-semibold leading-tight text-[#f3f5f6]">{title}</span>
        <span className="mt-0.5 block text-[11px] leading-tight text-[#cfd9e0]">{hint}</span>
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
        <p className="text-sm text-[#dcf1eb]">¿En qué grupo?</p>
        {households.map((h) => (
          <button key={h.id} type="button" onClick={() => groupGo(h, choosing)} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-[#1f2445] px-3 py-3.5 text-left active:bg-white/10">
            <Users size={18} className="text-sky-300" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#f3f5f6]">{h.name}</span>
            <ChevronRight size={16} className="text-[#cfd9e0]" aria-hidden="true" />
          </button>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#cfd9e0]">Mi dinero</p>
        <div className="grid grid-cols-2 gap-2">
          <Tile icon={ShoppingBag} color="#a78bfa" title="Gasto" hint="Almuerzo, compras…" onClick={() => go('/dinero?nuevo=gasto')} />
          <Tile icon={Banknote} color="#34d399" title="Ingreso" hint="Bono, venta, extra" onClick={() => go('/dinero?nuevo=ingreso')} />
          <Tile icon={CalendarPlus} color="#38bdf8" title="Programar pago" hint="Uno en una fecha" onClick={() => go('/dinero?nuevo=programar')} />
          <Tile icon={Bell} color="#cbd5e1" title="Recordatorio" hint="Sin dinero" onClick={() => go('/dinero?nuevo=recordatorio')} />
          <Tile icon={ArrowLeftRight} color="#94a3b8" title="Traslado" hint="Entre tus cuentas" onClick={() => go('/dinero?nuevo=traslado')} />
          {family && family.members.length > 1 && <Tile icon={Heart} color="#fb7185" title="A un familiar" hint="Transferirle dinero" onClick={() => go('/dinero?nuevo=familia')} />}
        </div>
      </div>
      <div>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#cfd9e0]">Con otros</p>
        <div className="grid grid-cols-2 gap-2">
          <Tile icon={Users} color="#7dd3fc" title="Gasto compartido" hint="Se reparte en un grupo" onClick={() => inGroup('gasto')} />
          <Tile icon={Coins} color="#fbbf24" title="Abonar" hint="Pagar lo que debes" onClick={() => inGroup('abono')} />
        </div>
      </div>
      <button type="button" onClick={() => go('/pendientes')} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 px-3 py-3 text-left active:bg-white/10">
        <Inbox size={18} className="text-amber-300" aria-hidden="true" />
        <span className="flex-1 text-sm font-semibold text-[#f3f5f6]">Pendientes por confirmar</span>
        <ChevronRight size={16} className="text-[#cfd9e0]" aria-hidden="true" />
      </button>
    </div>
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
        className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full border-4 border-[#101325] bg-sky-500 text-white shadow-lg shadow-sky-500/30 transition active:scale-95"
      >
        <Plus size={26} strokeWidth={2.5} />
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="¿Qué quieres registrar?">
          <Actions onDone={() => setOpen(false)} />
        </Modal>
      )}
    </div>
  )
}
