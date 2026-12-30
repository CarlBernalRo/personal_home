import { Check, X } from 'lucide-react'
import { clsx } from 'clsx'
import { IconTip } from './IconTip'

interface Props {
  onSave?: () => void
  onCancel: () => void
  /** Submit instead of calling onSave (for a <form onSubmit>). */
  submit?: boolean
  saving?: boolean
  /** Nothing edited yet: there is nothing to save or to cancel. */
  disabled?: boolean
  saveLabel?: string
  cancelLabel?: string
  className?: string
}

/**
 * The actions of a form, kept in view: a bar pinned to the bottom of what scrolls, at the end of the card.
 * It says whether there are unsaved changes and, once there are, its two icon buttons light up: a gradient
 * check to save and an amber cross to cancel; with nothing edited both are faded and can't be pressed (back to what was saved).
 */
export function FormActions({ onSave, onCancel, submit = false, saving = false, disabled = false, saveLabel = 'Guardar cambios', cancelLabel = 'Cancelar: volver a lo guardado', className }: Props) {
  const active = !disabled && !saving
  return (
    <div
      className={clsx(
        'sticky bottom-0 z-10 flex items-center justify-between gap-3 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 mt-2 px-5 sm:px-6 py-3 rounded-b-2xl border-t backdrop-blur-md transition-colors',
        disabled ? 'bg-s1/95 border-line' : 'bg-warn/10 border-warn/50',
        className,
      )}
    >
      <p className={clsx('text-xs font-medium flex items-center gap-2 min-w-0', disabled ? 'text-t2' : 'text-warn')}>
        <span className={clsx('w-2 h-2 rounded-full flex-shrink-0', disabled ? 'bg-t3/40' : 'bg-warn animate-pulse')} aria-hidden="true" />
        <span className="truncate">{saving ? 'Guardando…' : disabled ? 'Sin cambios' : 'Tienes cambios sin guardar'}</span>
      </p>

      <div className="flex items-center gap-2 flex-shrink-0">
        <IconTip text={cancelLabel} className="inline-flex">
          <button
            type="button"
            onClick={onCancel}
            disabled={!active}
            aria-label={cancelLabel}
            className={clsx(
              'p-2.5 rounded-lg border transition',
              active
                ? 'bg-s1 border-warn/70 text-warn hover:bg-warn/15'
                : 'border-transparent bg-transparent text-t3 opacity-40 cursor-not-allowed',
            )}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </IconTip>
        <IconTip text={saving ? 'Guardando…' : saveLabel} className="inline-flex">
          <button
            type={submit ? 'submit' : 'button'}
            onClick={submit ? undefined : onSave}
            disabled={!active}
            aria-label={saveLabel}
            className={clsx(
              'p-2.5 rounded-lg border transition',
              active
                ? 'border-transparent text-on shadow-[0_0_16px_rgb(var(--acc)/0.45)] hover:brightness-110 [background:var(--grad-hero)]'
                : 'border-transparent bg-transparent text-t3 opacity-40 cursor-not-allowed',
            )}
          >
            <Check size={18} strokeWidth={2.75} aria-hidden="true" />
          </button>
        </IconTip>
      </div>
    </div>
  )
}
