import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import Layout from '@/components/layout/Layout'
import { AppLoader } from '@/components/ui/AppLoader'
import LoginPage from '@/pages/LoginPage'
import DashboardPage from '@/pages/DashboardPage'

/**
 * Inicio and the login come with the app; every other screen is its own file, so a phone downloads and parses far less
 * before showing anything. Once the app is open and idle, all of them are fetched in the background, so moving to a
 * screen does not wait for it either.
 */
const LOADERS = {
  money: () => import('@/pages/MoneyPage'),
  household: () => import('@/pages/HouseholdPage'),
  finances: () => import('@/pages/FinancesPage'),
  reminders: () => import('@/pages/RemindersPage'),
  pending: () => import('@/pages/PendingMovementsPage'),
  notifications: () => import('@/pages/NotificationsPage'),
  profile: () => import('@/pages/ProfilePage'),
  reports: () => import('@/pages/ReportsPage'),
  admin: () => import('@/pages/AdminUsersPage'),
}
const MoneyPage = lazy(LOADERS.money)
const HouseholdPage = lazy(LOADERS.household)
const FinancesPage = lazy(LOADERS.finances)
const RemindersPage = lazy(LOADERS.reminders)
const PendingMovementsPage = lazy(LOADERS.pending)
const NotificationsPage = lazy(LOADERS.notifications)
const ProfilePage = lazy(LOADERS.profile)
const ReportsPage = lazy(LOADERS.reports)
const AdminUsersPage = lazy(LOADERS.admin)

// The seeding tool holds personal data (e-mails, account numbers, the original Excel): it exists only in development.
// `import.meta.env.DEV` is false in a production build, so this branch, the page and its data never reach the bundle.
const SeedPage = import.meta.env.DEV ? lazy(() => import('@/pages/SeedPage')) : null

let prefetched = false
/**
 * Fetches every screen once the first one has settled: done earlier, parsing them competed with that screen for the
 * phone's processor. The tabs first, one at a time; the heaviest (reports) last.
 */
function prefetchScreens() {
  if (prefetched) return
  prefetched = true
  const idle = () => new Promise<void>((res) => ('requestIdleCallback' in window ? (window as any).requestIdleCallback(() => res(), { timeout: 3000 }) : setTimeout(res, 300)))
  setTimeout(async () => {
    const { money, household, reminders, finances, pending, notifications, profile, reports, admin } = LOADERS
    for (const load of [money, household, reminders, finances, pending, notifications, profile, reports, admin]) {
      await idle()
      await load().catch(() => {})
    }
  }, 5000)
}

/** A screen that is its own file: while it arrives, the layout stays and its area shows the loader. */
const screen = (el: ReactNode) => <Suspense fallback={<AppLoader />}>{el}</Suspense>

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  useEffect(() => { if (user) prefetchScreens() }, [user])
  if (loading) return <AppLoader />
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { isAdmin, loading } = useAuth()
  if (loading) return null
  if (!isAdmin) return <Navigate to="/" replace />
  return <>{children}</>
}

function RedirectIfAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <AppLoader />
  if (user) return <Navigate to="/" replace />
  return <>{children}</>
}

/**
 * Fijos, Gastos adicionales and Ingresos became one screen (Mi dinero). Their old addresses still work, from
 * bookmarks, notifications and the Telegram bot: each opens Mi dinero on what it used to show.
 */
function ToMoney({ kind }: { kind?: 'additional' | 'income' }) {
  const { search } = useLocation()
  const old = new URLSearchParams(search)
  const next = new URLSearchParams()
  if (old.get('tab') === 'config') next.set('vista', 'config')
  if (kind) next.set('tipo', kind)
  const q = next.toString()
  return <Navigate to={`/dinero${q ? `?${q}` : ''}`} replace />
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <RedirectIfAuth><LoginPage /></RedirectIfAuth>,
  },
  {
    path: '/',
    element: <RequireAuth><Layout /></RequireAuth>,
    children: [
      { index: true,          element: <DashboardPage /> },
      { path: 'dinero',       element: screen(<MoneyPage />) },
      { path: 'gastos',       element: <ToMoney kind="additional" /> },
      { path: 'fijos',        element: <ToMoney /> },
      { path: 'hogar',        element: screen(<HouseholdPage />) },
      { path: 'finanzas',     element: screen(<FinancesPage />) },
      { path: 'recordatorios', element: screen(<RemindersPage />) },
      { path: 'ingresos',     element: <ToMoney kind="income" /> },
      ...(SeedPage ? [{ path: 'seed', element: <Suspense fallback={null}><SeedPage /></Suspense> }] : []),
      { path: 'reportes',      element: screen(<ReportsPage />) },
      { path: 'notificaciones', element: screen(<NotificationsPage />) },
      { path: 'pendientes',     element: screen(<PendingMovementsPage />) },
      { path: 'perfil',        element: screen(<ProfilePage />) },
      { path: 'usuarios',      element: <RequireAdmin>{screen(<AdminUsersPage />)}</RequireAdmin> },
    ],

  },
])
