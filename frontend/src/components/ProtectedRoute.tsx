import type { ReactNode } from 'react'
import { useAuth } from '@/lib/AuthContext'

// SessionReady blocks rendering until AuthProvider has either restored an
// existing session or completed signInAnonymously(). It never redirects —
// all routes are accessible once a session (real or anonymous) exists.
export default function ProtectedRoute({ children }: { children: ReactNode }) {
  const { loading } = useAuth()
  if (loading) return null
  return <>{children}</>
}
