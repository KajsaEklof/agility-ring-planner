import type { ClassSlot, Ring, TimingConfig } from '../types'
import { toMins, toHHMM } from './timing'

// Vertical scale for the ring board. A busy day runs ~9h (540 min) which lands
// the board at ~1300px — long enough to scroll comfortably, short enough that a
// typical 20-entry Agility class (30 min) still gets a full-height card.
export const PX_PER_MIN = 2.4

// Drop positions snap to this. The stored model has no per-class time — snapping
// only sharpens the drop indicator before it is resolved to an insertion index.
export const SNAP_MINS = 5

// Gridline / label interval on the shared axis.
export const TICK_MINS = 30

// Cards shorter than their true duration would collapse to a few pixels; clamp
// so a 3-minute class stays grabbable.
export const MIN_CARD_PX = 20

// Breathing room below the last class so a drop at the end of the day has a target.
export const BOARD_PAD_PX = 48

// Vertical space from the top of a ring Card to the top of its timeline body.
// Applied as an inline height to both the ring header and the gutter spacer so
// the axis lines up with every column without measuring the DOM.
export const RING_HEADER_PX = 88

const DAY_MINS = 24 * 60

export interface DayBounds {
  startMins: number
  endMins: number
  heightPx: number
}

/**
 * Minutes since midnight, rolled forward a day when the clock has wrapped.
 *
 * A long day can run past midnight; recalculateRing formats those times modulo
 * 24h ("00:30"), which is right on a card but would place it at the top of the
 * board. Unwrapping is confined to layout — the stored/exported strings are
 * untouched.
 */
export function unwrapMins(time: string, dayStartMins: number): number {
  const m = toMins(time)
  return m < dayStartMins ? m + DAY_MINS : m
}

/** Pixel offset of an already-unwrapped minute value from the top of the board. */
export function minsToOffset(mins: number, dayStartMins: number, pxPerMin = PX_PER_MIN): number {
  return (mins - dayStartMins) * pxPerMin
}

/** Pixel offset of a time from the top of the board. */
export function timeToOffset(time: string, dayStartMins: number, pxPerMin = PX_PER_MIN): number {
  return minsToOffset(unwrapMins(time, dayStartMins), dayStartMins, pxPerMin)
}

/** Pixel height of a time range, floored at MIN_CARD_PX so short classes stay usable. */
export function durationToHeight(start: string, end: string, pxPerMin = PX_PER_MIN): number {
  let mins = toMins(end) - toMins(start)
  if (mins < 0) mins += DAY_MINS
  return Math.max(MIN_CARD_PX, mins * pxPerMin)
}

/** Inverse of timeToOffset — the time at a pixel offset from the top of the board. */
export function offsetToMins(y: number, dayStartMins: number, pxPerMin = PX_PER_MIN): number {
  return dayStartMins + y / pxPerMin
}

export function snapMins(mins: number, step = SNAP_MINS): number {
  return Math.round(mins / step) * step
}

export function formatMins(mins: number): string {
  return toHHMM(Math.max(0, Math.round(mins)))
}

/**
 * Shared vertical extent for every ring on a day: earliest ring start to the
 * latest class end (or lunch end), rounded out to whole tick intervals.
 */
export function dayBounds(rings: Ring[], timing: TimingConfig, pxPerMin = PX_PER_MIN): DayBounds {
  // The board is anchored on the earliest time any ring opens; everything else
  // is read forward from there, so a ring running past midnight extends the
  // board rather than wrapping to the top of it.
  //
  // An imported plan carries slot times from the backend but only carries
  // ring.startTime when the source sheet had one, so the first slot can sit
  // earlier than the ring's fallback start. A ring's first slot never wraps, so
  // it is safe to fold into the anchor.
  const anchors: number[] = []
  for (const ring of rings) {
    anchors.push(toMins(ring.startTime ?? '09:00'))
    const first = (ring.slots ?? []).find(s => s.startTime)
    if (first) anchors.push(toMins(first.startTime))
  }

  const anchor = anchors.length > 0 ? Math.min(...anchors) : 9 * 60
  const startMins = Math.floor(anchor / TICK_MINS) * TICK_MINS

  const ends: number[] = []
  for (const ring of rings) {
    for (const slot of ring.slots ?? []) {
      if (!slot.startTime) continue
      const end = unwrapMins(slot.endTime, startMins)
      ends.push(slot.lunchBreakAfter ? end + (timing.lunchBreakMins ?? 0) : end)
    }
  }

  const rawEnd = ends.length > 0 ? Math.max(...ends) : startMins + 8 * 60
  const endMins = Math.max(
    startMins + 2 * TICK_MINS,
    Math.ceil(rawEnd / TICK_MINS) * TICK_MINS,
  )

  return { startMins, endMins, heightPx: (endMins - startMins) * pxPerMin + BOARD_PAD_PX }
}

export interface AxisTick {
  /** Unwrapped minutes — may exceed 24h on a day that runs past midnight. */
  mins: number
  /** Clock label, wrapped to 24h ("00:30"). */
  label: string
  isHour: boolean
}

export function axisTicks({ startMins, endMins }: DayBounds, step = TICK_MINS): AxisTick[] {
  const ticks: AxisTick[] = []
  for (let m = startMins; m <= endMins; m += step) {
    ticks.push({ mins: m, label: toHHMM(m), isHour: m % 60 === 0 })
  }
  return ticks
}

/**
 * Where a class dropped at `targetMins` belongs in a ring's ordered slots.
 *
 * Class times are derived from slot order (see recalculateRing), so a drop
 * cannot assign a time directly — it resolves to the boundary nearest the drop
 * point. Slots whose midpoint sits before the drop stay above it.
 *
 * `slots` must already exclude the class being moved.
 */
export function timeToInsertIndex(slots: ClassSlot[], targetMins: number, dayStartMins: number): number {
  let idx = 0
  for (const slot of slots) {
    if (!slot.startTime) { idx++; continue }
    const start = unwrapMins(slot.startTime, dayStartMins)
    const end = unwrapMins(slot.endTime, dayStartMins)
    if ((start + end) / 2 < targetMins) idx++
    else break
  }
  return idx
}

export interface LunchWindow {
  afterIndex: number
  startMins: number
  durationMins: number
}

/** The lunch break's real time window, or null when the ring has none. */
export function lunchWindow(ring: Ring, timing: TimingConfig, dayStartMins: number): LunchWindow | null {
  const lb = timing.lunchBreakMins ?? 0
  if (lb <= 0 || ring.lunchBreakEnabled === false) return null

  const slots = ring.slots ?? []
  const afterIndex = slots.findIndex(s => s.lunchBreakAfter)
  if (afterIndex === -1 || !slots[afterIndex].endTime) return null

  return {
    afterIndex,
    startMins: unwrapMins(slots[afterIndex].endTime, dayStartMins),
    durationMins: lb,
  }
}

/**
 * Slot index a dragged lunch break should sit after, given a drop time.
 * Clamped so lunch never lands before the first or after the last class.
 */
export function lunchPositionForTime(slots: ClassSlot[], targetMins: number, dayStartMins: number): number {
  const idx = timeToInsertIndex(slots, targetMins, dayStartMins) - 1
  return Math.min(Math.max(idx, 0), Math.max(0, slots.length - 2))
}
