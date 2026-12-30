import { useMemo, useState } from 'react'
import { Bell, BellOff, CheckCheck, Trash2, Undo2 } from 'lucide-react'
import { clsx } from 'clsx'
import type { AppNotification, NotificationZone } from '@/shared/types/notification'
import { useNotifications } from '@/hooks/useNotifications'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Button } from '@/components/ui/Button'
import { Skeleton, SkeletonList } from '@/components/ui/Skeleton'
import { NotificationCard } from '@/components/notifications/NotificationCard'
import { ZONE_ICON, ZONE_LABEL, dateGroup, type DateGroup } from '@/components/notifications/meta'

type Filter = 'all' | NotificationZone

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'sueldo', label: ZONE_LABEL.sueldo },
  { id: 'fijos', label: ZONE_LABEL.fijos },
  { id: 'gastos', label: ZONE_LABEL.gastos },
  { id: 'hogar', label: ZONE_LABEL.hogar },
  { id: 'familia', label: ZONE_LABEL.familia },
  { id: 'recordatorios', label: ZONE_LABEL.recordatorios },
]

const GROUPS: DateGroup[] = ['Hoy', 'Esta semana', 'Antes']

const EMPTY_TEXT: Record<Filter, string> = {
  all: 'Cuando haya algo que revisar (pagos por vencer, invitaciones, movimientos del grupo) lo verás aquí.',
  sueldo: 'No hay avisos sobre tu sueldo o tu día de pago.',
  fijos: 'No tienes pagos fijos vencidos ni por vencer.',
  gastos: 'Tus gastos adicionales están dentro de lo esperado.',
  hogar: 'No hay movimientos ni invitaciones del grupo.',
  familia: 'No hay solicitudes ni movimientos de tu familia.',
  recordatorios: 'No tienes recordatorios para hoy.',
}

