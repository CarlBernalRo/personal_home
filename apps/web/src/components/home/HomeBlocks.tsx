import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { addDays, differenceInCalendarDays, format, isSameDay, startOfDay } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { SERIES } from '@/components/dashboard/shared'
import { ArrowRight, CircleCheck, TriangleAlert, X } from 'lucide-react'
import type { DashboardData } from '@/hooks/useDashboardData'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { Avatar } from '@/components/ui/Avatar'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { topAccounts } from '@/shared'

const DAY_MS = 86_400_000

/** A block of the home: a title that says what it answers, an optional link to the view that has the detail. */
export function Tile({ title, link, className, children }: { title: string; link?: { to: string; label: string }; className?: string; children: ReactNode }) {
  return (
    <section className={clsx('h-full min-w-0 rounded-3xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)] sm:p-5', className)}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-display text-sm font-semibold text-t1">{title}</h2>
        {link && (
          <Link to={link.to} className="group inline-flex flex-shrink-0 items-center gap-1 text-xs font-semibold text-acc-fg hover:underline">
            {link.label} <ArrowRight size={13} className="nudge" aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

export interface Due {
  key: string
  label: string
  amount: number
  date: Date | null
  overdue: boolean
  to: string
  shared: boolean
}

/** Everything with a date that still has to be paid: fixed expenses and group debts, by date and, on the same day, the biggest first. */
export function dueItems(data: DashboardData, today = new Date()): Due[] {
  return [
    ...data.entries.filter((e) => e.owed.length > 0).map((e) => ({
      key: `fx-${e.fe.id}-${e.hostMonth}`, label: e.fe.concept as string, amount: e.total, date: e.due as Date | null,
      overdue: e.arrears.length > 0 || e.status === 'overdue', to: '/dinero', shared: false,
    })),
    ...data.shared.lines.filter((l) => l.dueDate).map((l) => ({
      key: `hh-${l.id}`, label: l.concept, amount: l.remaining, date: l.dueDate as Date,
      overdue: differenceInCalendarDays(l.dueDate as Date, today) < 0, to: `/hogar?id=${l.householdId}`, shared: true,
    })),
  ].sort((a, b) => {
    const da = a.date ? startOfDay(a.date).getTime() : Infinity
    const db = b.date ? startOfDay(b.date).getTime() : Infinity
    return da - db || b.amount - a.amount
  })
}

/** The coming week at a glance: a dot under each day that has a payment, red when one of them is late. Tapping a day
 *  shows only its payments in "Vienen estos pagos"; tapping it again goes back to the whole week. */
export function WeekStrip({ items, selected, onPick }: { items: Due[]; selected?: Date | null; onPick?: (d: Date | null) => void }) {
  const today = startOfDay(new Date())
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const late = items.filter((t) => t.overdue).length
  return (
    <section aria-label="Esta semana" className="min-w-0">
      <ol className="stagger no-scrollbar -mx-3 -my-1.5 flex gap-2 overflow-x-auto px-3 py-1.5 sm:-mx-1 sm:grid sm:grid-cols-7 sm:px-1">
        {days.map((d, i) => {
          const due = items.filter((t) => t.date && !t.overdue && isSameDay(t.date, d))
          const isToday = i === 0
          const alert = isToday && late > 0
          const on = !!selected && isSameDay(selected, d)
          return (
            <li key={d.toISOString()} className="flex min-w-[56px] flex-1">
            <button
              type="button"
              onClick={() => onPick?.(on ? null : d)}
              aria-pressed={on}
              className={clsx(
                'lift flex w-full flex-col items-center gap-0.5 rounded-xl border px-2 py-1.5 text-center outline-none transition focus-visible:ring-2 focus-visible:ring-acc',
                isToday ? 'border-transparent bg-[image:var(--grad-hero)] text-on shadow-[0_10px_24px_-12px_rgb(214_31_105/0.8)]' : on ? 'border-acc bg-acc/10 text-t1' : 'border-line bg-s1 text-t1 hover:border-acc/50',
                on && 'ring-2 ring-acc',
              )}
              aria-label={`${format(d, "EEEE d 'de' MMMM", { locale: es })}: ${due.length === 0 ? 'sin pagos' : `${due.length} ${due.length === 1 ? 'pago' : 'pagos'}`}${alert ? `, y ${late} atrasados` : ''}. ${on ? 'Toca para ver toda la semana' : 'Toca para ver sus pagos'}`}
            >
              <span className={clsx('text-[11px] font-semibold capitalize', isToday ? 'text-on/85' : 'text-t3')}>{isToday ? 'Hoy' : format(d, 'EEE', { locale: es }).replace('.', '')}</span>
              <span className="font-sans text-base font-bold tabular-nums leading-tight">{format(d, 'd')}</span>
              <span className="flex h-3 items-center gap-1" aria-hidden="true">
                {alert && <span className="h-1.5 w-1.5 rounded-full bg-sun" />}
                {due.slice(0, 3).map((t) => (
                  <span key={t.key} className={clsx('h-1.5 w-1.5 rounded-full', isToday && 'bg-on')} style={isToday ? undefined : { background: t.shared ? SERIES.household : SERIES.fixed }} />
                ))}
                {/* more than three payments that day: say how many more there are */}
                {due.length > 3 && <span className={clsx('text-[10px] font-bold leading-none tabular-nums', isToday ? 'text-on' : 'text-acc-fg')}>+{due.length - 3}</span>}
              </span>
            </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** The one figure of the home: what is free until the next salary, and what the period's money went to. */
export function FreeHero({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const { ledger, income, outlook, notDiscounted, bounds } = data
  if (!ledger) {
    return (
      <section className="rounded-3xl bg-[image:var(--grad-hero)] p-6 text-on shadow-[0_20px_40px_-20px_rgb(214_31_105/0.8)]">
        <h2 className="font-display text-xl font-bold">Aún no hay un sueldo confirmado</h2>
        <p className="mt-2 text-sm text-on/85">Cuando confirmes tu sueldo verás aquí cuánto te queda libre en el período.</p>
        <Link to="/perfil" className="mt-4 inline-flex rounded-full bg-white/20 px-4 py-2 text-sm font-semibold text-on hover:bg-white/30">Configurar sueldo</Link>
      </section>
    )
  }
  const left = ledger.remaining
  const available = income + ledger.carryIn
  const parts = [
    { key: 'fixed', label: 'Fijos', value: ledger.committed, color: SERIES.fixed },
    { key: 'extra', label: 'Adicionales', value: ledger.additionalSpent + ledger.variableSpent, color: SERIES.additional },
    { key: 'reserved', label: 'Reservado', value: ledger.variableReserved, color: SERIES.reserved },
    { key: 'left', label: 'Libre', value: Math.max(0, left), color: SERIES.left },
  ]
  const whole = Math.max(parts.reduce((s, p) => s + p.value, 0), available, 1)
  const today = startOfDay(new Date())
  const proj = outlook?.projection
  const pay = proj?.nextPay
  const daysToPay = pay ? Math.max(1, differenceInCalendarDays(pay.date, today)) : null
  // The headline is the real money: what the accounts hold today, minus what still has to go out before the
  // salary, plus what is expected back. Every term is listed under it so the figure can be checked by hand.
  const end = proj ? proj.endBalance : left
  const shared = proj ? proj.outflows.filter((o) => o.othersShare > 0) : []
  const rows: { k: string; v: number; sub?: string; sign: '+' | '−' | '' }[] = proj && outlook ? [
    { k: 'Hoy en tus cuentas', v: outlook.cash, sign: '' },
    { k: 'Fijos por pagar', v: proj.pendingTotal, sign: '−', sub: `${proj.outflows.length} ${proj.outflows.length === 1 ? 'pago' : 'pagos'}${shared.length ? ` · ${shared.length} compartido${shared.length === 1 ? '' : 's'}` : ''}` },
    ...(proj.reserved > 0 ? [{ k: 'Reservado', v: proj.reserved, sign: '−' as const, sub: 'ocasionales y deudas en grupos' }] : []),
    ...(proj.debtsTotal > 0 ? [{ k: 'Lo que debes en tus grupos', v: proj.debtsTotal, sign: '−' as const, sub: 'aún sin reservar' }] : []),
    ...(proj.returnsTotal > 0 ? [{ k: 'Te devuelven su parte de los fijos compartidos', v: proj.returnsTotal, sign: '+' as const, sub: `pagas tú todo y te devuelven el resto: ${shared.map((o) => o.concept).join(', ')}` }] : []),
    ...(proj.receivablesTotal > 0 ? [{ k: 'Lo que ya te deben en tus grupos', v: proj.receivablesTotal, sign: '+' as const, sub: proj.inflows.filter((i) => i.kind === 'receivable').map((i) => i.concept).join(', ') }] : []),
  ] : []
  const expected = proj ? proj.returnsTotal + proj.receivablesTotal : 0
  const perDay = daysToPay ? end / daysToPay : 0

  return (
    <section className="relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-3xl bg-[image:var(--grad-hero)] p-5 text-on shadow-[0_24px_48px_-24px_rgb(214_31_105/0.9)] sm:p-6">
      <div>
      <p className="text-sm font-semibold text-on/90">
        {pay ? `Llegarías al sueldo del ${format(pay.date, "d 'de' MMMM", { locale: es })} con` : left < 0 ? 'Te falta para cerrar el período' : 'Te queda libre'}
      </p>
      <p className="mt-1 break-words font-display text-3xl font-bold leading-none tabular-nums sm:text-4xl">
        {end < 0 && '−'}<AnimatedNumber value={Math.abs(end)} format={money} fromZero duration={900} />
      </p>
      {proj && expected > 0 && (
        <p className="mt-2 text-sm text-on/85">
          Si nadie te paga lo que te debe, llegarías con <b className="tabular-nums text-on">{proj.endBalanceAlone < 0 && '−'}{money(Math.abs(proj.endBalanceAlone))}</b>
        </p>
      )}
      </div>

      {/* How the figure is made, term by term, so nothing is hidden */}
      {rows.length > 0 && (
        <div className="rounded-2xl bg-white/15 p-3.5">
          <dl className="space-y-1.5 text-sm">
            {rows.map((r) => (
              <div key={r.k} className="flex items-baseline gap-2">
                <dt className="min-w-0 flex-1">
                  <span className="text-on/95">{r.k}</span>
                  {r.sub && <span className="block truncate text-[11px] text-on/70">{r.sub}</span>}
                </dt>
                <dd className="whitespace-nowrap font-semibold tabular-nums">{r.sign && `${r.sign} `}{money(r.v)}</dd>
              </div>
            ))}
            <div className="flex items-baseline gap-2 border-t border-white/30 pt-1.5">
              <dt className="flex-1 font-semibold">Llegarías con</dt>
              <dd className="whitespace-nowrap font-sans font-bold tabular-nums">{end < 0 && '− '}{money(Math.abs(end))}</dd>
            </div>
          </dl>
          {proj?.shortfallOn && (
            <p className="mt-2.5 flex items-start gap-2 rounded-xl bg-black/20 px-2.5 py-2 text-xs">
              <TriangleAlert size={14} className="mt-px flex-shrink-0 text-sun" aria-hidden="true" />
              <span>Ojo con el orden de las fechas: el <b>{format(proj.shortfallOn, "d 'de' MMMM", { locale: es })}</b> ya habrías pagado más de lo que tienes hoy en tus cuentas. Para cubrirlo, lo que te deben tiene que llegarte antes de ese día.</span>
            </p>
          )}
          {daysToPay && (
            <p className="mt-2 text-xs text-on/85">
              {end > 0 ? <>Son unos <b className="tabular-nums text-on">{money(perDay)}</b> por día durante los {daysToPay} días que faltan.</> : <>Faltan {daysToPay} días para el sueldo.</>}
            </p>
          )}
        </div>
      )}

      {/* where the period's salary went, on a card of its own so the colours are the same as in every other chart */}
      <div className="rounded-2xl bg-s1 p-3 text-t1 shadow-[0_10px_24px_-14px_rgb(0_0_0/0.5)]">
        <p className="mb-2 text-xs font-semibold text-t2">En qué se va el sueldo del período · {money(available)}</p>
        <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-s3" role="img" aria-label={parts.map((p) => `${p.label} ${money(p.value)}`).join(', ')}>
          {parts.filter((p) => p.value > 0).map((p) => (
            <span key={p.key} className="grow-x h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / whole) * 100}%`, background: p.color }} />
          ))}
        </div>
        <ul className="mt-2.5 grid grid-cols-1 gap-x-5 gap-y-1 text-sm sm:grid-cols-2">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: p.color }} aria-hidden="true" />
              <span className="text-t2">{p.label}</span>
              <b className="ml-auto whitespace-nowrap font-semibold tabular-nums">{money(p.value)}</b>
            </li>
          ))}
        </ul>
      </div>

      {!proj && notDiscounted > 0 && (
        <p className="flex items-start gap-2 rounded-2xl bg-black/20 px-3 py-2 text-xs text-on">
          <TriangleAlert size={15} className="mt-px flex-shrink-0 text-sun" aria-hidden="true" />
          <span>Esta cifra no descuenta <b className="tabular-nums">{money(notDiscounted)}</b> que debes en tus grupos.</span>
        </p>
      )}
    </section>
  )
}

function when(t: Due, today: Date): string {
  if (!t.date) return t.overdue ? 'Atrasado' : 'Sin fecha'
  const d = differenceInCalendarDays(t.date, today)
  if (t.overdue) return d < 0 ? `Venció el ${format(t.date, 'd MMM', { locale: es })}` : 'Con atraso'
  if (d === 0) return 'Vence hoy'
  if (d === 1) return 'Vence mañana'
  return `En ${d} días`
}

/** What is due in the next week (and anything late), as tickets: the warmer, the closer. */
/** `fill`: the card is as tall as its column, so every payment of the week is listed and the list scrolls inside. */
export function UpcomingTickets({ items, fill = false, day = null, onClearDay }: { items: Due[]; fill?: boolean; day?: Date | null; onClearDay?: () => void }) {
  const money = useMoneyMask()
  const [all, setAll] = useState(false)
  const today = new Date()
  const isToday = !!day && isSameDay(day, today)
  // a picked day shows only its payments (today also what is already late); otherwise the next 7 days
  const soon = day
    ? items.filter((t) => (t.date && isSameDay(t.date, day)) || (isToday && t.overdue))
    : items.filter((t) => t.overdue || !t.date || differenceInCalendarDays(t.date, today) <= 7)
  const dayName = day ? format(day, "EEEE d 'de' MMMM", { locale: es }) : ''
  const shown = all || fill ? soon : soon.slice(0, 4)
  const total = soon.reduce((s, t) => s + t.amount, 0)

  return (
    <Tile
      title={day ? (isToday ? 'Para pagar hoy' : 'Pagos de ese día') : 'Vienen estos pagos'}
      link={day ? { to: `/dinero?dia=${format(day, 'yyyy-MM-dd')}`, label: 'Ver el día en Mi dinero' } : { to: '/dinero', label: 'Ver todos' }}
      className={fill ? 'flex flex-col lg:h-auto lg:min-h-0 lg:flex-1' : undefined}
    >
      {day && (
        <div className="swap-in -mt-1 mb-3 flex items-center justify-between gap-2 rounded-xl bg-acc/10 px-3 py-1.5">
          <span className="text-xs font-semibold text-t1 first-letter:uppercase">{dayName}</span>
          <button type="button" onClick={onClearDay} className="inline-flex items-center gap-1 text-xs font-semibold text-acc-fg hover:underline">
            <X size={12} aria-hidden="true" /> Ver la semana
          </button>
        </div>
      )}
      {soon.length === 0 ? (
        <p className="flex items-center gap-2 rounded-2xl bg-s2 px-3 py-3 text-sm font-semibold text-pos">
          <CircleCheck size={17} aria-hidden="true" /> {day ? `Nada por pagar ${isToday ? 'hoy' : `el ${dayName}`}.` : 'Nada por pagar en los próximos 7 días.'}
        </p>
      ) : (
        <>
          <p className="-mt-1 mb-3 text-xs text-t3">{soon.length} {soon.length === 1 ? 'pago' : 'pagos'} · <b className="tabular-nums text-t2">{money(total)}</b></p>
          <ul className={clsx('stagger space-y-2 pt-1', fill && 'lg:-mr-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-2')}>
            {shown.map((t) => {
              const d = t.date ? differenceInCalendarDays(t.date, today) : 99
              const tone = t.overdue ? 'hot' : d <= 2 ? 'warm' : 'calm'
              return (
                <li key={t.key}>
                  <Link
                    to={t.to}
                    className={clsx(
                      'lift relative flex items-center gap-3 overflow-hidden rounded-2xl border bg-s2 py-2.5 pl-4 pr-3.5 text-t1 hover:bg-s3',
                      tone === 'hot' ? 'border-danger/40' : tone === 'warm' ? 'border-warn/40' : 'border-line',
                    )}
                  >
                    {/* the stripe says how close it is: red late, amber in two days, violet later */}
                    <span className={clsx('absolute inset-y-0 left-0 w-1', tone === 'hot' ? 'bg-danger' : tone === 'warm' ? 'bg-warn' : 'bg-acc/50')} aria-hidden="true" />
                    <span
                      className={clsx('flex h-11 w-11 flex-shrink-0 flex-col items-center justify-center rounded-xl leading-none', tone === 'hot' ? 'bg-danger/15 text-danger' : tone === 'warm' ? 'bg-warn/15 text-warn' : 'bg-acc/10 text-acc-fg')}
                      aria-hidden="true"
                    >
                      {t.date ? (
                        <>
                          <span className="font-sans text-base font-bold tabular-nums">{format(t.date, 'd')}</span>
                          <span className="text-[10px] font-semibold capitalize">{format(t.date, 'MMM', { locale: es }).replace('.', '')}</span>
                        </>
                      ) : <TriangleAlert size={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{t.label}</span>
                      <span className={clsx('block text-xs font-semibold', tone === 'hot' ? 'text-danger' : tone === 'warm' ? 'text-warn' : 'text-t3')}>
                        {when(t, today)}{t.shared ? ' · Compartido' : ''}
                      </span>
                    </span>
                    <span className="flex-shrink-0 whitespace-nowrap font-sans text-sm font-bold tabular-nums">{money(t.amount)}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
          {!fill && soon.length > 4 && (
            <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-xs font-semibold text-acc-fg hover:underline">
              {all ? 'Ver menos' : `Ver los ${soon.length}`}
            </button>
          )}
        </>
      )}
    </Tile>
  )
}

/** Each account as a bank card, in its own colour, with the total on top. */
export function AccountCards({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const accounts = [...topAccounts(data.salary.accounts as { id: string; name: string; balance: number; color?: string; parentId?: string }[])]
    .sort((a, b) => b.balance - a.balance)
  if (accounts.length === 0) return null
  const total = accounts.reduce((s, a) => s + a.balance, 0)
  return (
    <Tile title="Tus cuentas" link={{ to: '/finanzas', label: 'Finanzas' }}>
      <p className="-mt-1 mb-3 text-xs text-t3">En total <b className="font-sans text-sm tabular-nums text-t1">{money(total)}</b></p>
      <ul className="stagger no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-1 sm:-mx-5 sm:px-5">
        {accounts.map((a) => {
          const base = a.color ?? '#7c3aed'
          return (
            <li
              key={a.id}
              className="lift relative flex h-[96px] min-w-[150px] flex-[1_0_auto] flex-col justify-between overflow-hidden rounded-2xl p-3.5 text-on shadow-[0_14px_28px_-16px_rgb(0_0_0/0.6)] [text-shadow:0_1px_2px_rgb(0_0_0/0.45)]"
              style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${base} 50%, #140b24), color-mix(in srgb, ${base} 30%, #140b24))` } as CSSProperties}
            >
              <span className="absolute -right-6 -top-8 h-24 w-24 rounded-full bg-on/15" aria-hidden="true" />
              <span className="relative truncate text-sm font-bold">{a.name}</span>
              <span className="relative">
                <span className="block text-[11px] font-semibold text-on/80">Saldo</span>
                <span className={clsx('block whitespace-nowrap font-sans text-base font-bold tabular-nums', a.balance < 0 && 'underline decoration-2')}>{money(a.balance)}</span>
              </span>
            </li>
          )
        })}
      </ul>
    </Tile>
  )
}

interface Person { key: string; name: string; photo: string | null; color?: string; householdId: string; owesMe: number; iOwe: number }

/** Who owes whom, person by person: each direction apart, nothing is set off until it is crossed. */
export function SharedSummary({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const map = new Map<string, Person>()
  const add = (uid: string, base: Omit<Person, 'key' | 'owesMe' | 'iOwe'>, owesMe: number, iOwe: number) => {
    const p = map.get(uid) ?? { key: uid, ...base, owesMe: 0, iOwe: 0 }
    map.set(uid, { ...p, owesMe: p.owesMe + owesMe, iOwe: p.iOwe + iOwe })
  }
  for (const r of data.shared.receivables) add(r.from, { name: r.name, photo: r.photo ?? null, color: r.color, householdId: r.householdId }, r.amount, 0)
  for (const p of data.shared.payables) add(p.to, { name: p.name, photo: p.photo ?? null, color: p.color, householdId: p.householdId }, 0, p.amount)
  const people = [...map.values()].sort((a, b) => (b.owesMe + b.iOwe) - (a.owesMe + a.iOwe)).slice(0, 4)

  return (
    <Tile title="Cuentas compartidas" link={{ to: '/hogar', label: 'Ver grupos' }}>
      {people.length === 0 ? (
        <p className="flex items-center gap-2 rounded-2xl bg-s2 px-3 py-3 text-sm font-semibold text-pos"><CircleCheck size={17} aria-hidden="true" /> Estás al día con todos.</p>
      ) : (
        <ul className="stagger space-y-2">
          {people.map((p) => (
            <li key={p.key}>
              <Link to={`/hogar?id=${p.householdId}`} className="lift group flex items-center gap-3 rounded-2xl bg-s2 px-3 py-2.5 hover:bg-s3">
                <Avatar name={p.name} photoURL={p.photo} color={p.color} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-t1">{p.name}</span>
                  {p.owesMe > 0 && <span className="block text-xs font-semibold text-info">te debe <b className="tabular-nums">{money(p.owesMe)}</b></span>}
                  {p.iOwe > 0 && <span className="block text-xs font-semibold text-hot-fg">le debes <b className="tabular-nums">{money(p.iOwe)}</b></span>}
                </span>
                <ArrowRight size={16} className="nudge flex-shrink-0 text-t3" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  )
}
