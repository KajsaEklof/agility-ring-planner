import type { DayPlan, ShowPlan, TimingConfig } from '../types'
// The `.ts` endings let Node run this file directly for its tests
// (history.test.ts); Vite and TypeScript accept them too
// (`allowImportingTsExtensions` in tsconfig.app.json).
import { recalculateDayPlan } from './timing.ts'
import { classLabel } from './classLabel.ts'

/**
 * The edit history behind Undo, Redo and the History list on the board.
 * Design and the alternatives rejected: docs/adr/0007-board-edit-history.md.
 *
 * In short: each show day keeps its own list of edits plus a cursor saying
 * how many of them are currently applied. Undo moves the cursor back one,
 * Redo forward one, and choosing a line in the History list moves it straight
 * there. Each entry stores the whole day before and after its edit, so moving
 * the cursor just puts one of those stored days back on the board.
 *
 * Everything here is a pure function (no React, no browser): it takes values
 * and returns new values without changing its inputs, which is what React
 * state needs and what lets history.test.ts run it under plain Node.
 */

/**
 * The most edits kept per day. When a 51st is recorded the oldest is dropped,
 * so memory stays bounded however long the organiser works.
 */
export const HISTORY_LIMIT = 50

/**
 * How an edit is described in the History list and in the toast after an
 * undo or redo. Two parts so the list can show the subject in bold and the
 * change underneath.
 *
 * - `title`: what changed, e.g. "#12 Lge Agility G3–5" or "Ring 3 deleted".
 * - `detail` (optional, the `?` means it may be left out): how it changed,
 *   e.g. "Ring 1, position 3 to Ring 2, position 1".
 */
export interface EditDescription {
  title: string
  detail?: string
}

/**
 * One recorded edit: its description plus the day as it stood just before and
 * just after it. Storing whole days rather than "what moved where" means any
 * kind of edit (a move, a pin, a ring deletion) is undone exactly, with no
 * per-edit reverse logic. The days share unchanged rings and classes with each
 * other in memory, because edits copy only what they change.
 *
 * `timing` is the show's timing settings when the edit was made. If they have
 * changed since, a restored day has its clock times worked out again (see
 * `dayAtPosition`).
 */
export interface HistoryEntry extends EditDescription {
  before: DayPlan
  after: DayPlan
  timing: TimingConfig
}

/**
 * One day's history.
 *
 * - `entries`: the edits, oldest first. `readonly` means TypeScript stops any
 *   code changing the array in place; every change makes a new array.
 * - `applied`: how many entries, counted from the oldest, are on the board
 *   right now. With 5 entries and `applied` 3, the board shows the day after
 *   the third edit; the last two are undone and can be redone.
 */
export interface DayHistory {
  entries: readonly HistoryEntry[]
  applied: number
}

/** A day with nothing recorded yet. */
export const EMPTY_HISTORY: DayHistory = { entries: [], applied: 0 }

/**
 * Add an edit to a day's history and return the new history.
 *
 * Any undone entries (those after `applied`) are discarded first: once the
 * organiser makes a new edit after undoing, the old "future" no longer follows
 * from the board, so it can't be redone. If the list then exceeds
 * HISTORY_LIMIT, the oldest entries are dropped.
 *
 * Example: entries [A, B, C] with applied 2 (C undone), record D →
 * entries [A, B, D], applied 3.
 */
export function recordEdit(history: DayHistory, entry: HistoryEntry): DayHistory {
  const entries = [...history.entries.slice(0, history.applied), entry]
  const trimmed = entries.length > HISTORY_LIMIT ? entries.slice(entries.length - HISTORY_LIMIT) : entries
  return { entries: trimmed, applied: trimmed.length }
}

/**
 * The day the board should show if the cursor moves to `position`, or null if
 * `position` is out of range or already where the cursor is.
 *
 * - Moving back (position < applied): the day as it was *before* entry
 *   number `position` (counting from 0), i.e. with that edit and all later
 *   ones undone.
 * - Moving forward (position > applied): the day *after* entry
 *   `position - 1`, i.e. with every edit up to and including it redone.
 *
 * `timing` is the show's current timing settings. A stored day recorded under
 * the same settings object is returned as it is; otherwise its clock times
 * and clashes are worked out again, so an undo never brings back times from
 * old settings.
 */
export function dayAtPosition(history: DayHistory, position: number, timing: TimingConfig): DayPlan | null {
  if (position < 0 || position > history.entries.length || position === history.applied) return null
  const entry = position < history.applied ? history.entries[position] : history.entries[position - 1]
  const day = position < history.applied ? entry.before : entry.after
  return entry.timing === timing ? day : recalculateDayPlan(day, timing)
}

/**
 * Where a class sits on a day: in a ring (with its 0-based position in that
 * ring's running order) or in Unassigned. Null if the class isn't on the day.
 *
 * Example: { ringNumber: 2, ringName: "Ring 2", index: 0 } for the first class
 * in Ring 2; { ringNumber: null, ringName: null, index: 4 } for the fifth
 * card in Unassigned.
 */
export interface ClassLocation {
  ringNumber: number | null
  ringName: string | null
  index: number
}

