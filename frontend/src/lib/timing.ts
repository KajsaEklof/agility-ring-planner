import type { Class, ClassSlot, Ring, DayPlan, TimingConfig, Clash } from '../types'

export function toMins(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function toHHMM(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function isSameCourse(a: Class, b: Class): boolean {
  if (a.format === 'Anysize' || b.format === 'Anysize') return false
  if (a.type !== b.type) return false
  const ag = a.grades ?? [], bg = b.grades ?? []
  if (ag.length !== bg.length) return false
  return ag.every((g, i) => g === bg[i])
}

function gapMins(prev: Class | null, next: Class, timing: TimingConfig): number {
  if (!prev) return 0
  return isSameCourse(prev, next) ? timing.walkMins : timing.walkMins + timing.changeMins
}

function runDurationMins(cls: Class, timing: TimingConfig): number {
  const secs = cls.type === 'Agility' ? timing.secsPerDogAgility : timing.secsPerDogOther
  return Math.ceil((cls.entries * secs) / 60)
}

export function recalculateRing(ring: Ring, timing: TimingConfig): Ring {
  const slots = ring.slots ?? []
  if (slots.length === 0) return ring

  let cur = toMins(ring.startTime ?? '09:00')

  // First pass: compute times without lunch break
  const raw: ClassSlot[] = slots.map((slot, i) => {
    const gap = gapMins(i > 0 ? slots[i - 1].class : null, slot.class, timing)
    if (i > 0) cur += gap
    const start = cur
    cur += runDurationMins(slot.class, timing)
    return { ...slot, startTime: toHHMM(start), endTime: toHHMM(cur), gapMins: gap, lunchBreakAfter: false }
  })

  const lb = timing.lunchBreakMins ?? 0
  const lunchActive = ring.lunchBreakEnabled ?? (lb > 0)
  if (!lunchActive || lb <= 0 || raw.length < 2) return { ...ring, slots: raw }

  let breakAfter: number

  if (ring.lunchBreakPosition !== undefined && ring.lunchBreakPosition >= 0 && ring.lunchBreakPosition < raw.length - 1) {
    // Manually positioned by drag — use directly
    breakAfter = ring.lunchBreakPosition
  } else {
    // Auto-detect: boundary closest to 13:00, only within 11:00–13:00 window
    const LUNCH = 13 * 60
    const WINDOW_MIN = 11 * 60
    const WINDOW_MAX = 13 * 60
    breakAfter = -1
    let bestDist = Infinity
    for (let i = 0; i < raw.length - 1; i++) {
      const endMins = toMins(raw[i].endTime)
      if (endMins < WINDOW_MIN || endMins > WINDOW_MAX) continue
      const dist = Math.abs(endMins - LUNCH)
      if (dist < bestDist) { bestDist = dist; breakAfter = i }
    }
    if (breakAfter === -1) return { ...ring, slots: raw }
  }

  // Shift all slots after the break by the full lunch duration, then pull back
  // by walkMins — handlers walk the course during lunch so the walk before the
  // first class after the break is waived. Course-change time is retained.
  const walk = timing.walkMins
  const updated = raw.map((slot, i) => {
    if (i === breakAfter) return { ...slot, lunchBreakAfter: true }
    if (i === breakAfter + 1) return {
      ...slot,
      gapMins: Math.max(0, slot.gapMins - walk),
      startTime: toHHMM(toMins(slot.startTime) + lb - walk),
      endTime: toHHMM(toMins(slot.endTime) + lb - walk),
    }
    if (i > breakAfter) return {
      ...slot,
      startTime: toHHMM(toMins(slot.startTime) + lb - walk),
      endTime: toHHMM(toMins(slot.endTime) + lb - walk),
    }
    return slot
  })

  return { ...ring, slots: updated }
}

function classesConflict(a: Class, b: Class): boolean {
  if (a.format === 'Anysize' || b.format === 'Anysize') return false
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
