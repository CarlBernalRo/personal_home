import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import Layout from '@/components/layout/Layout'
import { AppLoader } from '@/components/ui/AppLoader'
import LoginPage from '@/pages/LoginPage'
import DashboardPage from '@/pages/DashboardPage'
import MoneyPage from '@/pages/MoneyPage'
import HouseholdPage from '@/pages/HouseholdPage'
import FinancesPage from '@/pages/FinancesPage'
import ProfilePage from '@/pages/ProfilePage'
import AdminUsersPage from '@/pages/AdminUsersPage'
import NotificationsPage from '@/pages/NotificationsPage'
import PendingMovementsPage from '@/pages/PendingMovementsPage'
import RemindersPage from '@/pages/RemindersPage'

// The seeding tool holds personal data (e-mails, account numbers, the original Excel): it exists only in development.
// `import.meta.env.DEV` is false in a production build, so this branch, the page and its data never reach the bundle.
// Reports carry the charting code of several analyses: loaded only when the screen is opened
const ReportsPage = lazy(() => import('@/pages/ReportsPage'))
const SeedPage = import.meta.env.DEV ? lazy(() => import('@/pages/SeedPage')) : null

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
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
      { path: 'dinero',       element: <MoneyPage /> },
      { path: 'gastos',       element: <ToMoney kind="additional" /> },
      { path: 'fijos',        element: <ToMoney /> },
      { path: 'hogar',        element: <HouseholdPage /> },
      { path: 'finanzas',     element: <FinancesPage /> },
      { path: 'recordatorios', element: <RemindersPage /> },
      { path: 'ingresos',     element: <ToMoney kind="income" /> },
      ...(SeedPage ? [{ path: 'seed', element: <Suspense fallback={null}><SeedPage /></Suspense> }] : []),
      { path: 'reportes',      element: <Suspense fallback={<AppLoader />}><ReportsPage /></Suspense> },
      { path: 'notificaciones', element: <NotificationsPage /> },
      { path: 'pendientes',     element: <PendingMovementsPage /> },
      { path: 'perfil',        element: <ProfilePage /> },
      { path: 'usuarios',      element: <RequireAdmin><AdminUsersPage /></RequireAdmin> },
    ],

  },
])
