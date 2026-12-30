import { useEffect, useState } from 'react'
import { FactGrid, PaymentHero } from '@/components/ui/PaymentDetail'
import { Repeat, UserRound, Users } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { Bell, Check, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Avatar } from '@/components/ui/Avatar'
import { ChipSelect } from '@/components/ui/ChipSelect'
import { IconActionButton } from '@/components/ui/IconActionButton'
import { ObservationField } from '@/components/ui/ObservationField'
import { NoteSheet } from '@/components/fixed/NotesCard'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/hooks/useAuth'
import { useDisplayName } from '@/hooks/useDisplayName'
import { addReminder, deleteReminder, setReminderDone, updateReminder } from '@/lib/reminders'
import { REMINDER_ALERTS, REMINDER_REPEATS, formatReminderTime, fromDayKey, reminderAlerts, type Family, type Reminder, type ReminderAlert } from '@/shared'

/** New reminder, or the change of one: what, when, how often, notes, and which family members also see it. */
export function ReminderFormModal({ open, onClose, editing, family }: { open: boolean; onClose: () => void; editing: Reminder | null; family: Family | null }) {
  const { user } = useAuth()
  const myName = useDisplayName() || 'Yo'
  const { showToast } = useToast()
  const others = family && user ? family.members.filter((u) => u !== user.uid) : []
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [every, setEvery] = useState('0')
  const [time, setTime] = useState('')
  const [alerts, setAlerts] = useState<ReminderAlert[]>(['morning'])
  // until the person picks their own alerts, they follow the default for having an hour or not
  const [alertsTouched, setAlertsTouched] = useState(false)
  const [notes, setNotes] = useState('')
  const [sharedWith, setSharedWith] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle(editing?.title ?? '')
    setDate(editing?.date ?? format(new Date(), 'yyyy-MM-dd'))
    setEvery(String(editing?.every ?? 0))
    setTime(editing?.time ?? '')
    setAlerts(reminderAlerts(editing ?? {}))
    setAlertsTouched(!!editing?.alerts)
    setNotes(editing?.notes ?? '')
    setSharedWith((editing?.sharedWith ?? []).filter((u) => others.includes(u)))
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    if (!title.trim()) return setError('Escribe qué hay que recordar')
    if (!date) return setError('Elige la fecha')
    setSaving(true)
    try {
      const input = { title, date, every: Number(every), notes, sharedWith, time: time || undefined, alerts: reminderAlerts({ time: time || undefined, alerts }) }
      if (editing) await updateReminder(editing.id, input, date !== editing.date || Number(every) !== editing.every)
      else await addReminder({ uid: user.uid, name: myName, photo: user.photoURL ?? null }, input)
      onClose()
      showToast(editing ? 'Recordatorio actualizado' : 'Recordatorio creado', editing ? 'edit' : 'success')
    } catch {
      showToast('No se pudo guardar el recordatorio', 'error')
    } finally {
      setSaving(false)
    }
  }

  const changeTime = (v: string) => {
    setTime(v)
    if (!alertsTouched) setAlerts(reminderAlerts({ time: v || undefined }))
  }
  const toggleAlert = (a: ReminderAlert) => { setAlertsTouched(true); setAlerts((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a])) }
  const offered = REMINDER_ALERTS.filter((a) => time || !a.needsTime)

  const toggle = (u: string) => setSharedWith((prev) => (prev.includes(u) ? prev.filter((x) => x !== u) : [...prev, u]))

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Editar recordatorio' : 'Nuevo recordatorio'}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-xs text-[#d3dde3]">Algo que hacer en una fecha, sin dinero de por medio. Te avisamos en la campana y en Telegram cuando tú elijas.</p>
        <Input label="¿Qué hay que recordar?" placeholder="ej. Desparasitar a los gatos" value={title} onChange={(e) => { setTitle(e.target.value); setError(null) }} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-[#d3dde3] block">Se repite</span>
            <ChipSelect size="sm" label="Se repite" placeholder="No se repite" value={every === '0' ? '' : every} onChange={(v) => setEvery(v || '0')}
              options={REMINDER_REPEATS.filter((r) => r.value > 0).map((r) => ({ value: String(r.value), label: r.label }))} />
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-end gap-2">
            <div className="flex-1"><Input label="Hora (opcional)" type="time" value={time} onChange={(e) => changeTime(e.target.value)} /></div>
            {time && <Button type="button" variant="secondary" onClick={() => changeTime('')}>Sin hora</Button>}
          </div>
          {time && <p className="text-[11px] text-[#cfd9e0]">A las {formatReminderTime(time)}, hora de Colombia.</p>}
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#d3dde3]">¿Cuándo te avisamos? <span className="font-normal text-[#cfd9e0]">(puedes elegir varios)</span></p>
          <div className="flex flex-wrap gap-2">
            {offered.map((a) => {
              const on = alerts.includes(a.id)
              return (
                <button key={a.id} type="button" onClick={() => toggleAlert(a.id)} aria-pressed={on}
                  className={clsx('inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition', on ? 'border-amber-400/60 bg-amber-500/15 text-amber-200' : 'border-white/10 bg-[#1f2445] text-[#c7ccd1] hover:text-white')}>
                  {on && <Check size={12} />}{a.label}
                </button>
              )
            })}
          </div>
          {alerts.filter((a) => offered.some((o) => o.id === a)).length === 0 && <p className="text-[11px] text-amber-200">Sin avisos: solo lo verás en la app.</p>}
        </div>
        <ObservationField value={notes} onChange={setNotes} />
        {others.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#d3dde3]">¿A quién más le interesa? <span className="font-normal text-[#cfd9e0]">(lo ven y pueden marcarlo hecho)</span></p>
            <div className="flex flex-wrap gap-2">
              {others.map((u) => (
                <button key={u} type="button" onClick={() => toggle(u)} aria-pressed={sharedWith.includes(u)}
                  className={clsx('inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition', sharedWith.includes(u) ? 'family-row text-white' : 'border-white/10 bg-[#1f2445] text-[#c7ccd1] hover:text-white')}>
                  <Avatar name={family!.memberNames[u] ?? '?'} photoURL={family!.memberPhotos[u]} size={20} />
                  {family!.memberNames[u] ?? 'Integrante'}
                  {sharedWith.includes(u) && <Check size={12} />}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={saving} notched>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear recordatorio'}</Button>
        </div>
      </form>
    </Modal>
  )
}

/** One date of a reminder: mark it done (anybody who sees it), and edit or delete it (its owner). */
export function ReminderDetailModal({ item, onClose, onEdit, family }: { item: { reminder: Reminder; date: string } | null; onClose: () => void; onEdit: (r: Reminder) => void; family: Family | null }) {
  const { user } = useAuth()
  const myName = useDisplayName() || 'Yo'
  const { showToast } = useToast()
  const ask = useConfirm()
  if (!item || !user) return <Modal open={false} onClose={onClose} title="">{null}</Modal>
  const { reminder: r, date } = item
  const mine = r.userId === user.uid
  const done = r.done[date]
  const repeat = REMINDER_REPEATS.find((x) => x.value === r.every)?.label ?? 'No se repite'
  const viewers = r.sharedWith.map((u) => family?.memberNames[u] ?? 'Integrante')

  async function toggleDone() {
    try {
      await setReminderDone(r.id, date, done ? null : { uid: user!.uid, name: myName })
      showToast(done ? 'Marcado como pendiente' : '¡Hecho!', 'success')
      onClose()
    } catch { showToast('No se pudo actualizar', 'error') }
  }
  async function remove() {
    if (!(await ask(`¿Eliminar el recordatorio "${r.title}"${r.every ? ' y todas sus fechas' : ''}?${r.sharedWith.length ? ' También desaparece para quienes lo compartiste.' : ''}`, { title: 'Eliminar recordatorio', confirmLabel: 'Eliminar' }))) return
    try { await deleteReminder(r.id); showToast('Recordatorio eliminado', 'delete'); onClose() } catch { showToast('No se pudo eliminar', 'error') }
  }

  return (
    <Modal open onClose={onClose} title={`${r.title} · ${format(fromDayKey(date), 'MMM yyyy', { locale: es })}`}>
      <div className="space-y-4">
        <PaymentHero
          tone={done ? '#22c55e' : '#f59e0b'}
          icon={done ? <Check size={26} /> : <Bell size={26} />}
          badge={<span className={clsx('inline-block rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-wider', done ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' : 'border-amber-400/40 bg-amber-500/15 text-amber-300')}>{done ? 'Hecho' : 'Pendiente'}</span>}
          aside={mine ? <>
            <IconActionButton icon={Pencil} tone="edit" label="Editar: título, fecha, repetición, notas o con quién se comparte" onClick={() => { onClose(); onEdit(r) }} />
            <IconActionButton icon={Trash2} tone="danger" label="Eliminar el recordatorio" onClick={remove} />
          </> : undefined}
          label="Recordatorio para el"
          figure={<span className="inline-block text-2xl first-letter:uppercase">{format(fromDayKey(date), "d 'de' MMMM", { locale: es })}{r.time ? ` · ${formatReminderTime(r.time)}` : ''}</span>}
          caption={<span className="inline-block first-letter:uppercase">{done ? `Lo marcó hecho ${done.by === user.uid ? 'tú' : done.name} el ${format(new Date(done.at), "d 'de' MMMM", { locale: es })}` : format(fromDayKey(date), 'EEEE yyyy', { locale: es })}</span>}
        />
        <FactGrid facts={[
          { label: 'Se repite', value: repeat, icon: <Repeat size={17} /> },
          { label: 'Avisos', value: reminderAlerts(r).map((a) => REMINDER_ALERTS.find((x) => x.id === a)?.label).filter(Boolean).join(' · ') || 'Sin avisos', icon: <Bell size={17} /> },
          !mine && { label: 'De', value: <span className="inline-flex items-center gap-2"><Avatar name={r.ownerName} photoURL={r.ownerPhoto} size={18} /> {r.ownerName}</span>, icon: <UserRound size={17} /> },
          viewers.length > 0 && { label: 'Compartido con', value: viewers.join(', '), icon: <Users size={17} /> },
        ]} />
        {r.notes && <NoteSheet title="Notas" icon={<Bell size={12} />}>{r.notes}</NoteSheet>}
        <div className="modal-actions flex gap-2 pt-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cerrar</Button>
          <Button type="button" className="flex-1" notched onClick={toggleDone}>
            {done ? <><RotateCcw size={14} /> Marcar pendiente</> : <><Check size={14} /> Marcar hecho</>}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
