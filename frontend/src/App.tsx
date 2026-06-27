import { Routes, Route } from 'react-router-dom'
import { useState } from 'react'
import type { ShowPlan } from './types'
import UploadPage from './pages/UploadPage'
import PlanPage from './pages/PlanPage'

export default function App() {
  const [plan, setPlan] = useState<ShowPlan | null>(null)

  return (
    <Routes>
      <Route path="/" element={<UploadPage onPlanLoaded={setPlan} />} />
      <Route
        path="/plan"
        element={plan ? <PlanPage plan={plan} onPlanChange={setPlan} /> : <UploadPage onPlanLoaded={setPlan} />}
      />
    </Routes>
  )
}
