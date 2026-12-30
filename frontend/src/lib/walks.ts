import type { Class, ClassSlot, DayPlan, DroppedWalk, Ring, ShowPlan } from '../types'
// The `.ts` ending lets Node run this file directly for its tests
// (walks.test.ts); Vite and TypeScript accept it too.
import { classLabel } from './classLabel.ts'
import { shortDayLabel } from './dayLabel.ts'

/**
 * Shared walks: one course walk taken together by two or three small classes,
 * which then run back to back with no gap. The rule and the reasons for it are
 * in docs/adr/0008-shared-walks.md; the term is in GLOSSARY.md.
 *
 * How it is stored: a slot's `walksWithPrevious` means "this class walks the
 * course together with the class just before it in the ring". A shared walk is
 * therefore a run of neighbouring slots in which every slot after the first has
 * the flag. Example, with * for the flag:
 *
 *   Sml G1–2, Med G1–2*, Int G1–2, Lge G1–2*   → two walks: Sml+Med, Int+Lge
 *
 * The first half of this file is the rule itself, mirrored by
 * schedule/walks.go; `npm run check:timing-parity` checks that the two agree.
 * The second half is what the board needs: suggesting, starting and stopping a
 * shared walk, and keeping walks together when classes move.
 *
 * Every function is pure: it returns new values and never changes its inputs,
 * which is what React state and the undo history rely on.
 */

// The two limits from Royal Kennel Club regulation H(1)(B)1.c. They are not
// show settings, because an organiser cannot choose a different regulation.
/** The most classes that can walk together. */
const MAX_WALK_CLASSES = 3
/** The most entries they can have in total: the rule is "less than 40". */
const MAX_WALK_ENTRIES = 39

// ---- the rule ---------------------------------------------------------------

/**
 * Whether two classes run the same course, so that only the jump heights change
 * between them: the same type and exactly the same grades. Anysize classes
 * never share a course with anything. Mirrors Class.IsSameCourse in
 * schedule/model.go.
 *
 * Example: Sml Agility G1–2 and Lge Agility C1–2 are the same course; Sml
 * Agility G1–2 and Sml Jumping G1–2 are not.
 */
export function isSameCourse(a: Class, b: Class): boolean {
  if (a.format === 'Anysize' || b.format === 'Anysize') return false
  if (a.type !== b.type) return false
  const ag = a.grades ?? [], bg = b.grades ?? []
  if (ag.length !== bg.length) return false
  return ag.every((g, i) => g === bg[i])
}

/** The entries of all these classes added up, e.g. 9 and 24 give 33. */
function totalEntries(classes: Class[]): number {
  return classes.reduce((n, c) => n + c.entries, 0)
}

/**
 * Why these classes, in running order, can't share one course walk, in words
 * for the organiser, e.g. "46 entries, the limit is 39". Null when they can.
 *
 * It says nothing about the lunch break, which belongs to the ring rather than
 * to the classes; the callers check that.
 */
function walkBlocker(classes: Class[]): string | null {
  if (classes.some((c, i) => i > 0 && !isSameCourse(classes[i - 1], c))) return 'It runs a different course'
  if (classes.length > MAX_WALK_CLASSES) return `${classes.length} classes, the limit is ${MAX_WALK_CLASSES}`
  const entries = totalEntries(classes)
  if (entries > MAX_WALK_ENTRIES) return `${entries} entries, the limit is ${MAX_WALK_ENTRIES}`
  return null
}

/**
 * Which slots really do share the walk of the slot before them. Every timing
 * pass goes through this, so a flag that breaks the rule can never remove a gap.
 *
 * Inputs: a ring's slots in running order, and `lunchAfter`, the index of the
 * slot the lunch break follows, or -1 for no break. Output: one boolean per
 * slot, e.g. [false, true, false]: the second class starts as the first ends.
 *
 * A flag is ignored when lunch falls just before that slot, or when adding the
 * slot would take the walk over a limit or onto another course. The next walk
 * then starts from that slot.
 */
export function sharedWalkLinks(slots: ClassSlot[], lunchAfter: number): boolean[] {
  let first = 0 // index of the first slot in the walk being built
  return slots.map((slot, i) => {
    // With no lunch break lunchAfter + 1 is 0, and slot 0 is never linked.
    const linked =
      i > 0 &&
      Boolean(slot.walksWithPrevious) &&
      i !== lunchAfter + 1 &&
      walkBlocker(slots.slice(first, i + 1).map(s => s.class)) === null
    if (!linked) first = i
    return linked
  })
}

// ---- reading walks off the board --------------------------------------------

/**
 * The first and last index of the shared walk that slot `i` belongs to. A class
 * that walks on its own gives [i, i].
 *
 * Example: for Sml, Med*, Int, walkRange(slots, 0) is [0, 1].
 */
export function walkRange(slots: ClassSlot[], i: number): [number, number] {
  let start = i
  let end = i
  while (start > 0 && slots[start].walksWithPrevious) start--
  while (end + 1 < slots.length && slots[end + 1].walksWithPrevious) end++
  return [start, end]
}

