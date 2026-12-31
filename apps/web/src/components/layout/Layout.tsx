import { usePrivacyStore } from '@/store/privacy'
import { setMoneyMasked } from '@/shared'
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { UserPhoto } from '@/components/ui/UserPhoto'
import { LayoutDashboard, CircleDollarSign, UsersRound, Wallet, User, LogOut, ShieldCheck, ChartPie, Palette, CalendarClock, Ellipsis, ChevronRight, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'
import { Fragment, useRef, useState, useEffect, useLayoutEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { SESSION_DURATION, useSession } from '@/hooks/useSession'
import { useDisplayName } from '@/hooks/useDisplayName'
import { useIsMobile } from '@/hooks/useIsMobile'
import { Modal } from '@/components/ui/Modal'
import { logout } from '@/lib/auth'
import { ToastProvider } from '@/components/ui/Toast'
import { AppLogo } from '@/components/ui/AppLogo'
import { SESSION_STATES, sessionStateOf } from '@/components/layout/SessionClock'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { NotificationsProvider } from '@/hooks/useNotifications'
import { useAutoDebits } from '@/hooks/useAutoDebits'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { PendingMovementsPrompt } from '@/components/pending/PendingMovementsPrompt'
import { PendingMovementsLink } from '@/components/pending/PendingMovementsLink'
import { BalanceVisibilityToggle } from '@/components/ui/BalanceVisibilityToggle'
import { useFamilySync } from '@/hooks/useFamily'
import { QuickActionButton, RegisterButton } from '@/components/layout/QuickActions'
import { useThemeSync } from '@/hooks/useTheme'
import { ThemeSwitch } from '@/components/ui/ThemeSwitch'
import { LivingBackground } from '@/components/layout/LivingBackground'

interface NavItemDef {
  to: string
  label: string
  /** Shorter name for the narrow bars. */
  shortLabel?: string
  icon: LucideIcon
  end?: boolean
  /** On the phone it is not in the bottom bar (it is full) but in the "Más" sheet. */
  more?: boolean
  /** One line for the "Más" sheet. */
  hint?: string
}

/** The places of the app, in the order of the top bar. Each one answers its own question (see design-system/MASTER.md). */
const BASE_NAV: NavItemDef[] = [
  { to: '/', label: 'Inicio', icon: LayoutDashboard, end: true },
  { to: '/dinero', label: 'Mi dinero', shortLabel: 'Dinero', icon: CircleDollarSign },
  { to: '/hogar', label: 'Cuentas compartidas', shortLabel: 'Compartidas', icon: UsersRound },
  { to: '/recordatorios', label: 'Recordatorios', icon: CalendarClock, more: true, hint: 'Citas, vencimientos y cosas por hacer' },
  { to: '/finanzas', label: 'Finanzas', icon: Wallet, more: true, hint: 'Tus cuentas, metas y traslados' },
  { to: '/reportes', label: 'Reportes', icon: ChartPie, more: true, hint: 'Cómo vas a lo largo del tiempo' },
]
const ADMIN_NAV: NavItemDef = { to: '/usuarios', label: 'Usuarios', icon: ShieldCheck }
const TITLES: Record<string, string> = { '/perfil': 'Perfil', '/notificaciones': 'Notificaciones', '/pendientes': 'Pendientes', '/reportes': 'Reportes', '/usuarios': 'Usuarios' }

/**
 * The session's time as the ring around the profile photo: it empties as the hour runs out and turns amber, orange and
 * red near the end. In the last 5 minutes the minutes left show beside it, so the warning can't be missed.
 */
function SessionRing({ children }: { children: React.ReactNode }) {
  const { formatted, remaining } = useSession()
  const state = sessionStateOf(remaining)
  const { color, label } = SESSION_STATES[state]
  const fraction = Math.min(1, Math.max(0, remaining / SESSION_DURATION))
  const R = 19
  const C = 2 * Math.PI * R
  const low = remaining <= 5 * 60 * 1000
  return (
    <span className="relative inline-flex items-center" role="timer" aria-label={`${label}: ${formatted} restantes`} title={`${label} · ${formatted}`}>
      <svg viewBox="0 0 44 44" className="pointer-events-none absolute -inset-[4px] h-[calc(100%+8px)] w-[calc(100%+8px)] -rotate-90" aria-hidden="true">
        <circle cx="22" cy="22" r={R} fill="none" stroke="rgb(var(--line))" strokeWidth="2.5" />
        <circle
          cx="22" cy="22" r={R} fill="none" stroke={state === 'ok' ? 'rgb(var(--acc))' : color} strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={`${fraction * C} ${C}`} className={clsx('transition-[stroke-dasharray] duration-1000', state === 'critical' && 'animate-pulse')}
        />
      </svg>
      {children}
      {low && (
        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full px-1.5 font-mono text-[9px] font-bold leading-4 text-white shadow" style={{ background: color }} aria-hidden="true">
          {formatted}
        </span>
      )}
    </span>
  )
}

function ProfileMenu() {
  const { user, isAdmin } = useAuth()
  const navigate = useNavigate()
  const displayName = useDisplayName()
  const [open, setOpen] = useState(false)
  const isMobile = useIsMobile()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // on phones the menu is a sheet with its own backdrop
    if (!open || isMobile) return
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', handleClick); document.removeEventListener('keydown', onKey) }
  }, [open, isMobile])

  const go = (to: string) => { setOpen(false); navigate(to) }
  const item = 'w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-t2 transition hover:bg-white/[0.06] hover:text-t1'
  const menu = (
    <>
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <span className="flex items-center gap-2 text-sm font-medium text-t2"><Palette size={16} aria-hidden="true" /> Tema</span>
        <ThemeSwitch compact />
      </div>
      <div className="my-1 h-px bg-line" />
      <button type="button" onClick={() => go('/perfil')} className={item}><User size={16} aria-hidden="true" /> Mi perfil</button>
      {isAdmin && <button type="button" onClick={() => go('/usuarios')} className={item}><ShieldCheck size={16} aria-hidden="true" /> Usuarios</button>}
      <button type="button" onClick={() => { setOpen(false); logout() }} className={clsx(item, 'text-danger hover:text-danger')}><LogOut size={16} aria-hidden="true" /> Cerrar sesión</button>
    </>
  )

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Menú de ${displayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center rounded-full p-1 transition hover:bg-s2"
      >
        <SessionRing><UserPhoto name={displayName} photoURL={user?.photoURL} sizeClass="w-8 h-8" /></SessionRing>
      </button>
      {open && isMobile && (
        <Modal open onClose={() => setOpen(false)} title={displayName}>
          <p className="-mt-2 truncate text-xs text-t3">{user?.email}</p>
          <div className="space-y-1">{menu}</div>
        </Modal>
      )}
      {open && !isMobile && (
        <div className="scale-in absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-line bg-s1 p-1.5 shadow-[var(--shadow-card)]">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-bold text-t1">{displayName}</p>
            <p className="mt-0.5 truncate text-xs text-t3">{user?.email}</p>
          </div>
          {menu}
        </div>
      )}
    </div>
  )
}

