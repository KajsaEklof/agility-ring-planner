import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '@/lib/AuthContext'

// SessionReady blocks rendering until AuthProvider has either restored an
// existing session or completed signInAnonymously(). It never redirects —
// all routes are accessible once a session (real or anonymous) exists.
// Pass requireRealAccount to additionally block anonymous users.
export default function ProtectedRoute({
  children,
  requireRealAccount = false,
}: {
  children: ReactNode
  requireRealAccount?: boolean
}) {
  const { loading, user } = useAuth()
  if (loading) return null
  if (requireRealAccount && (!user || user.is_anonymous)) {
    return <Navigate to="/" replace />
  }
  return <>{children}</>
}
