import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { UserPhoto } from '@/components/ui/UserPhoto'
import { LayoutDashboard, CircleDollarSign, UsersRound, Wallet, User, LogOut, ShieldCheck, Inbox, Bell, ChartPie } from 'lucide-react'
import { clsx } from 'clsx'
import { Fragment, useRef, useState, useEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { useSession } from '@/hooks/useSession'
import { useDisplayName } from '@/hooks/useDisplayName'
import { useIsMobile } from '@/hooks/useIsMobile'
import { Modal } from '@/components/ui/Modal'
import { logout } from '@/lib/auth'
import { ToastProvider } from '@/components/ui/Toast'
import { AppLogo } from '@/components/ui/AppLogo'
import { SideTip } from '@/components/ui/SideTip'
import { SessionClock, SESSION_STATES, sessionStateOf } from '@/components/layout/SessionClock'
import { ConfirmProvider } from '@/components/ui/ConfirmDialog'
import { NotificationsProvider } from '@/hooks/useNotifications'
import { useAutoDebits } from '@/hooks/useAutoDebits'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { PendingMovementsPrompt } from '@/components/pending/PendingMovementsPrompt'
import { PendingMovementsLink } from '@/components/pending/PendingMovementsLink'
import { SidebarDragGhost, SidebarMainNav, SidebarTray } from '@/components/layout/SidebarNav'
import { PanelCollapseToggle } from '@/components/ui/PanelCollapseToggle'
import { BalanceVisibilityToggle } from '@/components/ui/BalanceVisibilityToggle'
import { useFamilySync } from '@/hooks/useFamily'
import { QuickActionButton } from '@/components/layout/QuickActions'
import { LivingBackground } from '@/components/layout/LivingBackground'

interface NavItemDef {
  to: string
  label: string
  /** Shorter name for the narrow mobile bar. */
  shortLabel?: string
  icon: any
  end?: boolean
  /** Only in the desktop sidebar: the phone bar is already full (it has its own shortcut in the header). */
  desktopOnly?: boolean
  /** On desktop it is not in the sidebar list: it sits in the tray menu (the arrow in the footer). The phone bar keeps it. */
  inTray?: boolean
  accent: string
  glow: string
  gradient: string
}

const BASE_NAV: NavItemDef[] = [
  {
    to: '/',
    label: 'Inicio',
    icon: LayoutDashboard,
    end: true,
    accent: '#0ea5e9',
    glow: 'rgba(14, 165, 233, 0.5)',
    gradient: 'linear-gradient(145deg, rgba(14, 165, 233, 0.20), rgba(20, 24, 48, 0.10))',
  },
  {
    to: '/dinero',
    label: 'Mi dinero',
    icon: CircleDollarSign,
    accent: '#8b5cf6',
    glow: 'rgba(139, 92, 246, 0.5)',
    gradient: 'linear-gradient(145deg, rgba(139, 92, 246, 0.20), rgba(20, 24, 48, 0.10))',
  },
  {
    to: '/hogar',
    label: 'Cuentas compartidas',
    shortLabel: 'Cuentas',
    icon: UsersRound,
    accent: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.5)',
    gradient: 'linear-gradient(145deg, rgba(56, 189, 248, 0.20), rgba(20, 24, 48, 0.10))',
  },
  {
    to: '/reportes',
    label: 'Reportes',
    icon: ChartPie,
    // the phone bar is full: on a phone it is in the profile menu
    desktopOnly: true,
    accent: '#f97316',
    glow: 'rgba(249, 115, 22, 0.5)',
    gradient: 'linear-gradient(145deg, rgba(249, 115, 22, 0.18), rgba(20, 24, 48, 0.10))',
  },
  {
    to: '/finanzas',
    label: 'Finanzas',
    icon: Wallet,
    inTray: true,
    accent: '#22c55e',
    glow: 'rgba(34, 197, 94, 0.5)',
    gradient: 'linear-gradient(145deg, rgba(34, 197, 94, 0.18), rgba(20, 24, 48, 0.10))',
  },
  {
    to: '/notificaciones',
    label: 'Notificaciones',
    icon: Bell,
    desktopOnly: true,
    accent: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.45)',
    gradient: 'linear-gradient(145deg, rgba(244, 63, 94, 0.18), rgba(20, 24, 48, 0.10))',
  },
  {
    to: '/pendientes',
    label: 'Pendientes por confirmar',
    shortLabel: 'Pendientes',
    icon: Inbox,
    desktopOnly: true,
    accent: '#eab308',
    glow: 'rgba(234, 179, 8, 0.5)',
    gradient: 'linear-gradient(145deg, rgba(234, 179, 8, 0.18), rgba(20, 24, 48, 0.10))',
  },
]


