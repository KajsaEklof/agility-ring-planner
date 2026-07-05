import { Routes, Route, Navigate } from 'react-router-dom'
import { useState } from 'react'
import type { ShowPlan } from './types'
import UploadPage from './pages/UploadPage'
import PlanPage from './pages/PlanPage'
import PlansPage from './pages/PlansPage'
import LoginPage from './pages/LoginPage'
import ProtectedRoute from './components/ProtectedRoute'

export default function App() {
  const [plan, setPlan] = useState<ShowPlan | null>(null)
  const [savedPlanId, setSavedPlanId] = useState<string | null>(null)

  const handlePlanLoaded = (p: ShowPlan, savedId?: string) => {
    setPlan(p)
    setSavedPlanId(savedId ?? null)
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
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
    </Routes>
  )
}
