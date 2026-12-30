import { useMemo, useState } from 'react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { Bell, BellOff, CheckCheck, Trash2, Undo2 } from 'lucide-react'
import { clsx } from 'clsx'
import type { AppNotification, NotificationZone } from '@/shared/types/notification'
import { useNotifications } from '@/hooks/useNotifications'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { Button } from '@/components/ui/Button'
import { SkeletonBlock, SkeletonList } from '@/components/ui/Skeleton'
import { CurvedScrollContainer } from '@/components/ui/CurvedScrollContainer'
import { NotificationCard } from '@/components/notifications/NotificationCard'
import { ZONE_ICON, ZONE_LABEL, dateGroup, type DateGroup } from '@/components/notifications/meta'
import { useLayoutStore } from '@/store/layout'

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
  const leftCollapsed = useLayoutStore((s) => s.leftCollapsed)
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

  return (
    <div className="flex flex-col gap-5 fade-in text-t1 lg:flex-row lg:h-full lg:min-h-0">
      <CurvedScrollContainer
        className={clsx('lg:w-[270px] lg:flex-shrink-0 lg:min-h-0 app-pane rounded-3xl border border-white/[0.14] glass-panel', leftCollapsed && 'lg:hidden')}
        contentClassName="max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6"
        corners="both"
        borderRadius={24}
        offset={7}
        variant="plain"
        themeColor="brand"
      >
        <div className="max-lg:hidden">
          <h1 className="text-2xl text-t1">Notificaciones</h1>
          <p className="text-xs text-t2 mt-1" aria-live="polite">
            {loading && notifications.length === 0 ? 'Cargando…' : view === 'history' ? `${history.length} en el historial` : unread > 0 ? `${unread} sin leer` : 'Estás al día'}
          </p>
        </div>

        <div role="tablist" aria-label="Vista" className="grid grid-cols-2 gap-1 p-1 rounded-full bg-s1 border border-line">
          {([['active', 'Activas'], ['history', 'Historial']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              onClick={() => setView(id)}
              className={clsx('rounded-full py-1.5 text-xs font-bold transition', view === id ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}
            >{label}</button>
          ))}
        </div>

        {loading && notifications.length === 0 ? <SkeletonBlock figure lines={1} /> : (
        <div className="space-y-3 rounded-2xl border border-white/10 bg-s2 p-4">
          {view === 'active' ? (
            <>
              <div className="flex items-end gap-2">
                <span className="font-mono text-4xl font-bold leading-none tabular-nums text-t1"><AnimatedNumber value={unread} format={String} sensitive={false} fromZero duration={900} /></span>
                <span className="pb-0.5 text-sm text-t2">sin leer</span>
              </div>
              <Button type="button" size="sm" notched className="w-full" disabled={unread === 0} onClick={handleMarkAll}>
                <CheckCheck size={14} /> Marcar todo como leído
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={notifications.length === 0} onClick={handleClear}>
                  <Trash2 size={14} /> Limpiar
                </Button>
                {hiddenCount > 0 && (
                  <Button type="button" variant="ghost" size="sm" onClick={restoreHidden}>
                    <Undo2 size={14} /> Restaurar {hiddenCount} descartada{hiddenCount > 1 ? 's' : ''}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-end gap-2">
              <span className="font-mono text-4xl font-bold leading-none tabular-nums text-t1"><AnimatedNumber value={history.length} format={String} sensitive={false} fromZero duration={900} /></span>
              <span className="pb-0.5 text-sm text-t2">en el historial</span>
            </div>
          )}
        </div>
        )}

        <nav aria-label="Filtrar por zona" className="chip-rail flex flex-wrap gap-1.5">
          {FILTERS.filter(({ id }) => id === 'all' || filter === id || source.some((n) => n.zone === id)).map(({ id, label }) => {
            const count = view === 'history' ? 0 : id === 'all' ? unread : unreadByZone[id]
            const Icon = id === 'all' ? Bell : ZONE_ICON[id]
            const active = filter === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                aria-pressed={active}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-acc',
                  active ? 'border-transparent bg-acc text-on' : 'border-line bg-s1 text-t2 hover:text-t1 hover:bg-s2',
                )}
              >
                <Icon size={12} aria-hidden="true" />
                {label}
                {count > 0 && (
                  <span className="min-w-[18px] rounded-full bg-red-500 px-1 text-center font-mono text-[10px] font-bold leading-[18px] text-on" aria-label={`${count} sin leer`}>
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
      </CurvedScrollContainer>

      <CurvedScrollContainer
        className="lg:flex-1 lg:min-h-0"
        contentClassName="max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6"
        corners="both"
        borderRadius={24}
        offset={7}
        variant="plain"
        themeColor="brand"
      >
        {loading && notifications.length === 0 ? (
          <SkeletonList count={4} />
        ) : visible.length === 0 ? (
          <div className="notch bg-s1 border border-white/10 text-center py-12 px-6">
            <BellOff size={34} className="mx-auto text-t2 mb-3" aria-hidden="true" />
            <p className="text-sm font-bold text-t1">
              {view === 'history' ? 'Aún no hay historial' : filter === 'all' ? 'Todo en orden' : `Sin avisos de ${ZONE_LABEL[filter]}`}
            </p>
            <p className="text-xs text-t2 mt-1 max-w-sm mx-auto">{EMPTY_TEXT[filter]}</p>
          </div>
        ) : view === 'active' ? (
          <div className="grid gap-4 xl:grid-cols-3">
            {([
              ['now', 'Hazlo ya', 'Vencido o en riesgo', 'var(--grad-hero)'],
              ['soon', 'Pronto', 'Vence en los próximos días', 'var(--grad-warm)'],
              ['fyi', 'Para saber', 'No piden nada de ti', 'rgb(var(--s3))'],
            ] as const).map(([k, title, hint, bg]) => (
              <section key={k} aria-label={title} className="flex min-w-0 flex-col gap-3">
                <header className={clsx('flex items-center justify-between rounded-2xl px-4 py-3 shadow-card', k === 'fyi' ? 'text-t1' : 'text-on')} style={{ background: bg }}>
                  <span>
                    <span className="block font-display text-base font-bold">{title}</span>
                    <span className={clsx('block text-[11px]', k === 'fyi' ? 'text-t2' : 'text-on/85')}>{hint}</span>
                  </span>
                  <span className="font-display text-3xl font-bold tabular-nums">{lanes[k].length}</span>
                </header>
                {lanes[k].length === 0
                  ? <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-xs text-t2">Nada aquí</p>
                  : <div className="stagger space-y-3">{lanes[k].map((n) => <NotificationCard key={n.key} n={n} historical={false} />)}</div>}
              </section>
            ))}
          </div>
        ) : (
          GROUPS.filter((g) => grouped[g].length > 0).map((g) => (
            <section key={g} aria-label={g} className="stagger space-y-3">
              <h2 className="flex items-center gap-2 font-display text-sm text-t1">{g} <span className="rounded-full bg-s2 px-2 py-0.5 font-mono text-[11px] text-t2">{grouped[g].length}</span><span className="h-px flex-1 bg-line" /></h2>
              {grouped[g].map((n) => <NotificationCard key={n.key} n={n} historical={view === 'history'} />)}
            </section>
          ))
        )}
      </CurvedScrollContainer>
    </div>
  )
}