/**
 * A number for every class in a shared walk, so that a walk can be recognised
 * after classes have moved. Classes in the same walk get the same number; a
 * class that walks on its own is left out.
 *
 * Input: rings from one day. Output: a Map (a lookup table, like Go's `map`)
 * from class number to walk number, e.g. {10 → 1, 23 → 1, 36 → 2, 49 → 2}.
 */
function walkGroups(rings: Ring[]): Map<number, number> {
  const groups = new Map<number, number>()
  let count = 0
  for (const ring of rings) {
    const slots = ring.slots ?? []
    slots.forEach((slot, i) => {
      if (!slot.walksWithPrevious || i === 0) return
      const previous = slots[i - 1].class.number
      // The class before is the first of a walk that has no number yet.
      if (!groups.has(previous)) groups.set(previous, ++count)
      groups.set(slot.class.number, groups.get(previous)!)
    })
  }
  return groups
}

// ---- keeping walks together when classes move --------------------------------

/**
 * Set the flags to suit a new running order: a slot is flagged when it and the
 * slot before it belong to the same walk. A slot that is already right is
 * returned as it is, so unchanged cards are not redrawn.
 */
function relinkSlots(slots: ClassSlot[], groups: Map<number, number>): ClassSlot[] {
  return slots.map((slot, i) => {
    const group = groups.get(slot.class.number)
    const linked = i > 0 && group !== undefined && group === groups.get(slots[i - 1].class.number)
    if (Boolean(slot.walksWithPrevious) === linked) return slot
    return { ...slot, walksWithPrevious: linked || undefined }
  })
}

/**
 * Carry the shared walks of `before` over to `after`, the same day with classes
 * moved. Classes that walked together still do if they are still next to each
 * other; every other link goes.
 *
 * So taking Int out of Sml + Med + Int leaves Sml + Med together, and dropping
 * another class between Sml and Med leaves only Med + Int. Part of a valid walk
 * is always valid too, so there is no need to check the limits here.
 *
 * Needed because the flag means "with the class before me": after a move, a
 * different class may be before it.
 */
export function keepSharedWalks(before: DayPlan, after: DayPlan): DayPlan {
  const groups = walkGroups(before.rings)
  return { ...after, rings: after.rings.map(r => ({ ...r, slots: relinkSlots(r.slots ?? [], groups) })) }
}

/**
 * Put one ring's slots into a new order from Auto-order, keeping shared walks
 * and a lunch break that was placed by hand.
 *
 * `order` lists every slot of the ring once, in the new order. The lunch break
 * is stored as a slot index, so it is moved to follow the same class as before,
 * or the last class of that class's shared walk: when Sml + Med is reversed, a
 * break that followed Med would otherwise fall between the two. Mirrors
 * manualLunch in schedule/reorder.go.
 */
export function reorderRing(ring: Ring, order: ClassSlot[]): Ring {
  const slots = relinkSlots(order, walkGroups([ring]))
  const anchor = ring.lunchBreakPosition === undefined ? undefined : ring.slots[ring.lunchBreakPosition]
  if (!anchor) return { ...ring, slots }
  const at = slots.findIndex(s => s.class.number === anchor.class.number)
  return { ...ring, slots, lunchBreakPosition: at === -1 ? undefined : walkRange(slots, at)[1] }
}

/**
 * What to tell the organiser when an edit has ended a shared walk for some
 * classes, e.g. "#36 Int G1–2 Agility no longer shares a course walk." Null when
 * every class that shared a walk before still does.
 *
 * Classes that have left the rings (deleted with their ring, or moved to
 * Unassigned) count too: they no longer walk with anyone.
 */
export function walkLossText(before: DayPlan, after: DayPlan): string | null {
  const still = walkGroups(after.rings)
  const lost = [...walkGroups(before.rings).keys()].filter(n => !still.has(n))
  if (lost.length === 0) return null
  const byNumber = new Map(before.rings.flatMap(r => r.slots ?? []).map(s => [s.class.number, s.class]))
  const names = joinWords(lost.map(n => classLabel(byNumber.get(n)!)))
  return `${names} no longer ${lost.length === 1 ? 'shares' : 'share'} a course walk.`
}

