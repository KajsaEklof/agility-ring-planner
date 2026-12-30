import type { Class, ClassSlot, Ring, DayPlan, TimingConfig, Clash } from '../types'
// The `.ts` ending lets Node run this file directly for its tests and the
// timing parity check; Vite and TypeScript accept it too.
import { isSameCourse, sharedWalkLinks } from './walks.ts'

export function toMins(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function toHHMM(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function gapMins(prev: Class | null, next: Class, timing: TimingConfig): number {
  if (!prev) return 0
  return isSameCourse(prev, next) ? timing.walkMins : timing.walkMins + timing.changeMins
}

function runDurationMins(cls: Class, timing: TimingConfig): number {
  const secs = cls.type === 'Agility' ? timing.secsPerDogAgility : timing.secsPerDogOther
  return Math.ceil((cls.entries * secs) / 60)
}

const DAY_MINS = 24 * 60

/**
 * One forward pass over a ring, deriving each class's times from the one before
 * it plus the required walk/change gap.
 *
 * A slot carrying `pinnedStart` re-anchors the pass at that wall-clock time and
 * everything after flows on from there. Pinning later than the sequence would
 * naturally reach simply stretches the gap — that is idle ring time, and valid.
 * Pinning earlier than the previous class can finish is recorded in
 * `pinOverrunMins` and still honoured: the plan is meant to show a conflict the
 * user has created, not quietly refuse to represent it.
 *
 * A class that shares a course walk with the one before it starts the moment
 * that one ends (see walks.ts). `walksWithPrevious` on the returned slots is the
 * checked answer, so it is unset wherever the flag broke the rule.
 *
 * `lunchAfter` is the slot index the break follows, or -1 for none.
 */
function layoutRing(
  slots: ClassSlot[],
  startMins: number,
  timing: TimingConfig,
  lunchAfter: number,
  lunchMins: number,
): ClassSlot[] {
  let cur = startMins
  const links = sharedWalkLinks(slots, lunchAfter)

  return slots.map((slot, i) => {
    let gap = i > 0 && !links[i] ? gapMins(slots[i - 1].class, slot.class, timing) : 0
    let breakMins = 0

    if (lunchAfter >= 0 && i === lunchAfter + 1) {
      // Handlers walk the next course during the break, so the walk is waived.
      // A course change still has to happen once the break ends.
      gap = Math.max(0, gap - timing.walkMins)
      breakMins = lunchMins
    }

    const earliest = i > 0 ? cur + gap + breakMins : cur

    let start = earliest
    let overrun = 0
    if (slot.pinnedStart) {
      start = toMins(slot.pinnedStart)
      // A pin is a wall-clock time. On a ring that runs past midnight, read it
      // forward from the ring's start rather than back into the small hours.
      if (start < startMins) start += DAY_MINS
      if (start < earliest) overrun = earliest - start
    }

    cur = start + runDurationMins(slot.class, timing)

    return {
      ...slot,
      startTime: toHHMM(start),
      endTime: toHHMM(cur),
      gapMins: gap,
      lunchBreakAfter: lunchAfter >= 0 && i === lunchAfter,
      pinOverrunMins: overrun > 0 ? overrun : undefined,
      walksWithPrevious: links[i] || undefined,
    }
  })
}

/**
 * Slot index the lunch break follows: the manually dragged position when set,
 * otherwise the class boundary whose end time sits closest to 13:00. Returns -1
 * when no boundary falls in the 11:00–13:00 window.
 *
 * The automatic break never goes inside a shared walk, because people would walk
 * the course long before they run it. If the only boundaries in the window are
 * inside one, the break goes to the nearest boundary outside it, even though
 * that is outside the window: a break at 13:10 is better than none.
 *
 * `laid` is the ring timed without a break, e.g. ten slots from 08:30.
 */
function lunchPosition(ring: Ring, laid: ClassSlot[]): number {
  const manual = ring.lunchBreakPosition
  if (manual !== undefined && manual >= 0 && manual < laid.length - 1) return manual

  const LUNCH = 13 * 60
  const WINDOW_MIN = 11 * 60
  const WINDOW_MAX = 13 * 60

  const inWindow = (mins: number) => mins >= WINDOW_MIN && mins <= WINDOW_MAX

  // The boundary outside any shared walk whose end time is closest to 13:00,
  // or -1 if there is none.
  const nearest = (windowOnly: boolean): number => {
    let found = -1
    let bestDist = Infinity
    for (let i = 0; i < laid.length - 1; i++) {
      const endMins = toMins(laid[i].endTime)
      if (laid[i + 1].walksWithPrevious || (windowOnly && !inWindow(endMins))) continue
      const dist = Math.abs(endMins - LUNCH)
      if (dist < bestDist) { bestDist = dist; found = i }
    }
    return found
  }

  const best = nearest(true)
  if (best !== -1) return best
  const onlyInsideWalks = laid.some((s, i) =>
    i < laid.length - 1 && laid[i + 1].walksWithPrevious && inWindow(toMins(s.endTime)))
  return onlyInsideWalks ? nearest(false) : -1
}

export function recalculateRing(ring: Ring, timing: TimingConfig): Ring {
  const slots = ring.slots ?? []
  if (slots.length === 0) return ring

  const startMins = toMins(ring.startTime ?? '09:00')
  const lb = timing.lunchBreakMins ?? 0
  const lunchActive = ring.lunchBreakEnabled ?? (lb > 0)

  // Auto-detecting the lunch boundary needs times, and the times depend on the
  // break. A provisional pass without the break resolves the circularity; the
  // real layout is then a second pass with the break folded in as extra gap.
  // Laying out twice rather than shifting a computed result is what keeps pins
  // correct — a shift would drag pinned classes off their wall-clock times.
  const provisional = layoutRing(slots, startMins, timing, -1, 0)
  if (!lunchActive || lb <= 0 || provisional.length < 2) {
    return { ...ring, slots: provisional }
  }

  const breakAfter = lunchPosition(ring, provisional)
  if (breakAfter === -1) return { ...ring, slots: provisional }

  return { ...ring, slots: layoutRing(slots, startMins, timing, breakAfter, lb) }
}

/**
 * Formats exempt from clash detection. Anysize is a separate entry pool; ABC
 * never clashes by product decision — the only overlap is a dog entered in both
 * at the same height and grade, too narrow to constrain the plan with.
 * Mirrors ClassFormat.NeverClashes in schedule/model.go.
 */
const NEVER_CLASHES: ReadonlySet<Class['format']> = new Set(['Anysize', 'ABC'])

/**
 * The whole clash rule on the client: whether the same dog could be entered in
 * both classes. Mirrors Class.ConflictsWith in schedule/model.go; the two are
 * checked against a shared table by npm run check:timing-parity.
 */
export function classesConflict(a: Class, b: Class): boolean {
  if (NEVER_CLASHES.has(a.format) || NEVER_CLASHES.has(b.format)) return false
  if (a.height !== b.height) return false
  const ag = a.grades ?? [], bg = b.grades ?? []
  if (ag.length === 0 || bg.length === 0) return false
  return ag.some(g => bg.includes(g))
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return toMins(aStart) < toMins(bEnd) && toMins(bStart) < toMins(aEnd)
}

export function detectClashes(rings: Ring[]): Clash[] {
  const clashes: Clash[] = []
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      for (const sa of (rings[i].slots ?? [])) {
        for (const sb of (rings[j].slots ?? [])) {
          if (sa.startTime && sb.startTime &&
              classesConflict(sa.class, sb.class) &&
              timesOverlap(sa.startTime, sa.endTime, sb.startTime, sb.endTime)) {
            clashes.push({
              ringA: rings[i].number, classA: sa.class.number, nameA: sa.class.name,
              ringB: rings[j].number, classB: sb.class.number, nameB: sb.class.name,
            })
          }
        }
      }
    }
  }
  return clashes
}

export function recalculateDayPlan(day: DayPlan, timing: TimingConfig): DayPlan {
  const rings = day.rings.map(r => recalculateRing(r, timing))
  return { ...day, rings, clashes: detectClashes(rings) }
}
