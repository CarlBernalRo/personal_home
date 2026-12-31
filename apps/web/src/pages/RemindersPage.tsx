import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, isSameDay, isSameMonth, startOfDay, startOfMonth, startOfWeek, subMonths } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { Bell, BellOff, Check, ChevronLeft, ChevronRight, Clock, ListTodo, Plus, Repeat, RotateCcw, History, StickyNote, Users } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Avatar } from '@/components/ui/Avatar'
import { useToast } from '@/components/ui/Toast'
import { ReminderDetailModal, ReminderFormModal } from '@/components/money/ReminderModals'
import { setReminderDone, subscribeReminders } from '@/lib/reminders'
import { useAuth } from '@/hooks/useAuth'
import { useDisplayName } from '@/hooks/useDisplayName'
import { useFamily } from '@/hooks/useFamily'
import { REMINDER_REPEATS, formatReminderTime, fromDayKey, reminderAlerts, reminderDates, type Reminder, type ReminderAlert } from '@/shared'

/** One date of a reminder. */
interface Occ { r: Reminder; key: string; date: Date; done: boolean }

type View = 'next' | 'done'
type Whose = 'all' | 'mine' | 'shared'

/**
 * Recordatorios: things to do on a date, without money (the vet, renewing a license, an appointment). They live apart from
 * Mi dinero, which answers what came in and went out. Answers: what do I have to do, and when?
 */
