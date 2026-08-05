import { Routes, Route, Navigate } from 'react-router-dom'
import type { ShowPlan } from './types'
import { useCurrentPlan } from './lib/PlanContext'
import UploadPage from './pages/UploadPage'
import PlanPage from './pages/PlanPage'
import PlansPage from './pages/PlansPage'
import ProtectedRoute from './components/ProtectedRoute'
import AccountSettings from './pages/AccountSettings'
import AuthCallback from './pages/AuthCallback'
import HelpPage from './pages/HelpPage'
import { AUTH_CALLBACK_PATH } from './lib/authRedirect'

export default function App() {
  const { plan, setPlan, savedPlanId, setSavedPlanId } = useCurrentPlan()

  const handlePlanLoaded = (p: ShowPlan, savedId?: string) => {
    setPlan(p)
    setSavedPlanId(savedId ?? null)
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <UploadPage onPlanLoaded={(p) => handlePlanLoaded(p)} />
          </ProtectedRoute>
        }
      />
      <Route
        path="/plan"
        element={
          <ProtectedRoute>
            {plan ? (
              <PlanPage
                plan={plan}
                onPlanChange={setPlan}
                savedPlanId={savedPlanId}
                onSaved={setSavedPlanId}
              />
            ) : (
              <Navigate to="/" replace />
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/plans"
        element={
          <ProtectedRoute>
            <PlansPage onPlanLoaded={handlePlanLoaded} />
          </ProtectedRoute>
        }
      />
      <Route path="/account-settings" element={<ProtectedRoute requireRealAccount><AccountSettings /></ProtectedRoute>} />
      {/* Not wrapped in ProtectedRoute: static contact info, and it should stay
          reachable for anyone who can't get a session. */}
      <Route path="/help" element={<HelpPage />} />
      {/* Not wrapped in ProtectedRoute: this route establishes the session, so
          it must render before one exists. */}
      <Route path={AUTH_CALLBACK_PATH} element={<AuthCallback />} />
    </Routes>
  )
}
