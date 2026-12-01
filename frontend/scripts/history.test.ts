/**
 * Tests for the board edit history (src/lib/history.ts).
 *
 * Run with `npm test`. They use Node's built-in test runner (`node:test`) and
 * assertion library (`node:assert`), so nothing extra is installed; Node's
 * `--experimental-strip-types` flag lets it run TypeScript directly by
 * removing the type annotations.
 *
 * Each test builds a tiny day plan by hand: two rings and an Unassigned
 * column holding a few classes.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  HISTORY_LIMIT,
  describeClassMove,
  planReducer,
  type PlanState,
} from '../src/lib/history.ts'
import { recalculateDayPlan } from '../src/lib/timing.ts'
import type { Class, DayPlan, ShowPlan, TimingConfig } from '../src/types.ts'

/** Timing settings close to the app's defaults. */
const TIMING: TimingConfig = {
  secsPerDogAgility: 60,
  secsPerDogOther: 45,
  walkMins: 10,
  changeMins: 15,
  lunchBreakMins: 30,
}

/** A Large Graded Agility class with the given number, e.g. cls(12) is "#12 Lge Agility G1–3". */
function cls(number: number): Class {
  return { number, name: `Class ${number}`, format: 'G', type: 'Agility', grades: [1, 2, 3], height: 'Large', entries: 40 }
}

/** Ring 1 runs #1, #2; Ring 2 runs #3; #4 is unassigned. */
function sampleDay(): DayPlan {
  const slot = (n: number) => ({ class: cls(n), startTime: '', endTime: '', gapMins: 0 })
  return recalculateDayPlan(
    {
      date: 'Saturday 12 September 2026',
      rings: [
        { number: 1, name: 'Ring 1', judge: '', startTime: '09:00', slots: [slot(1), slot(2)] },
        { number: 2, name: 'Ring 2', judge: '', startTime: '09:00', slots: [slot(3)] },
      ],
      unassigned: [cls(4)],
      clashes: [],
    },
    TIMING,
  )
}

/** A one-day show loaded fresh, so its history is empty. */
function loaded(): PlanState {
  const plan: ShowPlan = { identifier: 'x', showName: 'Test show', dayPlans: [sampleDay()], timing: TIMING, overviewCells: [] }
  return planReducer({ plan: null, histories: {} }, { type: 'load', plan })
}

/** Move class #4 from Unassigned to the end of Ring 2, as the board would. */
function moveFourToRingTwo(day: DayPlan): DayPlan {
  const rings = day.rings.map(r =>
    r.number === 2 ? { ...r, slots: [...r.slots, { class: cls(4), startTime: '', endTime: '', gapMins: 0 }] } : r,
  )
  return recalculateDayPlan({ ...day, rings, unassigned: [] }, TIMING)
}

/** The history of the first (only) day. */
function historyOf(state: PlanState) {
  return state.histories[state.plan!.dayPlans[0].date]
}

test('an edit is recorded, and undo puts back the exact day before it', () => {
  const start = loaded()
  const before = start.plan!.dayPlans[0]
  const after = moveFourToRingTwo(before)

  const edited = planReducer(start, { type: 'editDay', dayIndex: 0, day: after, description: { title: 'move' } })
  assert.equal(edited.plan!.dayPlans[0], after)
  assert.equal(historyOf(edited).entries.length, 1)
  assert.equal(historyOf(edited).applied, 1)

  const undone = planReducer(edited, { type: 'goTo', dayIndex: 0, position: 0 })
  assert.equal(undone.plan!.dayPlans[0], before)
  assert.equal(historyOf(undone).applied, 0)

  const redone = planReducer(undone, { type: 'goTo', dayIndex: 0, position: 1 })
  assert.equal(redone.plan!.dayPlans[0], after)
})