export default function RemindersPage() {
  const { user } = useAuth()
  const myName = useDisplayName() || 'Yo'
  const { family } = useFamily()
  const { showToast } = useToast()
  const [params, setParams] = useSearchParams()
  const [reminders, setReminders] = useState<Reminder[] | null>(null)
  useEffect(() => { if (user) return subscribeReminders(user.uid, setReminders) }, [user])

  const [view, setView] = useState<View>('next')
  const [whose, setWhose] = useState<Whose>('all')
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [form, setForm] = useState<{ editing: Reminder | null } | null>(null)
  const [sel, setSel] = useState<{ reminder: Reminder; date: string } | null>(null)

  // ?nuevo=1 (Registrar → Recordatorio) opens the form; ?r=<id>&d=<yyyy-mm-dd> (a notice) opens that date
  useEffect(() => {
    if (params.get('nuevo')) { setForm({ editing: null }); params.delete('nuevo'); setParams(params, { replace: true }) }
  }, [params, setParams])
  useEffect(() => {
    const id = params.get('r'); const d = params.get('d')
    if (!id || !reminders) return
    const r = reminders.find((x) => x.id === id)
    if (r) setSel({ reminder: r, date: d ?? r.date })
    params.delete('r'); params.delete('d'); setParams(params, { replace: true })
  }, [params, reminders, setParams])

  const today = startOfDay(new Date())
  const list = useMemo(() => (reminders ?? []).filter((r) => whose === 'all' || (whose === 'mine') === (r.userId === user?.uid)), [reminders, whose, user])
  const sharedCount = (reminders ?? []).filter((r) => r.userId !== user?.uid).length

  // every date from two months back (what was left undone) to a year ahead
  const occ = useMemo<Occ[]>(() => {
    const start = addDays(today, -60); const end = addDays(today, 400)
    return list.flatMap((r) => reminderDates(r, start, end).map((key) => ({ r, key, date: fromDayKey(key), done: !!r.done[key] })))
      .sort((a, b) => a.date.getTime() - b.date.getTime() || (a.r.time ?? '99').localeCompare(b.r.time ?? '99'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, today.getTime()])

  const late = occ.filter((o) => !o.done && o.date < today)
  const todays = occ.filter((o) => isSameDay(o.date, today))
  const week = occ.filter((o) => o.date > today && differenceInCalendarDays(o.date, today) <= 7)
  const month30 = occ.filter((o) => differenceInCalendarDays(o.date, today) > 7 && differenceInCalendarDays(o.date, today) <= 31)
  // further out, only the next date of each reminder: a monthly one would otherwise fill the list
  const shown = new Set([...week, ...month30].map((o) => o.r.id))
  const later = occ.filter((o) => differenceInCalendarDays(o.date, today) > 31 && !shown.has(o.r.id))
    .filter((o, i, all) => all.findIndex((x) => x.r.id === o.r.id) === i)
  const doneList = useMemo(() => list.flatMap((r) => Object.entries(r.done).map(([key, d]) => ({ r, key, date: fromDayKey(key), d })))
    .sort((a, b) => b.date.getTime() - a.date.getTime()), [list])

  async function toggle(o: Occ) {
    try {
      await setReminderDone(o.r.id, o.key, o.done ? null : { uid: user!.uid, name: myName })
      showToast(o.done ? 'Marcado como pendiente' : '¡Hecho!', 'success')
    } catch { showToast('No se pudo actualizar', 'error') }
  }

  const open = (o: { r: Reminder; key: string }) => setSel({ reminder: o.r, date: o.key })
  const names = family?.memberNames ?? {}
  const empty = reminders !== null && reminders.length === 0

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <header className="flex flex-shrink-0 flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-t1">Recordatorios</h1>
          <p className="mt-0.5 text-sm text-t3">Lo que tienes que hacer y cuándo: citas, vencimientos, cosas de la casa. Sin dinero.</p>
        </div>
        <Button type="button" onClick={() => setForm({ editing: null })}><Plus size={16} aria-hidden="true" /> Nuevo recordatorio</Button>
      </header>

      {empty ? (
        <section className="rounded-3xl border border-line bg-s1 p-8 text-center shadow-card">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-acc/10 text-acc-fg"><Bell size={26} aria-hidden="true" /></span>
          <h2 className="mt-3 font-display text-base font-bold text-t1">Todavía no tienes recordatorios</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-t3">Anota una cita, el SOAT, desparasitar a los gatos… Puedes ponerle hora, repetirlo cada cierto tiempo y compartirlo con tu familia. Te avisamos antes, también por Telegram.</p>
          <Button type="button" className="mt-4" onClick={() => setForm({ editing: null })}><Plus size={16} aria-hidden="true" /> Crear el primero</Button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-12">
        {/* left: what to do, as a list; right: the month, always in view */}
        <div className="flex flex-col gap-4 lg:col-span-5 lg:min-h-0 lg:overflow-y-auto lg:pr-1 xl:col-span-4 [&>*]:shrink-0">
          {/* what needs attention now: today and what was left undone */}
          {(todays.length > 0 || late.length > 0) && (
            <section aria-label="Para hoy" className="rounded-3xl bg-[image:var(--grad-hero)] p-4 text-on shadow-[0_18px_40px_-22px_rgb(214_31_105/0.9)] sm:p-5">
              <h2 className="font-display text-base font-bold">{todays.length > 0 ? `Hoy · ${format(today, "EEEE d 'de' MMMM", { locale: es })}` : 'Quedaron sin marcar'}</h2>
              <ul className="stagger mt-3 grid gap-2">
                {[...late, ...todays].map((o) => (
                  <li key={`${o.r.id}|${o.key}`} className="flex items-center gap-3 rounded-2xl bg-white/15 p-2.5 pl-3">
                    <button type="button" onClick={() => open(o)} className="min-w-0 flex-1 text-left">
                      <span className={clsx('block truncate text-sm font-bold', o.done && 'line-through opacity-75')}>{o.r.title}</span>
                      {o.date < today && <span className="block text-xs text-on/85">Era el {format(o.date, "d 'de' MMMM", { locale: es })}</span>}
                      <Settings r={o.r} me={user?.uid} names={names} tone="on" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggle(o)}
                      className={clsx('flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition', o.done ? 'bg-white/20 text-on' : 'bg-white text-[#7c1d5a] hover:bg-white/90')}
                    >
                      {o.done ? <><RotateCcw size={13} aria-hidden="true" /> Deshacer</> : <><Check size={13} aria-hidden="true" /> Hecho</>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Vista" className="flex gap-1 rounded-full border border-line bg-s1 p-1 shadow-card">
              {([['next', 'Próximos', ListTodo], ['done', 'Hechos', History]] as const).map(([v, label, Icon]) => (
                <button key={v} role="tab" aria-selected={view === v} type="button" onClick={() => setView(v)}
                  className={clsx('flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition', view === v ? 'bg-acc text-on' : 'text-t2 hover:text-t1')}>
                  <Icon size={15} aria-hidden="true" /> {label}
                </button>
              ))}
            </div>
            {sharedCount > 0 && (
              <div className="flex gap-1 rounded-full border border-line bg-s1 p-1">
                {([['all', 'Todos'], ['mine', 'Míos'], ['shared', 'Compartidos conmigo']] as const).map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={whose === v} onClick={() => setWhose(v)}
                    className={clsx('rounded-full px-3 py-1.5 text-[13px] font-semibold transition', whose === v ? 'bg-acc/15 text-acc-fg' : 'text-t3 hover:text-t1')}>
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div key={view} className="swap-in">
            {view === 'next' && (
              <div className="flex flex-col gap-4">
                <Group title="Esta semana" items={week} empty="Nada esta semana." today={today} me={user?.uid} names={names} onOpen={open} onToggle={toggle} />
                <Group title="En el próximo mes" items={month30} empty="Nada en el próximo mes." today={today} me={user?.uid} names={names} onOpen={open} onToggle={toggle} />
                <Group title="Más adelante" hint="La próxima fecha de cada uno" items={later} empty="Nada más adelante." today={today} me={user?.uid} names={names} onOpen={open} onToggle={toggle} />
              </div>
            )}

            {view === 'done' && (
              <section className="rounded-3xl border border-line bg-s1 p-4 shadow-card sm:p-5">
                {doneList.length === 0 ? <p className="text-sm text-t3">Todavía no has marcado ninguno como hecho.</p> : (
                  <ul className="divide-y divide-line">
                    {doneList.map(({ r, key, date, d }) => (
                      <li key={`${r.id}|${key}`}>
                        <button type="button" onClick={() => open({ r, key })} className="flex w-full items-center gap-3 py-2.5 text-left">
                          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-pos/15 text-pos"><Check size={15} aria-hidden="true" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-t1">{r.title}</span>
                            <span className="block text-xs text-t3">Del {format(date, "d 'de' MMMM yyyy", { locale: es })} · lo marcó {d.by === user?.uid ? myName : d.name} el {format(new Date(d.at), "d 'de' MMMM", { locale: es })}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
        <div className="lg:col-span-7 lg:min-h-0 xl:col-span-8">
          <MonthGrid month={month} setMonth={setMonth} occ={occ} today={today} onOpen={open} />
        </div>
        </div>
      )}

      <ReminderFormModal open={!!form} onClose={() => setForm(null)} editing={form?.editing ?? null} family={family} />
      <ReminderDetailModal item={sel} onClose={() => setSel(null)} onEdit={(r) => setForm({ editing: r })} family={family} />
    </div>
  )
}

/** The alerts in a few words, for a list line. */
const ALERT_SHORT: Record<ReminderAlert, string> = {
  day_before: 'el día antes', morning: 'a las 8 a. m.', '2h': '2 h antes', '1h': '1 h antes', '30m': '30 min antes', '15m': '15 min antes', at: 'a la hora',
}
function listJoin(xs: string[]) { return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` }

/**
 * What was set up for a reminder, so it can be checked at a glance without opening it: its hour, how it repeats, when
 * it is told, who else sees it (or whose it is) and whether it has notes.
 */
function Settings({ r, me, names, tone = 'plain' }: { r: Reminder; me?: string; names: Record<string, string>; tone?: 'plain' | 'on' }) {
  const repeat = r.every ? REMINDER_REPEATS.find((x) => x.value === r.every)?.label : null
  const alerts = reminderAlerts(r)
  const mine = r.userId === me
  const shared = r.sharedWith.filter((u) => u !== me).map((u) => names[u] ?? 'Integrante')
  const chip = clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', tone === 'on' ? 'bg-white/15 text-on' : 'bg-s2 text-t2')
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      <span className={chip}><Clock size={11} aria-hidden="true" />{r.time ? formatReminderTime(r.time) : 'Sin hora'}</span>
      {repeat && <span className={chip}><Repeat size={11} aria-hidden="true" />{repeat.toLowerCase()}</span>}
      <span className={chip} title="Cuándo te avisamos (campana y Telegram)">
        {alerts.length ? <Bell size={11} aria-hidden="true" /> : <BellOff size={11} aria-hidden="true" />}
        {alerts.length ? `Aviso ${listJoin(alerts.map((a) => ALERT_SHORT[a]))}` : 'Sin avisos'}
      </span>
      {mine && shared.length > 0 && <span className={chip}><Users size={11} aria-hidden="true" />Con {listJoin(shared)}</span>}
      {!mine && <span className={chip}><Users size={11} aria-hidden="true" />De {r.ownerName}</span>}
      {r.notes && <span className={chip} title={r.notes}><StickyNote size={11} aria-hidden="true" />Nota</span>}
    </span>
  )
}

function Group({ title, hint, items, empty, today, me, names, onOpen, onToggle }: {
  title: string; hint?: string; items: Occ[]; empty: string; today: Date; me?: string; names: Record<string, string>
  onOpen: (o: Occ) => void; onToggle: (o: Occ) => void
}) {
  return (
    <section className="flex flex-col rounded-3xl border border-line bg-s1 p-4 shadow-card">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="font-display text-sm font-bold text-t1">{title}</h2>
        <span className="text-xs text-t3">{hint ?? `${items.length} ${items.length === 1 ? 'recordatorio' : 'recordatorios'}`}</span>
      </div>
      {items.length === 0 ? <p className="rounded-2xl bg-s2 px-3 py-3 text-sm text-t3">{empty}</p> : (
        <ul className="stagger space-y-2">
          {items.map((o) => {
            const days = differenceInCalendarDays(o.date, today)
            return (
              <li key={`${o.r.id}|${o.key}`} className="lift flex items-center gap-3 rounded-2xl border border-line bg-canvas/40 p-2.5">
                <button type="button" onClick={() => onOpen(o)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <span className="flex h-11 w-11 flex-shrink-0 flex-col items-center justify-center rounded-xl bg-acc/10 leading-none text-acc-fg" aria-hidden="true">
                    <span className="font-sans text-base font-bold tabular-nums">{format(o.date, 'd')}</span>
                    <span className="text-[10px] font-semibold capitalize">{format(o.date, 'MMM', { locale: es }).replace('.', '')}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={clsx('block truncate text-sm font-bold text-t1', o.done && 'text-t3 line-through')}>{o.r.title}</span>
                    <span className="block text-xs text-t3 first-letter:uppercase">{days === 1 ? 'mañana' : days <= 7 ? format(o.date, "EEEE d 'de' MMMM", { locale: es }) : `en ${days} días · ${format(o.date, "d 'de' MMMM", { locale: es })}`}</span>
                    <Settings r={o.r} me={me} names={names} />
                  </span>
                  {o.r.userId !== me && <span className="self-start" title={`De ${o.r.ownerName}`}><Avatar name={o.r.ownerName} photoURL={o.r.ownerPhoto} size={24} /></span>}
                </button>
                <button type="button" onClick={() => onToggle(o)} aria-label={o.done ? `Marcar "${o.r.title}" como pendiente` : `Marcar "${o.r.title}" como hecho`}
                  className={clsx('flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border transition', o.done ? 'border-pos bg-pos text-on' : 'border-line text-t3 hover:border-pos hover:text-pos')}>
                  <Check size={15} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** The calendar month (not the pay period): each day with its reminders. */
function MonthGrid({ month, setMonth, occ, today, onOpen }: { month: Date; setMonth: (d: Date) => void; occ: Occ[]; today: Date; onOpen: (o: Occ) => void }) {
  const start = startOfWeek(month, { weekStartsOn: 1 })
  const days = Array.from({ length: Math.ceil((differenceInCalendarDays(endOfMonth(month), start) + 1) / 7) * 7 }, (_, i) => addDays(start, i))
  const inMonth = occ.filter((o) => isSameMonth(o.date, month))
  return (
    <section className="flex flex-col rounded-3xl border border-line bg-s1 p-3 shadow-card sm:p-4 lg:h-full">
      <div className="mb-3 flex flex-shrink-0 items-center justify-between gap-2">
        <button type="button" onClick={() => setMonth(subMonths(month, 1))} aria-label="Mes anterior" className="rounded-full p-2 text-t2 hover:bg-s2"><ChevronLeft size={18} /></button>
        <div className="text-center">
          <h2 className="font-display text-base font-bold capitalize text-t1">{format(month, 'MMMM yyyy', { locale: es })}</h2>
          <p className="text-xs text-t3">{inMonth.length} {inMonth.length === 1 ? 'recordatorio' : 'recordatorios'}</p>
        </div>
        <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="Mes siguiente" className="rounded-full p-2 text-t2 hover:bg-s2"><ChevronRight size={18} /></button>
      </div>
      <div className="grid flex-shrink-0 grid-cols-7 gap-1 text-center text-[11px] font-semibold text-t3">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <span key={d} className="py-1">{d}</span>)}
      </div>
      <div className="grid flex-1 grid-cols-7 gap-1 lg:min-h-0" style={{ gridTemplateRows: `repeat(${days.length / 7}, minmax(0, 1fr))` }}>
        {days.map((d) => {
          const here = inMonth.filter((o) => isSameDay(o.date, d))
          const isToday = isSameDay(d, today)
          return (
            <div key={d.toISOString()} className={clsx('min-h-[64px] overflow-hidden rounded-xl border p-1 sm:min-h-[84px] sm:p-1.5 lg:min-h-0', !isSameMonth(d, month) ? 'border-transparent opacity-40' : isToday ? 'border-acc bg-acc/10' : 'border-line bg-canvas/40')}>
              <span className={clsx('text-xs font-bold tabular-nums', isToday ? 'text-acc-fg' : 'text-t2')}>{format(d, 'd')}</span>
              <ul className="mt-1 space-y-1">
                {here.slice(0, 3).map((o) => (
                  <li key={`${o.r.id}|${o.key}`}>
                    <button type="button" onClick={() => onOpen(o)} title={`${o.r.title}${o.r.time ? ` · ${formatReminderTime(o.r.time)}` : ''}${o.r.every ? ' · se repite' : ''}`}
                      className={clsx('block w-full truncate rounded-md px-1 py-0.5 text-left text-[10px] font-semibold sm:text-[11px]', o.done ? 'bg-pos/15 text-pos line-through' : d < today ? 'bg-danger/15 text-danger' : 'bg-acc/15 text-acc-fg')}>
                      <span className="hidden sm:inline">{o.r.time ? `${formatReminderTime(o.r.time)} · ` : ''}</span>{o.r.title}
                    </button>
                  </li>
                ))}
                {here.length > 3 && <li className="text-[10px] font-semibold text-t3">+{here.length - 3} más</li>}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