export default function NotificationsPage() {
  const { notifications, history, unread, unreadByZone, loading, markAllRead, clearAll, hiddenCount, restoreHidden } = useNotifications()
  const { showToast } = useToast()
  const ask = useConfirm()
  const [filter, setFilter] = useState<Filter>('all')
  // what is active now, or everything that was ever generated
  const [view, setView] = useState<'active' | 'history'>('active')
  const source = view === 'history' ? history : notifications

  const visible = useMemo(
    () => source
      .filter((n) => filter === 'all' || n.zone === filter)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    [source, filter],
  )

  const grouped = useMemo(() => {
    const out: Record<DateGroup, AppNotification[]> = { Hoy: [], 'Esta semana': [], Antes: [] }
    for (const n of visible) out[dateGroup(n.createdAt)].push(n)
    return out
  }, [visible])

  // the inbox, by how soon each thing needs the user: three lanes instead of a long list
  const lanes = useMemo(() => {
    const out = { now: [] as AppNotification[], soon: [] as AppNotification[], fyi: [] as AppNotification[] }
    for (const n of visible) (n.severity === 'critical' ? out.now : n.severity === 'warning' ? out.soon : out.fyi).push(n)
    return out
  }, [visible])

  async function handleMarkAll() {
    await markAllRead()
    showToast('Todo marcado como leído', 'success')
  }

  async function handleClear() {
    const ok = await ask('Se descartarán todas tus notificaciones activas (las invitaciones pendientes se conservan y todo queda en el Historial). ¿Continuar?', {
      title: 'Limpiar notificaciones', confirmLabel: 'Limpiar',
    })
    if (!ok) return
    await clearAll()
    showToast('Notificaciones eliminadas', 'delete')
  }

  const sections = [
    { k: 'now' as const, title: 'Hazlo ya', hint: 'Vencido o en riesgo', dot: 'bg-danger' },
    { k: 'soon' as const, title: 'Pronto', hint: 'Vence en los próximos días', dot: 'bg-warn' },
    { k: 'fyi' as const, title: 'Para saber', hint: 'No piden nada de ti', dot: 'bg-info' },
  ].filter((x) => lanes[x.k].length > 0)
  const zones = FILTERS.filter(({ id }) => id === 'all' || filter === id || source.some((n) => n.zone === id))

  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-4 fade-in text-t1">
      {/* what it is, how it stands, and what can be done with all of it at once */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-t1 sm:text-3xl">Notificaciones</h1>
          <p className="mt-1 text-sm text-t2" aria-live="polite">
            {loading && notifications.length === 0 ? 'Cargando…' : view === 'history' ? `${history.length} en el historial` : notifications.length === 0 ? 'Estás al día' : [`${notifications.length} ${notifications.length === 1 ? 'activa' : 'activas'}`, unread > 0 && `${unread} sin leer`, lanes.now.length > 0 ? `${lanes.now.length} ${lanes.now.length === 1 ? 'pide' : 'piden'} acción ya` : 'nada urgente'].filter(Boolean).join(' · ')}
          </p>
        </div>
        {view === 'active' && (
          <div className="flex flex-wrap items-center gap-2">
            {hiddenCount > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={restoreHidden}><Undo2 size={14} /> Restaurar {hiddenCount}</Button>
            )}
            <Button type="button" variant="ghost" size="sm" disabled={notifications.length === 0} onClick={handleClear}><Trash2 size={14} /> Limpiar</Button>
            <Button type="button" size="sm" disabled={unread === 0} onClick={handleMarkAll}><CheckCheck size={14} /> Marcar todo como leído</Button>
          </div>
        )}
      </header>

      {/* the view and the zones on one row */}
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Vista" className="flex gap-1 rounded-full border border-line bg-s1 p-1">
          {([['active', 'Activas'], ['history', 'Historial']] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
              className={clsx('rounded-full px-4 py-1.5 text-xs font-bold transition', view === id ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}>{label}</button>
          ))}
        </div>
        <span className="h-6 w-px bg-line max-sm:hidden" aria-hidden="true" />
        <nav aria-label="Filtrar por zona" className="chip-rail flex flex-wrap gap-1.5">
          {zones.map(({ id, label }) => {
            const count = view === 'history' ? 0 : id === 'all' ? unread : unreadByZone[id]
            const Icon = id === 'all' ? Bell : ZONE_ICON[id]
            const active = filter === id
            return (
              <button key={id} type="button" onClick={() => setFilter(id)} aria-pressed={active}
                className={clsx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-acc',
                  active ? 'border-transparent bg-acc text-on' : 'border-line bg-s1 text-t2 hover:bg-s2 hover:text-t1')}>
                <Icon size={12} aria-hidden="true" /> {label}
                {count > 0 && <span className={clsx('min-w-[18px] rounded-full px-1 text-center font-mono text-[10px] font-bold leading-[18px]', active ? 'bg-on/25 text-on' : 'bg-danger text-on')}>{count > 99 ? '99+' : count}</span>}
              </button>
            )
          })}
        </nav>
      </div>

      {loading && notifications.length === 0 ? (
        <div className="space-y-3" role="status" aria-label="Cargando avisos">
          <div className="flex items-center gap-3"><Skeleton className="h-2.5 w-2.5 rounded-full" /><Skeleton className="h-4 w-24" /><Skeleton className="h-px flex-1" /></div>
          <SkeletonList count={4} />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-3xl border border-line bg-s1 px-6 py-14 text-center shadow-card">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-on shadow-card" style={{ background: 'var(--grad-hero)' }}><BellOff size={26} aria-hidden="true" /></span>
          <p className="font-display text-base font-bold text-t1">
            {view === 'history' ? 'Aún no hay historial' : filter === 'all' ? 'Todo en orden' : `Sin avisos de ${ZONE_LABEL[filter]}`}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-t2">{EMPTY_TEXT[filter]}</p>
        </div>
      ) : view === 'active' ? (
        // one list, the most urgent first: a section only for the urgency that has something
        sections.map((x) => (
          <section key={x.k} aria-label={x.title} className="space-y-2.5">
            <h2 className="flex items-center gap-2.5">
              <span className={clsx('h-2.5 w-2.5 rounded-full', x.dot)} aria-hidden="true" />
              <span className="font-display text-base font-bold text-t1">{x.title}</span>
              <span className="rounded-full bg-s2 px-2 py-0.5 font-mono text-[11px] text-t2">{lanes[x.k].length}</span>
              <span className="text-xs text-t3 max-sm:hidden">{x.hint}</span>
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
            </h2>
            <div className="stagger space-y-2.5">{lanes[x.k].map((n) => <NotificationCard key={n.key} n={n} historical={false} />)}</div>
          </section>
        ))
      ) : (
        GROUPS.filter((g) => grouped[g].length > 0).map((g) => (
          <section key={g} aria-label={g} className="stagger space-y-2.5">
            <h2 className="flex items-center gap-2 font-display text-sm text-t1">{g} <span className="rounded-full bg-s2 px-2 py-0.5 font-mono text-[11px] text-t2">{grouped[g].length}</span><span className="h-px flex-1 bg-line" /></h2>
            {grouped[g].map((n) => <NotificationCard key={n.key} n={n} historical />)}
          </section>
        ))
      )}
    </div>
  )
}
