import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { router } from './router'
import { useAuthListener } from './hooks/useAuth'
import { AppTooltips } from './components/ui/AppTooltips'
import './index.css'

const queryClient = new QueryClient()

function AppRoot() {
  useAuthListener()
  return <RouterProvider router={router} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppRoot />
      <AppTooltips />
    </QueryClientProvider>
  </StrictMode>,
)