/**
 * The phone's last tab: the places that don't fit in the bar (Recordatorios, Finanzas, Reportes) in a sheet from the
 * bottom. It lights up while you are in one of them.
 */
function MoreButton({ isAdmin }: { isAdmin: boolean }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const items = [...BASE_NAV.filter((i) => i.more), ...(isAdmin ? [{ ...ADMIN_NAV, hint: 'Quién usa la app' }] : [])]
  const here = items.find((i) => pathname.startsWith(i.to))
  useEffect(() => { setOpen(false) }, [pathname])
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={clsx('flex flex-1 flex-col items-center gap-1 pb-1 pt-1.5 text-[11px] font-semibold transition', here ? 'text-acc-fg' : 'text-t3 hover:text-t1')}
      >
        <span className={clsx('flex h-8 w-12 items-center justify-center rounded-full transition', here && 'bg-acc/20')}>
          {here ? <here.icon size={19} aria-hidden="true" /> : <Ellipsis size={19} aria-hidden="true" />}
        </span>
        <span className="tracking-tight">{here ? (here.shortLabel ?? here.label) : 'Más'}</span>
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="Más">
          <ul className="stagger space-y-2">
            {items.map(({ to, label, hint, icon: Icon }) => {
              const active = pathname.startsWith(to)
              return (
                <li key={to}>
                  <button
                    type="button"
                    onClick={() => { setOpen(false); navigate(to) }}
                    aria-current={active ? 'page' : undefined}
                    className={clsx('lift flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition', active ? 'border-acc bg-acc/10' : 'border-line bg-s1')}
                  >
                    <span className={clsx('flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl', active ? 'bg-acc text-on' : 'bg-acc/10 text-acc-fg')}><Icon size={19} aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-t1">{label}</span>
                      {hint && <span className="block text-xs text-t3">{hint}</span>}
                    </span>
                    <ChevronRight size={16} className="flex-shrink-0 text-t3" aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        </Modal>
      )}
    </>
  )
}

export default function Layout() {
  // "Ocultar saldos": every amount is written masked while it is on; the screen is drawn again when it changes
  const hideBalances = usePrivacyStore((st) => st.hideBalances)
  setMoneyMasked(hideBalances)
  const { isAdmin } = useAuth()
  // due automatic debits are saved as soon as the person is in the app, whichever screen they land on
  useAutoDebits()
  // what the person shares with their family stays readable by exactly the right people
  useFamilySync()
  // a theme chosen on another device follows the person here
  useThemeSync()
  const { pathname } = useLocation()
  const wideScreen = ['/', '/dinero', '/hogar', '/notificaciones', '/pendientes', '/perfil', '/finanzas', '/reportes', '/recordatorios'].includes(pathname)
  const here = BASE_NAV.find((i) => i.to === pathname)
  const title = here?.shortLabel ?? here?.label ?? TITLES[pathname] ?? 'Gastos Hogar'
  // where the sliding pill sits: measured from the active link, again when the bar changes size
  const navRef = useRef<HTMLElement>(null)
  const [pill, setPill] = useState({ x: 0, w: 0 })
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const place = () => {
      const a = nav.querySelector<HTMLElement>('a[aria-current="page"]')
      setPill(a ? { x: a.offsetLeft, w: a.offsetWidth } : { x: 0, w: 0 })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(nav)
    return () => ro.disconnect()
  }, [pathname])

  return (
    <ToastProvider>
    <ConfirmProvider>
    <NotificationsProvider>
      <PendingMovementsPrompt />
      <div className="h-dvh bg-canvas text-t1 flex flex-col overflow-hidden">

        {/* Desktop: one top bar. The places of the app as pills, and "Registrar" always in reach (shortcut N). */}
        <header className="relative z-30 hidden h-16 flex-shrink-0 items-center gap-3 border-b border-line/70 bg-canvas/85 px-4 backdrop-blur-xl md:flex lg:gap-5 lg:px-6">
          <NavLink to="/" className="flex flex-shrink-0 items-center gap-2.5 rounded-xl" aria-label="Gastos Hogar, inicio">
            <AppLogo className="h-9 w-9" />
            <span className="hidden font-display text-[15px] font-bold tracking-tight text-t1 xl:block">Gastos Hogar</span>
          </NavLink>
          <nav ref={navRef} aria-label="Secciones" className="relative flex min-w-0 items-center gap-1 rounded-full border border-line/70 bg-s1/70 p-1">
            {/* the active pill, sliding from the section you left to the one you opened */}
            <span aria-hidden="true" className="nav-indicator pointer-events-none absolute left-0 top-1 bottom-1 rounded-full bg-acc shadow-[0_6px_16px_-6px_rgb(124_58_237/0.8)]"
              style={{ transform: `translateX(${pill.x}px)`, width: pill.w, opacity: pill.w ? 1 : 0 }} />
            {[...BASE_NAV, ...(isAdmin ? [ADMIN_NAV] : [])].map(({ to, label, shortLabel, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={label}
                className={({ isActive }) => clsx(
                  'relative z-10 flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold transition-colors duration-300',
                  isActive ? 'text-on' : 'text-t2 hover:bg-white/[0.06] hover:text-t1',
                )}
              >
                <Icon size={17} aria-hidden="true" />
                <span className="hidden lg:inline">{shortLabel ?? label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="flex-1" />
          <RegisterButton />
          <div className="flex flex-shrink-0 items-center gap-1 text-t2">
            <BalanceVisibilityToggle variant="mobile" />
            <PendingMovementsLink variant="sidebar" tipPlacement="top" />
            <NotificationBell variant="sidebar" tipPlacement="top" />
            <span className="ml-1"><ProfileMenu /></span>
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* soft glows behind the content */}
          <LivingBackground />

          {/* Phone top bar */}
          <header className="md:hidden sticky top-0 z-30 flex flex-shrink-0 items-center justify-between border-b border-line/70 bg-canvas/85 px-4 py-2.5 backdrop-blur-xl">
            <div className="flex min-w-0 items-center gap-2.5">
              <AppLogo className="h-8 w-8 flex-shrink-0" />
              <span className="min-w-0 truncate font-display text-base font-bold tracking-tight text-t1">{title}</span>
            </div>
            <div className="flex flex-shrink-0 items-center gap-1.5 text-t2">
              <BalanceVisibilityToggle variant="mobile" />
              <PendingMovementsLink />
              <NotificationBell variant="mobile" />
              <ProfileMenu />
            </div>
          </header>

          {/* Main content viewport */}
          <main className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div key={pathname} className={clsx(
              'route-in min-h-full lg:h-full w-full mx-auto px-3 py-3 pb-28 md:px-4 md:py-5 md:pb-6',
              // the screens with two panes use the full width
              wideScreen ? 'max-w-none' : 'max-w-[1400px]',
            )}>
              <Outlet key={hideBalances ? 'masked' : 'clear'} />
            </div>
          </main>

          {/* Phone bottom bar: four places and the "+" to register in the middle */}
          <nav aria-label="Secciones" className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-line/70 bg-canvas/90 backdrop-blur-xl safe-area-bottom">
            <div className="mx-auto flex max-w-md py-1">
              {BASE_NAV.filter((item) => !item.more).map(({ to, label, shortLabel, icon: Icon, end }, index) => (
                <Fragment key={to}>
                  {index === 2 && <QuickActionButton />}
                  <NavLink
                    to={to}
                    end={end}
                    className={({ isActive }) => clsx(
                      'flex flex-1 flex-col items-center gap-1 pb-1 pt-1.5 text-[11px] font-semibold transition',
                      isActive ? 'text-acc-fg' : 'text-t3 hover:text-t1',
                    )}
                  >
                    {({ isActive }) => (
                      <>
                        <span className={clsx('flex h-8 w-12 items-center justify-center rounded-full transition', isActive && 'bg-acc/20')}>
                          <Icon size={19} aria-hidden="true" />
                        </span>
                        <span className="tracking-tight">{shortLabel ?? label}</span>
                      </>
                    )}
                  </NavLink>
                </Fragment>
              ))}
              <MoreButton isAdmin={isAdmin} />
            </div>
          </nav>
        </div>
      </div>
    </NotificationsProvider>
    </ConfirmProvider>
    </ToastProvider>
  )
}
