import { createContext, useContext, useState, type ReactNode } from 'react'
import type { ShowPlan } from '@/types'

interface PlanContextValue {
  plan: ShowPlan | null
  setPlan: (plan: ShowPlan | null) => void
  savedPlanId: string | null
  setSavedPlanId: (id: string | null) => void
}

const PlanContext = createContext<PlanContextValue | null>(null)

export function PlanProvider({ children }: { children: ReactNode }) {
  const [plan, setPlan] = useState<ShowPlan | null>(null)
  const [savedPlanId, setSavedPlanId] = useState<string | null>(null)

  return (
    <PlanContext.Provider value={{ plan, setPlan, savedPlanId, setSavedPlanId }}>
      {children}
    </PlanContext.Provider>
  )
}

export function useCurrentPlan() {
  const ctx = useContext(PlanContext)
  if (!ctx) throw new Error('useCurrentPlan must be used within a PlanProvider')
  return ctx
}
