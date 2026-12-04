import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { differenceInCalendarDays, format } from 'date-fns'
import { es } from 'date-fns/locale'
import { clsx } from 'clsx'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import type { DashboardData } from '@/hooks/useDashboardData'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { Avatar } from '@/components/ui/Avatar'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import { topAccounts } from '@/shared'

const VISIBLE = 5

function Block({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-white/10 pt-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</h2>
        {aside && <span className="font-mono text-xs font-bold text-white">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/** The one number: what is left of the period, and how much of the available money is already spoken for. */
function Hero({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const { ledger, income, outlook, notDiscounted } = data
  if (!ledger) {
    return (
      <p className="text-sm text-slate-300">
        Aún no hay un sueldo confirmado. <Link to="/perfil" className="text-sky-400 underline underline-offset-2">Configurar sueldo</Link>
      </p>
    )
  }
  const left = ledger.remaining
  const available = income + ledger.carryIn
  const used = available > 0 ? Math.min(100, Math.max(0, Math.round(((available - left) / available) * 100))) : 100
  const color = left < 0 ? '#f43f5e' : used >= 85 ? '#eab308' : '#0ea5e9'
  const pay = outlook?.projection.nextPay
  const days = pay ? differenceInCalendarDays(pay.date, new Date()) : null
  return (
    <section>
      <p className="text-xs text-slate-400">{left < 0 ? 'Te falta para cerrar el período' : 'Te queda libre'}</p>
      <p className={clsx('mt-1 text-4xl font-extrabold font-mono tracking-tight break-words', left < 0 ? 'text-rose-300' : 'text-white')}><AnimatedNumber value={Math.abs(left)} format={money} fromZero duration={900} /></p>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10" role="meter" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100} aria-label="Dinero ya comprometido">
        <div className="grow-x h-full rounded-full transition-all duration-700" style={{ width: `${used}%`, backgroundColor: color }} />
      </div>
      <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[11px] text-slate-400">
        <span>{used}% comprometido de {money(available)}</span>
        {days !== null && <span>{days <= 0 ? 'Hoy es día de pago' : days === 1 ? 'Sueldo mañana' : `Sueldo en ${days} días`}</span>}
      </div>
      {notDiscounted > 0 && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1.5 text-[11px] text-amber-200">
          <TriangleAlert size={13} className="mt-px flex-shrink-0" aria-hidden="true" />
          <span>Esta cifra no descuenta <b className="font-mono">{money(notDiscounted)}</b> que debes en tus grupos.</span>
        </p>
      )}
    </section>
  )
}

interface Todo { key: string; label: string; amount: number; date: Date | null; overdue: boolean; to: string }

/** Overdue and dated payments, the most urgent first. */
function Pending({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const [all, setAll] = useState(false)
  const today = new Date()

  const items: Todo[] = [
    ...data.entries.filter((e) => e.owed.length > 0).map((e) => ({
      key: `fx-${e.fe.id}-${e.hostMonth}`, label: e.fe.concept as string, amount: e.total, date: e.due,
      overdue: e.arrears.length > 0 || e.status === 'overdue', to: '/dinero',
    })),
    ...data.shared.lines.filter((l) => l.dueDate).map((l) => ({
      key: `hh-${l.id}`, label: l.concept, amount: l.remaining, date: l.dueDate as Date,
      overdue: differenceInCalendarDays(l.dueDate as Date, today) < 0, to: `/hogar?id=${l.householdId}`,
    })),
  ].sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.date?.getTime() ?? Infinity) - (b.date?.getTime() ?? Infinity))

  const when = (t: Todo) => {
    if (!t.date) return t.overdue ? 'Atrasado' : 'Sin fecha'
    const d = differenceInCalendarDays(t.date, today)
    if (t.overdue) return d < 0 ? `Venció el ${format(t.date, 'd MMM', { locale: es })}` : 'Con atraso'
    return d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : format(t.date, 'd MMM', { locale: es })
  }

  return (
    <Block title={`Por atender · ${items.length}`} aside={items.length > 0 ? money(items.reduce((s, t) => s + t.amount, 0)) : undefined}>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-xs font-semibold text-emerald-300"><CircleCheck size={15} aria-hidden="true" /> No tienes pagos pendientes.</p>
      ) : (
        <>
          <ul className="stagger space-y-1">
            {(all ? items : items.slice(0, VISIBLE)).map((t) => (
              <li key={t.key}>
                <Link to={t.to} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 -mx-1.5 hover:bg-white/[0.06]">
                  <span className={clsx('h-2 w-2 flex-shrink-0 rounded-full', t.overdue ? 'sched-alert bg-rose-400' : 'bg-amber-300')} style={t.overdue ? ({ '--alert': 'rgba(244,63,94,0.55)' } as React.CSSProperties) : undefined} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-slate-100">{t.label}</span>
                    <span className={clsx('block text-[11px]', t.overdue ? 'text-rose-300' : 'text-slate-400')}>{when(t)}</span>
                  </span>
                  <span className="flex-shrink-0 font-mono text-sm text-white">{money(t.amount)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {items.length > VISIBLE && (
            <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-xs font-semibold text-sky-400 hover:text-sky-300">
              {all ? 'Ver menos' : `Ver los ${items.length}`}
            </button>
          )}
        </>
      )}
    </Block>
  )
}

function Accounts({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const accounts = [...topAccounts(data.salary.accounts as { id: string; name: string; balance: number; color?: string; parentId?: string }[])].sort((a, b) => b.balance - a.balance)
  if (accounts.length === 0) return null
  const max = Math.max(...accounts.map((a) => a.balance), 1)
  return (
    <Block title="Tus cuentas" aside={money(accounts.reduce((s, a) => s + a.balance, 0))}>
      <ul className="stagger space-y-2">
        {accounts.map((a) => (
          <li key={a.id}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate text-slate-200">{a.name}</span>
              <span className={clsx('flex-shrink-0 font-mono', a.balance < 0 ? 'text-rose-300' : 'text-white')}>{money(a.balance)}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-white/10" aria-hidden="true">
              <div className="grow-x h-full rounded-full" style={{ width: `${Math.max(0, (a.balance / max) * 100)}%`, backgroundColor: a.color ?? '#0ea5e9' }} />
            </div>
          </li>
        ))}
      </ul>
    </Block>
  )
}

interface Person { key: string; name: string; photo: string | null; color?: string; householdId: string; owesMe: number; iOwe: number }

/** Person by person, each direction apart: nothing is set off until it is crossed. */
function People({ data }: { data: DashboardData }) {
  const money = useMoneyMask()
  const [all, setAll] = useState(false)
  const map = new Map<string, Person>()
  const add = (uid: string, base: Omit<Person, 'key' | 'owesMe' | 'iOwe'>, owesMe: number, iOwe: number) => {
    const p = map.get(uid) ?? { key: uid, ...base, owesMe: 0, iOwe: 0 }
    map.set(uid, { ...p, owesMe: p.owesMe + owesMe, iOwe: p.iOwe + iOwe })
  }
  for (const r of data.shared.receivables) add(r.from, { name: r.name, photo: r.photo ?? null, color: r.color, householdId: r.householdId }, r.amount, 0)
  for (const p of data.shared.payables) add(p.to, { name: p.name, photo: p.photo ?? null, color: p.color, householdId: p.householdId }, 0, p.amount)
  const people = [...map.values()].sort((a, b) => (b.owesMe + b.iOwe) - (a.owesMe + a.iOwe))

  return (
    <Block title="Con quién tienes cuentas">
      {people.length === 0 ? (
        <p className="flex items-center gap-2 text-xs font-semibold text-emerald-300"><CircleCheck size={15} aria-hidden="true" /> Estás al día con todos.</p>
      ) : (
        <>
          <ul className="stagger space-y-1">
            {(all ? people : people.slice(0, VISIBLE)).map((p) => (
              <li key={p.key}>
                <Link to={`/hogar?id=${p.householdId}`} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 -mx-1.5 hover:bg-white/[0.06]">
                  <Avatar name={p.name} photoURL={p.photo} color={p.color} size={30} className="!ring-white/15" />
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-100">{p.name}</span>
                  <span className="flex-shrink-0 text-right text-[11px] leading-tight">
                    {p.owesMe > 0 && <span className="block text-sky-300">te debe <b className="font-mono">{money(p.owesMe)}</b></span>}
                    {p.iOwe > 0 && <span className="block text-rose-300">le debes <b className="font-mono">{money(p.iOwe)}</b></span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {people.length > VISIBLE && (
            <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-xs font-semibold text-sky-400 hover:text-sky-300">
              {all ? 'Ver menos' : `Ver las ${people.length} personas`}
            </button>
          )}
        </>
      )}
    </Block>
  )
}

/** The narrow column of the home: what I have and what needs my attention, as one number and lists. */
export function SidePanel({ data }: { data: DashboardData }) {
  return (
    <div className="space-y-5">
      <Hero data={data} />
      <Pending data={data} />
      <Accounts data={data} />
      <People data={data} />
    </div>
  )
}
