import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/lib/AuthContext'
import { PlanProvider } from '@/lib/PlanContext'
import NavBar from '@/components/NavBar'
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
              <div className="flex flex-col h-screen overflow-hidden">
                <NavBar />
                <main className="flex-1 overflow-y-auto">
                  <App />
                </main>
                <footer className="border-t p-8 text-center text-[0.85rem] text-muted-foreground">
                  &copy; 2026 All rights reserved. Built for agility show organisers.
                </footer>
              </div>
              <Toaster position="bottom-right" richColors />
            </TooltipProvider>
          </PlanProvider>
        </AuthProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </StrictMode>,
)
