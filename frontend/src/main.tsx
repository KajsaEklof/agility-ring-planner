import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/lib/AuthContext'
import { PlanProvider } from '@/lib/PlanContext'
import AppShell from '@/components/AppShell'
import './index.css'
import App from './App.tsx'

const queryClient = new QueryClient()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/app">
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <PlanProvider>
            <TooltipProvider>
              <AppShell>
                <App />
              </AppShell>
              <Toaster position="bottom-right" richColors />
            </TooltipProvider>
          </PlanProvider>
        </AuthProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </StrictMode>,
)
