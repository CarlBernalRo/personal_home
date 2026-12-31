import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { AttachmentButton } from '@/components/pending/AttachmentButton'
import { AttachmentPicker } from '@/components/pending/AttachmentPicker'
import { formatCOP } from '@/shared'

export interface DebtEditTarget { id: string; who: string; concept: string; amount: number; paid: number; date: string; dueDate: string; notas: string; attachmentId: string | null }
export interface DebtEditValues { concept: string; amount: number; date: string; dueDate: string; notas: string; file: File | null; dropAttachment: boolean }

/** Corrects a debt registered by hand (a loan or one of its installments): concept, amount, dates, notes and receipt. */
export function DebtEditModal({ target, saving, onClose, onSave }: { target: DebtEditTarget | null; saving: boolean; onClose: () => void; onSave: (v: DebtEditValues) => void }) {
  const [concept, setConcept] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notas, setNotas] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [drop, setDrop] = useState(false)
  useEffect(() => {
    if (!target) return
    setConcept(target.concept); setAmount(String(target.amount)); setDate(target.date); setDueDate(target.dueDate); setNotas(target.notas); setFile(null); setDrop(false)
  }, [target])
  if (!target) return null
  const value = Number(amount) || 0
  const changed = concept.trim() !== target.concept || value !== target.amount || date !== target.date || dueDate !== target.dueDate || notas.trim() !== target.notas.trim() || !!file || drop
  const canSave = changed && value > 0 && !!date && !!concept.trim() && !saving
  return (
    <Modal open={!!target} onClose={onClose} title="Corregir el registro">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (canSave) onSave({ concept: concept.trim(), amount: value, date, dueDate, notas: notas.trim(), file, dropAttachment: drop }) }}>
        <p className="rounded-xl border border-line bg-s2 p-3 text-[11px] text-t2">{target.who}{target.paid > 0 ? ` · ya pagado ${formatCOP(target.paid)}` : ''}</p>
        <Input label="Concepto" value={concept} onChange={(e) => setConcept(e.target.value)} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input label="Monto (COP)" money value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Input label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <Input label="Fecha límite (opcional)" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        {value > 0 && value < target.paid && <p className="text-[11px] text-warn">Ya se pagaron {formatCOP(target.paid)}: con este monto, lo pagado de más queda a favor de quien pagó.</p>}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-t2" htmlFor="debt-edit-notes">Notas</label>
          <textarea id="debt-edit-notes" value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} maxLength={500} placeholder="Opcional"
            className="w-full resize-y rounded-xl border border-line bg-s2 px-3 py-2 text-sm text-t1 placeholder-t3 outline-none transition focus:border-brand-400" />
        </div>
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-t2">Comprobante</span>
          {target.attachmentId && !file && (drop ? (
            <p className="flex items-center gap-2 text-xs text-warn">Se quitará el comprobante actual.
              <button type="button" onClick={() => setDrop(false)} className="font-semibold underline">Deshacer</button>
            </p>
          ) : (
            <div className="flex items-center gap-3">
              <AttachmentButton attachmentId={target.attachmentId} label="Ver comprobante actual" />
              <button type="button" onClick={() => setDrop(true)} className="text-xs font-semibold text-danger hover:opacity-80">Quitar</button>
            </div>
          ))}
          <AttachmentPicker file={file} onChange={setFile} />
        </div>
        <div className="modal-actions flex gap-2 pt-1">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button type="submit" className="flex-1" disabled={!canSave}>{saving ? 'Guardando…' : 'Guardar cambios'}</Button>
        </div>
      </form>
    </Modal>
  )
}
