/**
 * Tests for shared walks (src/lib/walks.ts): two or three small classes that
 * walk the course together and then run with no gap between them.
 *
 * Run with `npm test`. Like history.test.ts, they use Node's built-in test
 * runner and assertion library, so nothing extra is installed.
 *
 * The rule itself (limits, gaps, lunch) is also compared with the Go version by
 * `npm run check:timing-parity`; these tests cover what only the board does.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recalculateDayPlan } from '../src/lib/timing.ts'
import {
  droppedWalkLines,
  hasSharedWalk,
  keepSharedWalks,
  reorderRing,
  shareWalkWithNext,
  stopSharingWalk,
  suggestedWalks,
  walkLossText,
  walkOptions,
} from '../src/lib/walks.ts'
import type { Class, ClassSlot, DayPlan, TimingConfig } from '../src/types.ts'

/** The app's default timings, without a lunch break. */
const TIMING: TimingConfig = {
  secsPerDogAgility: 90, secsPerDogOther: 60, walkMins: 5, changeMins: 10, lunchBreakMins: 0,
}

/** A slot holding an Agility G1–2 class; `extra` overrides any of its fields. */
function slot(number: number, height: string, entries: number, extra: Partial<Class> = {}): ClassSlot {
  const cls: Class = { number, name: '', format: 'G', type: 'Agility', grades: [1, 2], height, entries, ...extra }
  return { class: cls, startTime: '', endTime: '', gapMins: 0 }
}

/** A one-ring day holding these slots, with its times worked out. */
function dayOf(slots: ClassSlot[], timing = TIMING, lunchBreakPosition?: number): DayPlan {
  const ring = { number: 1, name: 'Ring 1', judge: '', startTime: '08:30', slots, lunchBreakPosition }
  return recalculateDayPlan({ date: 'Saturday', rings: [ring], unassigned: [], clashes: [] }, timing)
}

/** Small 9, Medium 24, Intermediate 13, Large 25: room for two walks of two. */
const fourHeights = () => [slot(10, 'Small', 9), slot(23, 'Medium', 24), slot(36, 'Intermediate', 13), slot(49, 'Large', 25)]
/** Small 5, Medium 10, Intermediate 15: all three fit in one walk. */
const threeSmall = () => [slot(1, 'Small', 5), slot(2, 'Medium', 10), slot(3, 'Intermediate', 15)]

/** The class numbers of a ring, with * after each that walks with the one before, e.g. "1 2* 3". */
function order(day: DayPlan): string {
  return day.rings[0].slots.map(s => `${s.class.number}${s.walksWithPrevious ? '*' : ''}`).join(' ')
}

/** Share the walk of each given class with the class after it, then work out the times. */
function shareAfter(day: DayPlan, ...numbers: number[]): DayPlan {
  return recalculateDayPlan(numbers.reduce(shareWalkWithNext, day), TIMING)
}

/** The day with its only ring's slots put in this order, before walks are carried over. */
function inOrder(day: DayPlan, slots: ClassSlot[]): DayPlan {
  return { ...day, rings: [{ ...day.rings[0], slots }] }
}

test('suggestions work down the ring and start afresh when a class does not fit', () => {
  // 9 + 24 = 33 fits, adding 13 makes 46, so the next walk is 13 + 25 = 38.
  assert.deepEqual(suggestedWalks(dayOf(fourHeights()).rings[0].slots), [1, 3])
  assert.deepEqual(suggestedWalks(dayOf(threeSmall()).rings[0].slots), [1, 2])
})

test('accepting one suggestion leaves the others in place', () => {
  const day = shareAfter(dayOf(threeSmall()), 2)
  assert.equal(order(day), '1 2 3*')
  assert.deepEqual(suggestedWalks(day.rings[0].slots), [1])
  assert.equal(order(shareAfter(day, 1)), '1 2* 3*')
})

test('nothing is suggested across lunch, a course change or above a pinned class', () => {
  const acrossLunch = dayOf(threeSmall(), { ...TIMING, lunchBreakMins: 30 }, 0)
  assert.deepEqual(suggestedWalks(acrossLunch.rings[0].slots), [2])

  const jumping = slot(4, 'Large', 5, { type: 'Jumping' })
  assert.deepEqual(suggestedWalks(dayOf([slot(1, 'Small', 5), jumping]).rings[0].slots), [])

  const [first, second] = threeSmall()
  assert.deepEqual(suggestedWalks(dayOf([first, { ...second, pinnedStart: '10:00' }]).rings[0].slots), [])
})

test('sharing removes the gap and moves everything after it earlier', () => {
  const before = dayOf(threeSmall()).rings[0].slots
  const after = shareAfter(dayOf(threeSmall()), 1).rings[0].slots
  assert.equal(after[1].startTime, after[0].endTime)
  assert.equal(before[2].startTime, '09:03')
  assert.equal(after[2].startTime, '08:58')
})

test('the menu says why a pair cannot share', () => {
  const blocker = (slots: ClassSlot[], i = 0) => walkOptions(slots, i).next?.blocker
  assert.equal(blocker(dayOf([slot(1, 'Small', 20), slot(2, 'Large', 26)]).rings[0].slots), '46 entries, the limit is 39')
  assert.equal(blocker(dayOf([slot(1, 'Small', 5), slot(2, 'Small', 5, { type: 'Jumping' })]).rings[0].slots), 'It runs a different course')
  assert.equal(blocker(dayOf(threeSmall(), { ...TIMING, lunchBreakMins: 30 }, 0).rings[0].slots), 'The lunch break is between them')

  const four = shareAfter(dayOf([...threeSmall(), slot(4, 'Large', 5)]), 1, 2)
  assert.equal(blocker(four.rings[0].slots, 2), '4 classes, the limit is 3')
  assert.equal(blocker(dayOf(threeSmall()).rings[0].slots), null)
})