/** Join words as in a sentence: "A", "A and B", "A, B and C". */
export function joinWords(words: string[]): string {
  if (words.length < 2) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

// ---- suggesting, starting and stopping a shared walk --------------------------

/**
 * Where to offer "Walk together" in a ring: the index of the lower class of
 * each pair, e.g. [1, 4] for the gaps above the second and fifth classes.
 *
 * Works down from the top of the ring, adding the next class (or the next
 * shared walk, whole) to the walk above it for as long as the rule allows, and
 * starting afresh when it doesn't. That saves the most walks possible, because
 * part of a valid walk is always valid.
 *
 * Skipped: a pair with lunch between them, and a lower class that is pinned to
 * a start time, since the pin holds that time and sharing would save nothing.
 */
export function suggestedWalks(slots: ClassSlot[]): number[] {
  const suggestions: number[] = []
  let first = 0 // index of the first class in the walk being built
  for (let i = 1; i < slots.length; i++) {
    if (slots[i].walksWithPrevious) continue
    const end = walkRange(slots, i)[1]
    const fits =
      !slots[i - 1].lunchBreakAfter &&
      !slots[i].pinnedStart &&
      walkBlocker(slots.slice(first, end + 1).map(s => s.class)) === null
    if (fits) suggestions.push(i)
    else first = i
  }
  return suggestions
}

/**
 * What a class's Move menu can offer about walking with the class after it.
 *
 * - `sharedWith`: the other classes in its shared walk, in words, e.g. ["#23
 *   Med G1–2 Agility"]. Empty when it walks on its own.
 * - `next`: the class after it, or null when there is none or they already walk
 *   together. `label` names that class, `entries` is the total if they shared
 *   (the whole walk on both sides), and `blocker` says why they can't, or is
 *   null when they can.
 */
export interface WalkOptions {
  sharedWith: string[]
  next: { label: string; entries: number; blocker: string | null } | null
}

/** Work out the WalkOptions for the class at index `i` of a ring. */
export function walkOptions(slots: ClassSlot[], i: number): WalkOptions {
  const [start, end] = walkRange(slots, i)
  const sharedWith = slots
    .slice(start, end + 1)
    .filter((_, k) => start + k !== i)
    .map(s => classLabel(s.class))
  if (i + 1 >= slots.length || slots[i + 1].walksWithPrevious) return { sharedWith, next: null }

  const together = slots.slice(start, walkRange(slots, i + 1)[1] + 1).map(s => s.class)
  // The course reason comes first: when the courses differ, the entry count and
  // the lunch break are beside the point.
  const blocker = !isSameCourse(slots[i].class, slots[i + 1].class)
    ? walkBlocker(together)
    : slots[i].lunchBreakAfter
      ? 'The lunch break is between them'
      : walkBlocker(together)
  return { sharedWith, next: { label: classLabel(slots[i + 1].class), entries: totalEntries(together), blocker } }
}

/** A copy of `day` with the slots of the ring holding `classNumber` replaced by `edit(slots, index)`. */
function editSlots(
  day: DayPlan,
  classNumber: number,
  edit: (slots: ClassSlot[], index: number) => ClassSlot[],
): DayPlan {
  return {
    ...day,
    rings: day.rings.map(ring => {
      const index = (ring.slots ?? []).findIndex(s => s.class.number === classNumber)
      return index === -1 ? ring : { ...ring, slots: edit(ring.slots, index) }
    }),
  }
}

/**
 * Make a class and the one after it walk the course together, joining any walks
 * they are already part of. Check `walkOptions` first: this doesn't, though the
 * timing pass drops a link that breaks the rule. The caller recalculates times.
 */
export function shareWalkWithNext(day: DayPlan, classNumber: number): DayPlan {
  return editSlots(day, classNumber, (slots, index) =>
    slots.map((s, i) => (i === index + 1 ? { ...s, walksWithPrevious: true } : s)))
}

/**
 * Give one class its own course walk again. The rest of its shared walk stays
 * together if it is still in one piece: from Sml + Med + Int, stopping Sml
 * leaves Med + Int, while stopping Med leaves all three on their own.
 */
export function stopSharingWalk(day: DayPlan, classNumber: number): DayPlan {
  return editSlots(day, classNumber, (slots, index) =>
    slots.map((s, i) =>
      (i === index || i === index + 1) && s.walksWithPrevious ? { ...s, walksWithPrevious: undefined } : s))
}

// ---- the * mark in the Agility Plaza file --------------------------------------

/**
 * Whether any class in the show shares a course walk, on any day. If so, the
 * exported file has * after some class names and the organiser has to explain it
 * to competitors.
 */
export function hasSharedWalk(plan: ShowPlan): boolean {
  return plan.dayPlans.some(day => day.rings.some(ring => (ring.slots ?? []).some(s => s.walksWithPrevious)))
}

/**
 * What to tell the organiser about shared walks that an import could not keep,
 * one sentence for each, e.g. "#5 Sml C1–2 Agility and #6 Med C1–2 Agility in
 * Ring: 1 on Sat 23 Aug: 46 entries, the limit is 39."
 *
 * At most `limit` walks are listed, so the message fits on the screen; the last
 * line then says how many more there are, e.g. "And 2 more."
 */
export function droppedWalkLines(dropped: DroppedWalk[], limit = 4): string[] {
  const lines = dropped.slice(0, limit).map(({ date, ring, classes }) => {
    // The marked classes are neighbours on one course and never more than three,
    // so when there are several, the entries limit is what they break.
    const reason = classes.length === 1 ? 'no class next to it to walk with' : walkBlocker(classes)
    return `${joinWords(classes.map(classLabel))} in ${ring} on ${shortDayLabel(date)}: ${reason}.`
  })
  if (dropped.length > limit) lines.push(`And ${dropped.length - limit} more.`)
  return lines
}
