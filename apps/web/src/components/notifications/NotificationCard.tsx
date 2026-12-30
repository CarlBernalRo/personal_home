import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check, CheckCircle2, Mail, MailOpen, Trash2, X } from 'lucide-react'
import { maskMoneyText } from '@/shared'
import { clsx } from 'clsx'
import type { AppNotification } from '@/shared/types/notification'
import { useNotifications } from '@/hooks/useNotifications'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Button } from '@/components/ui/Button'
import { IconTip } from '@/components/ui/IconTip'
import { ConfirmReceiptModal } from '@/components/household/ConfirmReceiptModal'
import { KindChip } from '@/components/pending/PendingShell'
import { SEVERITY_COLOR, SEVERITY_ICON, SEVERITY_LABEL, ZONE_ICON, ZONE_LABEL, relativeTime } from './meta'

interface Props {
  n: AppNotification
  /** Compact: used inside the bell dropdown and the phone sheet (read toggle only, no dismiss button, clamped text). */
  compact?: boolean
  /** Shown in the history: it can be marked read or unread but not dismissed, and it says when it was dismissed. */
  historical?: boolean
  /** Called after the card navigated (the dropdown closes itself). */
  onNavigate?: () => void
}

/** One notification: severity border + icons, click marks it read and follows its link; invites carry accept / decline. */
export function NotificationCard({ n, compact = false, historical = false, onNavigate }: Props) {
  const { markRead, markUnread, remove, acceptInvite, declineInvite, refresh } = useNotifications()
  const [confirming, setConfirming] = useState(false)
  const { showToast } = useToast()
  const ask = useConfirm()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)

  const color = SEVERITY_COLOR[n.severity]
  const ZoneIcon = ZONE_ICON[n.zone]
  const SevIcon = SEVERITY_ICON[n.severity]
  const isInvite = n.source === 'invite'

  async function open() {
    await markRead(n)
    if (n.link) { navigate(n.link); onNavigate?.() }
  }

  async function discard() {
    if (!(await ask(<>Dejará de aparecer entre las activas, pero queda en el Historial.<br /><strong className="text-t1">«{n.title}»</strong></>, { title: 'Descartar notificación', confirmLabel: 'Descartar' }))) return
    try {
      await remove(n)
      showToast('Notificación descartada', 'delete')
    } catch {
      showToast('No se pudo descartar la notificación', 'error')
    }
  }

  async function accept() {
    setBusy(true)
    try {
      await acceptInvite(n)
      showToast(`Te uniste a "${n.invite?.householdName ?? 'el grupo'}"`, 'success')
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : 'No se pudo aceptar la invitación', 'error')
    } finally { setBusy(false) }
  }

  async function decline() {
    setBusy(true)
    try {
      await declineInvite(n)
      showToast('Invitación rechazada', 'info')
    } catch { showToast('No se pudo rechazar la invitación', 'error') }
    finally { setBusy(false) }
  }

  const inert = isInvite && !n.link
  // what following the link does, said as an action
  const action = !n.link || isInvite || n.receipt ? null
    : n.link.startsWith('/dinero?pagar') || n.link.startsWith('/dinero?nuevo=pagar') ? 'Pagar'
    : n.link.startsWith('/pendientes') ? 'Revisar'
    : n.zone === 'sueldo' && n.link === '/' ? 'Confirmar sueldo'
    : n.link.startsWith('/hogar') ? 'Ver el grupo'
    : n.link.startsWith('/perfil?tab=familia') ? 'Ver familia'
    : n.link.includes('vista=config') ? 'Revisar estimado'
    : 'Abrir'
  const receipt = n.receipt

  // the actions under the text line up with it (after the icon)
  const indent = compact ? 'pl-[3.75rem]' : 'pl-[4.75rem]'
  return (
    <article
      aria-label={`${SEVERITY_LABEL[n.severity]}: ${n.title}`}
      className={clsx(
        'relative overflow-hidden rounded-2xl border transition-colors',
        n.read ? 'border-white/[0.06] bg-s1/60 hover:border-white/15' : 'border-white/10 bg-s2 hover:border-white/20',
      )}
    >
      {/* the colour of the severity, dimmer once read */}
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: color, opacity: n.read ? 0.4 : 1 }} aria-hidden="true" />
      <div className={clsx('flex items-start gap-3', compact ? 'p-3 pl-4' : 'px-4 py-3 pl-5')}>
        <button
          type="button"
          onClick={open}
          disabled={inert}
          className={clsx(
            'flex flex-1 min-w-0 items-start gap-3 text-left rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 focus-visible:outline-offset-2',
            inert && 'cursor-default',
          )}
        >
          <span
            className={clsx('relative flex flex-shrink-0 items-center justify-center rounded-xl border', compact ? 'h-9 w-9' : 'h-10 w-10', n.read && 'opacity-70', !n.read && n.severity === 'critical' && 'sched-alert')}
            style={{ color, borderColor: color + '44', backgroundColor: color + '1a', '--alert': color + '8c' } as React.CSSProperties}
            aria-hidden="true"
          >
            <ZoneIcon size={compact ? 16 : 18} />
            <span className="absolute -bottom-1 -right-1 rounded-full bg-s1 p-px"><SevIcon size={12} /></span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              {!n.read && (
                <>
                  <span className="h-2 w-2 flex-shrink-0 rounded-full bg-brand-400 shadow-[0_0_8px_rgba(52,160,164,0.8)]" aria-hidden="true" />
                  <span className="sr-only">No leída. </span>
                </>
              )}
              <span className={clsx('leading-snug text-t1', compact ? 'text-sm' : 'text-base', n.read ? 'font-medium' : 'font-bold', compact && 'line-clamp-2')}>{maskMoneyText(n.title)}</span>
            </span>
            <span className={clsx('mt-1 block text-xs leading-relaxed text-t3', compact && 'line-clamp-2')}>{maskMoneyText(n.body)}</span>
            <span className={clsx('flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-t2', compact ? 'mt-2' : 'mt-1.5')}>
              {/* the full page already groups by urgency: the chip only where it doesn't (the bell) */}
              {(compact || historical) && <KindChip color={color}>{SEVERITY_LABEL[n.severity]}</KindChip>}
              <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-t3">{ZONE_LABEL[n.zone]}</span>
              <time dateTime={n.createdAt.toISOString()}>{relativeTime(n.createdAt)}</time>
              {historical && n.archived && <span>· Descartada</span>}
            </span>
          </span>
        </button>

        {!isInvite && (
          <div className="flex flex-shrink-0 items-center gap-0.5">
            {action && !compact && !historical && (
              <button type="button" onClick={open}
                className="mr-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold text-on shadow-card transition hover:brightness-110 max-sm:hidden"
                style={{ background: n.severity === 'critical' ? 'var(--grad-hero)' : n.severity === 'warning' ? 'var(--grad-warm)' : 'rgb(var(--acc))' }}>
                {action} <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
            <IconTip text={n.read ? 'Marcar como no leída' : 'Marcar como leída'} className="inline-flex">
              <button
                type="button"
                onClick={() => (n.read ? markUnread(n) : markRead(n))}
                aria-label={`${n.read ? 'Marcar como no leída' : 'Marcar como leída'}: ${n.title}`}
                className="rounded-lg p-1.5 text-t2 transition hover:bg-brand-500/10 hover:text-brand-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
              >
                {n.read ? <Mail size={14} /> : <MailOpen size={14} />}
              </button>
            </IconTip>
            {/* in the history, what was dismissed is already out of the active list: only read / unread applies */}
            {!compact && !historical && (
              <IconTip text="Descartar notificación" className="inline-flex">
                <button
                  type="button"
                  onClick={discard}
                  aria-label={`Descartar: ${n.title}`}
                  className="rounded-lg p-1.5 text-t2 transition hover:bg-red-500/10 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400"
                >
                  <Trash2 size={14} />
                </button>
              </IconTip>
            )}
          </div>
        )}
      </div>

      {isInvite && (
        <div className={clsx('flex gap-2 px-4 pb-4', indent)}>
          <Button type="button" size="sm" notched disabled={busy} onClick={accept} aria-label={`Aceptar invitación a ${n.invite?.householdName ?? 'el grupo'}`}>
            <Check size={14} /> Aceptar
          </Button>
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={decline} aria-label="Rechazar invitación">
            <X size={14} /> Rechazar
          </Button>
        </div>
      )}

      {receipt && (
        <div className={clsx('px-4 pb-4', indent)}>
          {receipt.cancelled ? (
            <p className="text-xs font-semibold text-t2">Este pago fue eliminado por quien lo registró</p>
          ) : receipt.confirmed ? (
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300"><CheckCircle2 size={13} /> Recibido y registrado como ingreso</p>
          ) : (
            <Button type="button" size="sm" notched onClick={() => setConfirming(true)} aria-label={`Confirmar pago recibido de ${receipt.fromName}`}>
              <CheckCircle2 size={14} /> Confirmar recibido
            </Button>
          )}
          <ConfirmReceiptModal
            open={confirming}
            onClose={() => setConfirming(false)}
            receipt={receipt}
            notificationId={n.key}
            onConfirmed={() => { refresh() }}
          />
        </div>
      )}
    </article>
  )
}
