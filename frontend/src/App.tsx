import { Routes, Route, Navigate } from 'react-router-dom'
import { useCurrentPlan } from './lib/PlanContext'
import UploadPage from './pages/UploadPage'
import PlanPage from './pages/PlanPage'
import PlansPage from './pages/PlansPage'
import ProtectedRoute from './components/ProtectedRoute'
import AccountSettings from './pages/AccountSettings'
import AuthCallback from './pages/AuthCallback'
import HelpPage from './pages/HelpPage'
import NotFoundPage from './pages/NotFoundPage'
import { AUTH_CALLBACK_PATH } from './lib/authRedirect'

export default function App() {
  // The current plan and its actions (see PlanContext.tsx). loadPlan puts a
  // freshly imported or opened plan on the board; editPlan replaces it after a
  // change; markSaved records a successful save.
  const { plan, savedPlanId, loadPlan, editPlan, markSaved } = useCurrentPlan()

  return (
    <Routes>
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <UploadPage onPlanLoaded={(p) => loadPlan(p)} />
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
                onPlanChange={editPlan}
                savedPlanId={savedPlanId}
                onSaved={markSaved}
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
            <PlansPage onPlanLoaded={loadPlan} />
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
      {/* "*" matches any address no route above claims, e.g. a mistyped
          /app/acount. Without it the page would render nothing at all. */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