test('the menu names who a class walks with, and offers nothing at the end of a walk or ring', () => {
  const slots = shareAfter(dayOf(threeSmall()), 1).rings[0].slots
  assert.deepEqual(walkOptions(slots, 0), { sharedWith: ['#2 Med G1–2 Agility'], next: null })
  assert.equal(walkOptions(slots, 2).next, null)
})

test('a class that moves away leaves the rest of its walk together', () => {
  const day = shareAfter(dayOf([...threeSmall(), slot(4, 'Large', 60)]), 1, 2)
  const [a, b, c, d] = day.rings[0].slots
  const moved = recalculateDayPlan(keepSharedWalks(day, inOrder(day, [a, b, d, c])), TIMING)
  assert.equal(order(moved), '1 2* 4 3')
  assert.equal(walkLossText(day, moved), '#3 Int G1–2 Agility no longer shares a course walk.')
})

test('a class dropped into the middle splits the walk and does not join it', () => {
  const day = shareAfter(dayOf([...threeSmall(), slot(4, 'Large', 1)]), 1, 2)
  const [a, b, c, d] = day.rings[0].slots
  const moved = recalculateDayPlan(keepSharedWalks(day, inOrder(day, [a, d, b, c])), TIMING)
  assert.equal(order(moved), '1 4 2 3*')
})

test('changing the order within a walk keeps it whole', () => {
  const day = shareAfter(dayOf(threeSmall()), 1, 2)
  const [a, b, c] = day.rings[0].slots
  const moved = recalculateDayPlan(keepSharedWalks(day, inOrder(day, [c, a, b])), TIMING)
  assert.equal(order(moved), '3 1* 2*')
  assert.equal(walkLossText(day, moved), null)
})

test('two walks that end up next to each other stay two walks', () => {
  const day = shareAfter(dayOf(fourHeights()), 10, 36)
  assert.equal(order(day), '10 23* 36 49*')
  const [a, b, c, d] = day.rings[0].slots
  assert.equal(order(recalculateDayPlan(keepSharedWalks(day, inOrder(day, [d, c, a, b])), TIMING)), '49 36* 10 23*')
})

test('stopping gives one class its own walk and keeps the rest if it can', () => {
  const day = shareAfter(dayOf(threeSmall()), 1, 2)
  assert.equal(order(stopSharingWalk(day, 1)), '1 2 3*')
  assert.equal(order(stopSharingWalk(day, 2)), '1 2 3')
  assert.equal(order(stopSharingWalk(day, 3)), '1 2* 3')
})

test('lunch dragged into a walk ends it there', () => {
  const day = shareAfter(dayOf(threeSmall()), 1, 2)
  const withLunch = { ...day, rings: [{ ...day.rings[0], lunchBreakPosition: 0 }] }
  const after = recalculateDayPlan(withLunch, { ...TIMING, lunchBreakMins: 30 })
  assert.equal(order(after), '1 2 3*')
  assert.equal(walkLossText(day, after), '#1 Sml G1–2 Agility no longer shares a course walk.')
})

test('Auto-order reversing a walk keeps it, and keeps a hand-placed lunch out of it', () => {
  const day = shareAfter(dayOf([slot(1, 'Small', 5), slot(2, 'Medium', 10), slot(3, 'Large', 60)]), 1)
  const ring = { ...day.rings[0], lunchBreakPosition: 1 } // lunch follows class 2
  const [a, b, c] = ring.slots
  const reversed = reorderRing(ring, [b, a, c])
  assert.equal(order({ ...day, rings: [reversed] }), '2 1* 3')
  assert.equal(reversed.lunchBreakPosition, 1) // still after the whole walk
})

test('the export reminder is needed only when some day has a shared walk', () => {
  const plan = (...dayPlans: DayPlan[]) =>
    ({ identifier: '1', showName: '', dayPlans, timing: TIMING, overviewCells: [] })
  const alone = dayOf(threeSmall())
  assert.equal(hasSharedWalk(plan(alone)), false)
  assert.equal(hasSharedWalk(plan(alone, shareAfter(alone, 2))), true)
})

test('a shared walk dropped on import is named with its place and the reason', () => {
  const [small, medium, intermediate] = [slot(5, 'Small', 20), slot(6, 'Medium', 26), slot(7, 'Intermediate', 3)].map(s => s.class)
  const at = { date: 'Saturday, 23 August 2025', ring: 'Ring: 1' }
  assert.deepEqual(droppedWalkLines([{ ...at, classes: [small, medium] }, { ...at, classes: [intermediate] }]), [
    '#5 Sml G1–2 Agility and #6 Med G1–2 Agility in Ring: 1 on Sat 23 Aug: 46 entries, the limit is 39.',
    '#7 Int G1–2 Agility in Ring: 1 on Sat 23 Aug: no class next to it to walk with.',
  ])
  // A long list is cut short so the message fits on the screen.
  const many = Array.from({ length: 6 }, () => ({ ...at, classes: [intermediate] }))
  assert.equal(droppedWalkLines(many).length, 5)
  assert.equal(droppedWalkLines(many).at(-1), 'And 2 more.')
})