test('jumping back several steps restores the day before the chosen edit', () => {
  let state = loaded()
  const days = [state.plan!.dayPlans[0]]
  for (let i = 0; i < 3; i++) {
    const next = { ...days[days.length - 1] } // a new object stands in for an edit
    state = planReducer(state, { type: 'editDay', dayIndex: 0, day: next, description: { title: `edit ${i}` } })
    days.push(next)
  }
  // Undo edits 1 and 2 (0-based) in one go: the board shows the day after edit 0.
  state = planReducer(state, { type: 'goTo', dayIndex: 0, position: 1 })
  assert.equal(state.plan!.dayPlans[0], days[1])
  // Redo both in one go.
  state = planReducer(state, { type: 'goTo', dayIndex: 0, position: 3 })
  assert.equal(state.plan!.dayPlans[0], days[3])
})

test('a new edit after an undo discards the redo entries', () => {
  let state = loaded()
  const day = state.plan!.dayPlans[0]
  state = planReducer(state, { type: 'editDay', dayIndex: 0, day: { ...day }, description: { title: 'A' } })
  state = planReducer(state, { type: 'editDay', dayIndex: 0, day: { ...day }, description: { title: 'B' } })
  state = planReducer(state, { type: 'goTo', dayIndex: 0, position: 1 })
  state = planReducer(state, { type: 'editDay', dayIndex: 0, day: { ...day }, description: { title: 'C' } })
  assert.deepEqual(historyOf(state).entries.map(e => e.title), ['A', 'C'])
  assert.equal(historyOf(state).applied, 2)
})

test('history is capped, dropping the oldest entries', () => {
  let state = loaded()
  const day = state.plan!.dayPlans[0]
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
    state = planReducer(state, { type: 'editDay', dayIndex: 0, day: { ...day }, description: { title: String(i) } })
  }
  const { entries, applied } = historyOf(state)
  assert.equal(entries.length, HISTORY_LIMIT)
  assert.equal(applied, HISTORY_LIMIT)
  assert.equal(entries[0].title, '5')
})

test('loading a plan starts with empty history; a timing change keeps it', () => {
  let state = loaded()
  const day = state.plan!.dayPlans[0]
  state = planReducer(state, { type: 'editDay', dayIndex: 0, day: moveFourToRingTwo(day), description: { title: 'move' } })

  const retimed = { ...state.plan!, timing: { ...TIMING, walkMins: 20 } }
  state = planReducer(state, { type: 'replace', plan: retimed })
  assert.equal(historyOf(state).entries.length, 1)

  state = planReducer(state, { type: 'load', plan: retimed })
  assert.deepEqual(state.histories, {})
})

test('undo after a timing change works out clock times with the new timing', () => {
  let state = loaded()
  const day = state.plan!.dayPlans[0]
  state = planReducer(state, { type: 'editDay', dayIndex: 0, day: moveFourToRingTwo(day), description: { title: 'move' } })

  // Double the course walk: every class after the first starts later.
  const timing = { ...TIMING, walkMins: 20 }
  state = planReducer(state, { type: 'replace', plan: { ...state.plan!, timing } })
  state = planReducer(state, { type: 'goTo', dayIndex: 0, position: 0 })

  const restored = state.plan!.dayPlans[0]
  assert.notEqual(restored, day) // recalculated, not the stored object
  assert.deepEqual(restored, recalculateDayPlan(day, timing))
})

test('undo with nothing to undo leaves the state unchanged', () => {
  const state = loaded()
  assert.equal(planReducer(state, { type: 'goTo', dayIndex: 0, position: -1 }), state)
  assert.equal(planReducer(state, { type: 'goTo', dayIndex: 0, position: 1 }), state)
})

test('a class move is described with its class, source and destination', () => {
  const before = sampleDay()
  const after = moveFourToRingTwo(before)
  assert.deepEqual(describeClassMove(before, after, 4), {
    title: '#4 Lge Agility G1–3',
    detail: 'Unassigned to Ring 2, position 2',
  })
  assert.deepEqual(describeClassMove(after, before, 4), {
    title: '#4 Lge Agility G1–3',
    detail: 'Ring 2, position 2 to Unassigned',
  })
})

test('a move within one ring names the ring once', () => {
  const before = sampleDay()
  const ring1 = before.rings[0]
  const swapped = { ...ring1, slots: [ring1.slots[1], ring1.slots[0]] }
  const after = { ...before, rings: [swapped, before.rings[1]] }
  assert.equal(describeClassMove(before, after, 2).detail, 'Ring 1, position 2 to position 1')
})
