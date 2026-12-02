import { createContext, useContext, useEffect, useReducer, useState, type ReactNode } from 'react'
import type { DayPlan, ShowPlan } from '@/types'
import { EMPTY_HISTORY, planReducer, type DayHistory, type EditDescription } from './history'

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
 * - `editPlan(plan)`: replace the plan with an edited copy for a change that
 *   isn't a board edit, such as new timing settings. Not recorded in history.
 * - `editDay(dayIndex, day, description)`: put an edited day on the board and
 *   record it in that day's history, e.g. after a class move. `dayIndex` is 0
 *   for the show's first day; `description` is how the History list names the
 *   edit (see EditDescription in history.ts).
 * - `historyFor(date)`: a day's edit history (see DayHistory in history.ts),
 *   looked up by the day's date string, e.g. "Saturday 12 September 2026".
 * - `goToHistory(dayIndex, position)`: move that day's history cursor, which
 *   undoes or redoes edits. Undo is `applied - 1`, Redo is `applied + 1`.
 * - `markSaved(id, savedPlan)`: record a successful save of `savedPlan` under
 *   `id`. Pass the exact plan object that was sent, so an edit made while the
 *   save was in flight still counts as unsaved.
 * - `forgetSavedPlan(id)`: say that the saved plan with this id no longer
 *   exists in the account, e.g. after it was deleted under Saved Plans. If it
 *   is the plan on the board, the board keeps it but treats it as never
 *   saved: the next Save creates a new saved plan, and leaving the tab warns.
 */
interface PlanContextValue {
  plan: ShowPlan | null
  savedPlanId: string | null
  hasUnsavedChanges: boolean
  loadPlan: (plan: ShowPlan, savedId?: string | null) => void
  editPlan: (plan: ShowPlan) => void
  editDay: (dayIndex: number, day: DayPlan, description: EditDescription) => void
  historyFor: (date: string) => DayHistory
  goToHistory: (dayIndex: number, position: number) => void
  markSaved: (id: string, savedPlan: ShowPlan) => void
  forgetSavedPlan: (id: string) => void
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
 *
 * Each day's edit history is kept here too, beside the plan, rather than in
 * the day's board: the board is removed from the page whenever another day's
 * tab is selected, and its history must outlive that. The history is memory
 * only and not written to sessionStorage, so a reload brings back the plan
 * with empty history (docs/adr/0007-board-edit-history.md).
 */
export function PlanProvider({ children }: { children: ReactNode }) {
  // useState(() => …) runs the function once, on the first render only, so
  // storage is read once rather than on every render.
  const [initial] = useState(readStoredPlan)
  // The plan and its per-day histories change together, so they are one
  // value managed by `planReducer` (history.ts). `useReducer` returns the
  // current value and `dispatch`, which takes a PlanAction such as
  // { type: 'goTo', dayIndex: 0, position: 2 } and runs it through the reducer.
  const [{ plan, histories }, dispatch] = useReducer(planReducer, {
    plan: initial?.plan ?? null,
    histories: {},
  })
  const [savedPlanId, setSavedPlanId] = useState<string | null>(initial?.savedPlanId ?? null)
  const [cleanPlan, setCleanPlan] = useState<ShowPlan | null>(
    initial && !initial.unsaved ? initial.plan : null,
  )

  const hasUnsavedChanges = plan !== null && plan !== cleanPlan

  const loadPlan = (next: ShowPlan, savedId: string | null = null) => {
    dispatch({ type: 'load', plan: next })
    setSavedPlanId(savedId)
    setCleanPlan(next)
  }

  const editPlan = (next: ShowPlan) => dispatch({ type: 'replace', plan: next })

  const editDay = (dayIndex: number, day: DayPlan, description: EditDescription) =>
    dispatch({ type: 'editDay', dayIndex, day, description })

  const historyFor = (date: string) => histories[date] ?? EMPTY_HISTORY

  const goToHistory = (dayIndex: number, position: number) =>
    dispatch({ type: 'goTo', dayIndex, position })

  const markSaved = (id: string, savedPlan: ShowPlan) => {
    setSavedPlanId(id)
    setCleanPlan(savedPlan)
  }

  const forgetSavedPlan = (id: string) => {
    if (id !== savedPlanId) return
    setSavedPlanId(null)
    // No clean copy any more: whatever is on the board exists nowhere else,
    // so it counts as unsaved (see hasUnsavedChanges above).
    setCleanPlan(null)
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
    <PlanContext.Provider value={{
      plan, savedPlanId, hasUnsavedChanges, loadPlan, editPlan, editDay, historyFor, goToHistory, markSaved,
      forgetSavedPlan,
    }}>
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