function SessionTimer({ collapsed = false, onlyWhenLow = false }: { collapsed?: boolean; onlyWhenLow?: boolean }) {
  const { formatted, remaining } = useSession()
  const state = sessionStateOf(remaining)
  const { color, label } = SESSION_STATES[state]

  // the phone header is small: the countdown shows only when the session is about to end
  if (onlyWhenLow && remaining > 5 * 60 * 1000) return null

  if (collapsed) {
    return (
      <SideTip label={`${label} · ${formatted} restantes`}>
        <div className="flex justify-center" role="timer" aria-label={`${label}: ${formatted} restantes`}>
          <SessionClock remaining={remaining} size={29} />
        </div>
      </SideTip>
    )
  }

  return (
    <div
      role="timer"
      aria-label={`${label}: ${formatted} restantes`}
      className="flex items-center gap-1.5 text-xs font-mono font-semibold pl-1 pr-2.5 py-0.5 notch-sm border transition-colors"
      style={{ color, borderColor: color + '55', backgroundColor: color + '18' }}
    >
      <SessionClock remaining={remaining} size={22} />
      <span>{formatted}</span>
    </div>
  )
}

function ProfileMenu({ variant, collapsed = false }: { variant: 'sidebar' | 'mobile'; collapsed?: boolean }) {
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
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open, isMobile])

  const avatar = <UserPhoto name={displayName} photoURL={user?.photoURL} sizeClass="w-8 h-8" />

  const menuItems = (
    <>
      {isAdmin && (
        <button
          onClick={() => { setOpen(false); navigate('/usuarios') }}
          className="w-full flex items-center gap-3 px-3.5 py-3 text-sm font-semibold text-purple-400 hover:bg-white/5 transition rounded-xl"
        >
          <ShieldCheck size={16} className="text-purple-400" /> Panel Usuarios
        </button>
      )}
      <button
        onClick={() => { setOpen(false); navigate('/reportes') }}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-sm font-medium text-[#c7ccd1] hover:bg-white/5 transition rounded-xl"
      >
        <ChartPie size={16} className="text-orange-300" /> Reportes
      </button>
      <button
        onClick={() => { setOpen(false); navigate('/perfil') }}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-sm font-medium text-[#c7ccd1] hover:bg-white/5 transition rounded-xl"
      >
        <User size={16} className="text-[#cfd9e0]" /> Mi Perfil
      </button>
      <button
        onClick={() => { setOpen(false); logout() }}
        className="w-full flex items-center gap-3 px-3.5 py-3 text-sm font-medium text-red-400 hover:bg-red-500/10 transition rounded-xl"
      >
        <LogOut size={16} /> Cerrar sesión
      </button>
    </>
  )
  const sheet = open && isMobile && (
    <Modal open onClose={() => setOpen(false)} title={displayName}>
      <p className="text-xs text-[#cfd9e0] -mt-2 truncate">{user?.email}</p>
      <div className="space-y-1">{menuItems}</div>
    </Modal>
  )

  const dropdown = open && !isMobile && (
    <div className={clsx(
      'absolute w-52 bg-[#181c36] border border-brand-500/25 rounded-2xl shadow-2xl py-1.5 z-50 scale-in backdrop-blur-md',
      variant === 'sidebar' ? 'bottom-0 left-full ml-5' : 'right-0 mt-2',
    )}>
      <div className="px-3.5 py-2 border-b border-white/10 mb-1">
        <p className="text-xs font-bold text-[#f3f5f6] truncate">{displayName}</p>
        <p className="text-[10px] text-[#cfd9e0] truncate mt-0.5">{user?.email}</p>
      </div>
      {isAdmin && (
        <button
          onClick={() => { setOpen(false); navigate('/usuarios') }}
          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-purple-400 hover:text-purple-300 hover:bg-white/5 transition"
        >
          <ShieldCheck size={14} className="text-purple-400" /> Panel Usuarios
        </button>
      )}
      <button
        onClick={() => { setOpen(false); navigate('/perfil') }}
        className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#c7ccd1] hover:text-[#f3f5f6] hover:bg-white/5 transition"
      >
        <User size={14} className="text-[#cfd9e0]" /> Mi Perfil
      </button>
      <button
        onClick={() => { setOpen(false); logout() }}
        className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-red-400 hover:text-red-300 hover:bg-red-500/10 transition"
      >
        <LogOut size={14} /> Cerrar sesión
      </button>
    </div>
  )


  if (variant === 'sidebar') {
    return (
      <div className="relative" ref={ref}>
        <SideTip label={open ? '' : displayName}>
        <button
          onClick={() => setOpen(v => !v)}
          aria-label={displayName}
          aria-haspopup="menu"
          aria-expanded={open}
          className={clsx(
            'w-full flex items-center gap-2.5 rounded-xl hover:bg-white/5 transition p-1.5',
            collapsed ? 'justify-center' : '',
          )}
        >
          {avatar}
          {!collapsed && (
            <span className="flex-1 min-w-0 text-left">
              <p className="text-xs font-semibold text-[#f3f5f6] truncate">{displayName}</p>
              <p className="text-[10px] text-[#cfd9e0] truncate">{user?.email}</p>
            </span>
          )}
        </button>
        </SideTip>
        {dropdown}
        {sheet}
      </div>
    )
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-2 rounded-full hover:ring-2 hover:ring-brand-400/50 transition p-0.5"
        title="Mi perfil"
      >
        {avatar}
      </button>
      {dropdown}
      {sheet}
    </div>
  )
}

export default function Layout() {
  const { isAdmin } = useAuth()
  // due automatic debits are saved as soon as the person is in the app, whichever screen they land on
  useAutoDebits()
  // what the person shares with their family stays readable by exactly the right people
  useFamilySync()
  const { pathname } = useLocation()
  const wideScreen = ['/', '/dinero', '/hogar', '/notificaciones', '/pendientes', '/perfil', '/finanzas', '/reportes'].includes(pathname)
  // The sidebar is icons only: sections are named by their tooltips, and it never expands
  const collapsed = true

  const navItems: NavItemDef[] = [
    ...BASE_NAV,
    ...(isAdmin ? [{
      to: '/usuarios',
      label: 'Usuarios',
      icon: ShieldCheck,
      accent: '#1fb4e2',
      glow: 'rgba(31, 180, 226, 0.45)',
      gradient: 'linear-gradient(145deg, rgba(31, 180, 226, 0.14), rgba(4, 27, 34, 0.05))',
    }] : []),
  ]

  return (
    <ToastProvider>
    <ConfirmProvider>
    <NotificationsProvider>
      <PendingMovementsPrompt />
      <div className="h-dvh bg-[#060913] text-[#f8fafc] flex overflow-hidden">

        {/* Desktop vertical sidebar (Frosted Glass) */}
        <aside className={clsx(
          'hidden md:flex md:flex-col flex-shrink-0 glass-panel border-r border-white/[0.12] transition-[width] duration-200 z-20',
          collapsed ? 'w-[68px]' : 'w-56',
        )}>
          {/* Top Logo */}
          <div className={clsx(
            'flex items-center flex-shrink-0 border-b border-white/[0.08]',
            collapsed ? 'justify-center py-4' : 'justify-between px-5 py-5',
          )}>
            <div className="flex items-center gap-2.5 min-w-0">
              <AppLogo className="w-9 h-9 flex-shrink-0" />
              {!collapsed && (
                <div>
                  <span className="font-bold text-[#f3f5f6] text-sm tracking-tight block">Gastos Hogar</span>
                  <span className="font-pixel text-[8px] text-brand-400 uppercase tracking-widest block">Finanzas</span>
                </div>
              )}
            </div>
          </div>

          {/* View controls: collapse the left pane / hide sensitive balances, wherever the screen has them */}
          <div className="flex w-full flex-col items-center justify-center gap-1.5 py-2.5 border-b border-white/[0.08] flex-shrink-0">
            <PanelCollapseToggle variant="sidebar" />
            <BalanceVisibilityToggle variant="sidebar" />
          </div>

          {/* Navigation Links */}
          <nav data-drop="main" className={clsx('flex-1 overflow-y-auto flex flex-col justify-center py-4 space-y-1.5', collapsed ? 'px-2' : 'px-3')}>
            {/* each person chooses what stays here and what goes to "Más accesos" (the arrow in the footer) */}
            <SidebarMainNav items={navItems} />
          </nav>

          {/* Footer with Session & Profile */}
          <div className={clsx('pb-4 pt-3 border-t border-white/[0.08] space-y-2.5 flex-shrink-0', collapsed ? 'px-2' : 'px-3.5')}>
            <SidebarTray items={navItems} />
            <SidebarDragGhost />
            <SessionTimer collapsed={collapsed} />
            <ProfileMenu variant="sidebar" collapsed={collapsed} />
          </div>
        </aside>

        {/* Right column: mobile header + routed content + mobile bottom nav */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden radial-glow relative">

          {/* Subtle executive BI background glow */}
          <LivingBackground />

          {/* Mobile top bar */}
          <header className="md:hidden glass-panel border-b border-white/[0.12] px-4 py-2.5 flex items-center justify-between sticky top-0 z-30 flex-shrink-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <AppLogo className="w-8 h-8 flex-shrink-0" />
              <span className="min-w-0 truncate font-bold text-[#f3f5f6] text-base tracking-tight">{navItems.find((i) => i.to === pathname)?.shortLabel ?? navItems.find((i) => i.to === pathname)?.label ?? (pathname === '/perfil' ? 'Perfil' : 'Gastos Hogar')}</span>
            </div>
            <div className="flex flex-shrink-0 items-center gap-2">
              <SessionTimer onlyWhenLow />
              <BalanceVisibilityToggle variant="mobile" />
              <PendingMovementsLink />
              <NotificationBell variant="mobile" />
              <ProfileMenu variant="mobile" />
            </div>
          </header>

          {/* Main content viewport */}
          <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative z-10">
            <div className={clsx(
              'min-h-full lg:h-full w-full mx-auto px-3 py-3 pb-28 md:px-4 md:py-5 md:pb-6 slide-up',
              // the home, fixed-expenses, expenses and household screens have two panes and uses the full width
              wideScreen ? 'max-w-none' : 'max-w-[1400px]',
            )}>
              <Outlet />
            </div>
          </main>

          {/* Mobile bottom nav */}
          <nav className="md:hidden fixed bottom-0 inset-x-0 glass-panel border-t border-white/[0.14] safe-area-bottom z-30">
            <div className="max-w-md mx-auto flex py-1">
              {navItems.filter((item) => !item.desktopOnly).map(({ to, label, shortLabel, icon: Icon, end, accent, glow, gradient }, index) => (
                <Fragment key={to}>
                {index === 2 && <QuickActionButton />}
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  style={{
                    '--nav-accent': accent,
                    '--nav-glow': glow,
                    '--nav-grad': gradient,
                  } as React.CSSProperties}
                  className={({ isActive }) =>
                    clsx(
                      'sidebar-nav-item is-mobile-nav flex-1 flex flex-col items-center pt-1.5 pb-1 gap-1 text-[10px] font-semibold transition-all',
                      isActive ? 'is-active text-brand-400' : 'text-[#cfd9e0] hover:text-[#f3f5f6]',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div className={clsx(
                        'icon-box p-1.5 transition-all flex items-center justify-center',
                        isActive ? 'notch-sm bg-brand-500/20 border border-brand-500/40 glow-brand-sm scale-110' : 'rounded-lg',
                      )}>
                        <Icon size={18} className="sidebar-icon" />
                      </div>
                      <span className="tracking-tight">{shortLabel ?? label}</span>
                    </>
                  )}
                </NavLink>
                </Fragment>
              ))}
            </div>
          </nav>
        </div>
      </div>
    </NotificationsProvider>
    </ConfirmProvider>
    </ToastProvider>
  )
}
