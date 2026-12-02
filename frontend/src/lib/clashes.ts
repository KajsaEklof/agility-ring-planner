import type { Clash, ClassSlot, DayPlan, Ring } from '../types'
import { classLabel } from './classLabel'
import { toMins } from './timing'
import { formatMins } from './timeAxis'

/**
 * One class taking part in a clash, with everything needed to name it to a
 * person: which ring it is in and when it runs.
 */
export interface ClashSide {
  /** The class's number, e.g. 12. Used to find its card on the board. */
  classNumber: number
  /** The ring's display name, e.g. "Ring 2" or "Main Ring". */
  ringName: string
  /** The class in organiser words, e.g. "#12 Lge G3–5 Agility". */
  label: string
  /** When the class starts and ends, 24-hour "HH:MM", e.g. "10:20" and "10:50". */
  start: string
  end: string
}

/**
 * A clash made readable: both classes plus the stretch of the day where they
 * run at the same time. Built from the bare `Clash` record (which only holds
 * ring and class numbers) by looking the classes up on the board.
 */
export interface ClashDetail {
  a: ClashSide
  b: ClashSide
  /**
   * The minutes during which both classes are running, "HH:MM", e.g. a class
   * running 10:20–10:50 and another 10:30–11:00 overlap 10:30–10:50.
   */
  overlapStart: string
  overlapEnd: string
}

/**
 * Find a class's slot (its place in a ring, with start and end times) on a
 * given ring. Returns undefined when it is not there, which can happen for a
 * moment between a move and the clash list being recalculated.
 */
function findSlot(ring: Ring | undefined, classNumber: number): ClassSlot | undefined {
  return (ring?.slots ?? []).find(s => s.class.number === classNumber)
}

/**
 * Describe one side of a clash, or null when the class or ring cannot be found
 * (so the caller can skip a clash it cannot explain rather than show a blank).
 */
function describeSide(day: DayPlan, ringNumber: number, classNumber: number): ClashSide | null {
  const ring = day.rings.find(r => r.number === ringNumber)
  const slot = findSlot(ring, classNumber)
  if (!ring || !slot) return null
  return {
    classNumber,
    ringName: ring.name,
    label: classLabel(slot.class),
    start: slot.startTime,
    end: slot.endTime,
  }
}

/**
 * Turn one `Clash` record into a `ClashDetail`. Returns null when either class
 * is no longer on the board.
 */
function describeClash(day: DayPlan, clash: Clash): ClashDetail | null {
  const a = describeSide(day, clash.ringA, clash.classA)
  const b = describeSide(day, clash.ringB, clash.classB)
  if (!a || !b) return null

  // The overlap starts when the later class starts and ends when the earlier
  // class ends. Times are compared as minutes since midnight so that "09:50"
  // sorts before "10:20" (as text they would too, but minutes also survive any
  // future non-padded value such as "9:50").
  const overlapStart = Math.max(toMins(a.start), toMins(b.start))
  const overlapEnd = Math.min(toMins(a.end), toMins(b.end))
  return { a, b, overlapStart: formatMins(overlapStart), overlapEnd: formatMins(overlapEnd) }
}

/**
 * Every clash on a day, in readable form and in the order the day lists them.
 * Clashes that cannot be explained (a class that has just moved off the board)
 * are left out.
 *
 * Input: a day whose clashes array holds one record linking class 12 in ring 1
 * to class 14 in ring 2. Output: one detail naming both classes, both rings and
 * the overlap, e.g. "#12 Lge G3–5 Agility" in "Ring 1" and "#14 Lge Jumping
 * G3–4" in "Ring 2", overlapping 10:30–10:50.
 */
export function clashDetails(day: DayPlan): ClashDetail[] {
  const details: ClashDetail[] = []
  for (const clash of day.clashes ?? []) {
    const detail = describeClash(day, clash)
    if (detail) details.push(detail)
  }
  return details
}

/**
 * One sentence saying what a single class clashes with, for tooltips and
 * screen readers. Returns null when the class has no clash.
 *
 * Input: the details for the day and class number 12. Output, e.g.:
 * "Clashes with #14 Lge G3–4 Jumping in Ring 2 (both running 10:30–10:50)". With
 * several partners they are joined with "; ".
 */
export function clashSentenceFor(details: ClashDetail[], classNumber: number): string | null {
  const parts: string[] = []
  for (const d of details) {
    // Whichever side of the pair this class is on, the *other* side is its partner.
    const partner = d.a.classNumber === classNumber ? d.b : d.b.classNumber === classNumber ? d.a : null
    if (!partner) continue
    parts.push(`${partner.label} in ${partner.ringName} (both running ${d.overlapStart}–${d.overlapEnd})`)
  }
  return parts.length > 0 ? `Clashes with ${parts.join('; ')}` : null
}

/**
 * One clash as a single sentence naming both classes, for screen-reader
 * announcements.
 *
 * Output, e.g.: "#12 Lge G3–5 Agility in Ring 1 and #14 Lge G3–4 Jumping in
 * Ring 2, both running 10:30–10:50".
 */
export function clashPairSentence(d: ClashDetail): string {
  return `${d.a.label} in ${d.a.ringName} and ${d.b.label} in ${d.b.ringName}, both running ${d.overlapStart}–${d.overlapEnd}`
}

/**
 * "No clashes", "1 clash" or "3 clashes": the count in words, so the same
 * wording is used wherever a number of clashes is spoken or shown.
 */
export function clashCountText(n: number): string {
  if (n === 0) return 'No clashes'
  return `${n} clash${n !== 1 ? 'es' : ''}`
}