/** Find a class on a day by its number. See ClassLocation for what comes back. */
export function locateClass(day: DayPlan, classNumber: number): ClassLocation | null {
  for (const ring of day.rings) {
    const index = (ring.slots ?? []).findIndex(s => s.class.number === classNumber)
    if (index !== -1) return { ringNumber: ring.number, ringName: ring.name, index }
  }
  const index = (day.unassigned ?? []).findIndex(c => c.number === classNumber)
  return index === -1 ? null : { ringNumber: null, ringName: null, index }
}

/**
 * Words for a location, positions counted from 1 as an organiser would:
 * "Ring 2, position 1" or "Unassigned". Unassigned has no running order, so
 * no position is given there.
 */
function locationText(loc: ClassLocation): string {
  return loc.ringName === null ? 'Unassigned' : `${loc.ringName}, position ${loc.index + 1}`
}

/**
 * Describe moving one class, by comparing where it was on `before` with where
 * it is on `after`.
 *
 * Output examples:
 * - { title: "#12 Lge Agility G3–5", detail: "Ring 1, position 3 to Ring 2, position 1" }
 * - within one ring: detail "Ring 1, position 3 to position 1"
 * - { title: "#7 Sml Jumping G1–2", detail: "Ring 4, position 2 to Unassigned" }
 */
export function describeClassMove(before: DayPlan, after: DayPlan, classNumber: number): EditDescription {
  const from = locateClass(before, classNumber)
  const to = locateClass(after, classNumber)
  const cls =
    before.rings.flatMap(r => (r.slots ?? []).map(s => s.class)).find(c => c.number === classNumber) ??
    (before.unassigned ?? []).find(c => c.number === classNumber)
  const title = cls ? classLabel(cls) : `#${classNumber}`
  if (!from || !to) return { title }

  const sameRing = from.ringNumber !== null && from.ringNumber === to.ringNumber
  const toText = sameRing ? `position ${to.index + 1}` : locationText(to)
  return { title, detail: `${locationText(from)} to ${toText}` }
}

// ---- the plan and its histories together -----------------------------------

/**
 * Everything PlanContext keeps about the plan on the board, in one value so a
 * single update can change the plan and its history together (two separate
 * React states could fall out of step).
 *
 * - `plan`: the show on the board, or null before one is opened.
 * - `histories`: one DayHistory per day, keyed by the day's date string,
 *   e.g. { "Saturday 12 September 2026": {...} }. `Record<string, X>` is
 *   TypeScript for an object used as a map, like Go's `map[string]X`. A day
 *   with no entry here has an empty history.
 */
export interface PlanState {
  plan: ShowPlan | null
  histories: Record<string, DayHistory>
}

/**
 * The changes PlanContext can make to PlanState. This is a TypeScript
 * "discriminated union": each variant has a different `type` string, and
 * checking `type` tells TypeScript which other fields exist.
 *
 * - `load`: a freshly imported or opened plan. Histories start empty.
 * - `replace`: a plan-wide change that isn't a board edit, such as new timing
 *   settings. Histories are kept.
 * - `editDay`: a board edit on the day at `dayIndex` (0 for the first day),
 *   recorded in that day's history with `description`.
 * - `goTo`: move that day's history cursor to `position` (see dayAtPosition).
 *   Undo is position applied − 1, Redo applied + 1.
 */
export type PlanAction =
  | { type: 'load'; plan: ShowPlan }
  | { type: 'replace'; plan: ShowPlan }
  | { type: 'editDay'; dayIndex: number; day: DayPlan; description: EditDescription }
  | { type: 'goTo'; dayIndex: number; position: number }

/** A copy of `plan` with the day at `dayIndex` swapped for `day`. */
function withDay(plan: ShowPlan, dayIndex: number, day: DayPlan): ShowPlan {
  const dayPlans = [...plan.dayPlans]
  dayPlans[dayIndex] = day
  return { ...plan, dayPlans }
}

/**
 * Apply one PlanAction and return the new state; the input is never changed.
 * This is a "reducer" in React's terms: React's `useReducer` calls it with the
 * current state and an action whenever the app dispatches one.
 *
 * An action that can't apply (no plan yet, a day index out of range, a cursor
 * position with nothing to restore) returns the state unchanged, so React
 * skips re-rendering.
 */
export function planReducer(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case 'load':
      return { plan: action.plan, histories: {} }
    case 'replace':
      return { ...state, plan: action.plan }
    case 'editDay': {
      const before = state.plan?.dayPlans[action.dayIndex]
      if (!state.plan || !before) return state
      const history = state.histories[before.date] ?? EMPTY_HISTORY
      const entry: HistoryEntry = { ...action.description, before, after: action.day, timing: state.plan.timing }
      return {
        plan: withDay(state.plan, action.dayIndex, action.day),
        histories: { ...state.histories, [before.date]: recordEdit(history, entry) },
      }
    }
    case 'goTo': {
      const current = state.plan?.dayPlans[action.dayIndex]
      if (!state.plan || !current) return state
      const history = state.histories[current.date] ?? EMPTY_HISTORY
      const day = dayAtPosition(history, action.position, state.plan.timing)
      if (!day) return state
      return {
        plan: withDay(state.plan, action.dayIndex, day),
        histories: { ...state.histories, [current.date]: { ...history, applied: action.position } },
      }
    }
  }
}
