import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { ShowPlan } from '@/types'

/**
 * What `useCurrentPlan()` hands to a component: the show being worked on and
 * the ways to change it.
 *
 * - `plan`: the show on the board, or null before one is imported or opened.
 * - `savedPlanId`: the plan's id in the organiser's account, e.g.
 *   "3f2c9a1e-…", or null if this plan has never been saved.
 * - `hasUnsavedChanges`: true once the organiser has moved a class or changed
 *   a timing since the plan was imported, opened or last saved.
 * - `loadPlan(plan, savedId?)`: put a freshly imported or opened plan on the
 *   board. It starts with no unsaved changes.
 * - `editPlan(plan)`: replace the plan with an edited copy, e.g. after a move.
 * - `markSaved(id, savedPlan)`: record a successful save of `savedPlan` under
 *   `id`. Pass the exact plan object that was sent, so an edit made while the
 *   save was in flight still counts as unsaved.
 */
interface PlanContextValue {
  plan: ShowPlan | null
  savedPlanId: string | null
  hasUnsavedChanges: boolean
  loadPlan: (plan: ShowPlan, savedId?: string | null) => void
  editPlan: (plan: ShowPlan) => void
  markSaved: (id: string, savedPlan: ShowPlan) => void
}

const PlanContext = createContext<PlanContextValue | null>(null)

// The sessionStorage key the current plan is kept under. sessionStorage is the
// browser's per-tab scratch space: it survives a reload of the tab but is
// cleared when the tab is closed, and other tabs cannot see it. That matches
// "the plan I'm working on in this tab". Example stored value:
// {"plan": {...the ShowPlan...}, "savedPlanId": null, "unsaved": true}
const STORAGE_KEY = 'ring-planner:current-plan'

/** The shape written to sessionStorage under STORAGE_KEY. */
interface StoredPlan {
  plan: ShowPlan
  savedPlanId: string | null
  // Whether the plan had unsaved changes when it was stored, so the
  // leave-page warning keeps working after a reload.
  unsaved: boolean
}

/**
 * Reads the plan this tab was working on before a reload, or null if there is
 * none. Every storage call is wrapped in try/catch because the browser can
 * refuse storage outright (some private-browsing modes, or blocked site data),
 * and a stored value from an older version of the app may not parse; in both
 * cases the app simply starts without a plan, as it did before.
 */
function readStoredPlan(): StoredPlan | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const stored = JSON.parse(raw) as StoredPlan
    // A minimal sanity check: a plan without its list of days would crash
    // the board, so it is treated as no plan at all.
    return Array.isArray(stored?.plan?.dayPlans) ? stored : null
  } catch {
    return null
  }
}

/**
 * Holds the current show plan for the whole app, so the upload page, the
 * board and the saved-plans list all see the same one.
 *
 * Losing work on a reload is the failure this guards against: the plan is
 * copied to sessionStorage after every change and read back when the app
 * starts, so reloading /plan brings the organiser back to the same board. And
 * while there are unsaved changes, closing or leaving the tab asks the browser
 * to confirm first.
 *
 * "Unsaved" is worked out by comparing objects rather than with a flag:
 * `cleanPlan` is the exact plan object as it was last loaded or saved. Every
 * edit makes a new plan object (React state is never changed in place), so
 * `plan !== cleanPlan` means something has changed since.
 */
export function PlanProvider({ children }: { children: ReactNode }) {
  // useState(() => …) runs the function once, on the first render only, so
  // storage is read once rather than on every render.
  const [initial] = useState(readStoredPlan)
  const [plan, setPlan] = useState<ShowPlan | null>(initial?.plan ?? null)
  const [savedPlanId, setSavedPlanId] = useState<string | null>(initial?.savedPlanId ?? null)
  const [cleanPlan, setCleanPlan] = useState<ShowPlan | null>(
    initial && !initial.unsaved ? initial.plan : null,
  )

  const hasUnsavedChanges = plan !== null && plan !== cleanPlan

  const loadPlan = (next: ShowPlan, savedId: string | null = null) => {
    setPlan(next)
    setSavedPlanId(savedId)
    setCleanPlan(next)
  }

  const editPlan = (next: ShowPlan) => setPlan(next)

  const markSaved = (id: string, savedPlan: ShowPlan) => {
    setSavedPlanId(id)
    setCleanPlan(savedPlan)
  }

  // Copy the plan to sessionStorage whenever it, its id or its saved state
  // changes. A full plan is roughly 100–300 KB of JSON, well inside the
  // browser's ~5 MB allowance; if storage is full or blocked the write is
  // skipped and only the reload safety net is lost.
  useEffect(() => {
    try {
      if (plan) {
        const stored: StoredPlan = { plan, savedPlanId, unsaved: hasUnsavedChanges }
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      } else {
        sessionStorage.removeItem(STORAGE_KEY)
      }
    } catch {
      // Storage unavailable: carry on without it.
    }
  }, [plan, savedPlanId, hasUnsavedChanges])

  // "beforeunload" fires when the tab is about to close, reload or go to
  // another site. Calling preventDefault() makes the browser show its own
  // "Leave site? Changes you made may not be saved." dialog; browsers do not
  // let pages write their own wording there. The listener is only attached
  // while there is something to lose, and removed again by the function
  // returned from the effect (React's clean-up step).
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedChanges])

  return (
    <PlanContext.Provider value={{ plan, savedPlanId, hasUnsavedChanges, loadPlan, editPlan, markSaved }}>
      {children}
    </PlanContext.Provider>
  )
}

/**
 * Gives a component the current plan and its actions (see PlanContextValue).
 * Throws if used outside PlanProvider, which would be a wiring mistake in
 * main.tsx rather than something a user can cause.
 */
export function useCurrentPlan() {
  const ctx = useContext(PlanContext)
  if (!ctx) throw new Error('useCurrentPlan must be used within a PlanProvider')
  return ctx
}
