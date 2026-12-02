import { supabase } from './supabase'
import type { DayPlan, OptimiseResponse, Ring, TimingConfig } from '../types'

export async function authFetch(path: string, init?: RequestInit): Promise<Response> {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token ?? ''

  console.log(`authFetch: path=${path} token=${token ? 'present' : 'missing'}`) 
  return fetch(path, {
    ...init,
    headers: {
      ...init?.headers,
      Authorization: `Bearer ${token}`,
    },
  })
}

/**
 * The weightings behind the "fewer clashes ↔ shorter competitor days" choice.
 *
 * The two objectives genuinely pull against each other: making a plan clash-free
 * means a dog's eligible classes can never overlap, which spreads them further
 * across the day.
 *
 * The panel solves all five and shows the distinct, unbeaten results as options.
 * They are not exposed as fixed stops because a weighting lands differently on
 * every day: per day on the same show, adjacent stops often give identical
 * plans, and moving towards shorter days can give fewer clashes and LONGER days.
 *
 * `balanced` is the default because across the whole show it is the stop that
 * beats the imported plan on BOTH counts — on a single day it may not.
 *
 * Measured across a real four-day show that arrived with 94 clashes
 * (schedule.TestZZPresetLadder):
 *
 *   fewestClashes    9 clashes   day-span +17.3%
 *   leanClashes     13 clashes   day-span +10.6%
 *   balanced        29 clashes   day-span  -3.7%   ← fewer clashes AND shorter days
 *   shorterDays     38 clashes   day-span -11.0%
 *   shortestDays    47 clashes   day-span -14.8%
 *
 * Re-measure before changing these: weighting day-span too hard collapses the
 * clash gain entirely (one earlier candidate stop gave back 86 of the 94).
 */
export const ORDERING_PRESETS = {
  fewestClashes: { clashCountWeight: 200, daySpanWeight: 0.05 },
  leanClashes: { clashCountWeight: 100, daySpanWeight: 0.25 },
  balanced: { clashCountWeight: 50, daySpanWeight: 0.3 },
  shorterDays: { clashCountWeight: 50, daySpanWeight: 0.4 },
  shortestDays: { clashCountWeight: 35, daySpanWeight: 0.35 },
} as const

export type OrderingPreset = keyof typeof ORDERING_PRESETS

export interface OptimiseOptions {
  preset?: OrderingPreset
}

/**
 * Asks the server for a better ordering of each ring. Ring membership, judges,
 * entry totals and finish times are never changed — only the order of course
 * blocks within a ring, and whether each block runs its heights high-to-low or
 * low-to-high.
 *
 * Free-tier callers get `locked: true` with the real headline numbers, the
 * clashes the new order clears and adds, and one ring's new order as a sample
 * (`sampleRing`), so the figure quoted can be checked rather than taken on
 * trust. Every other ring's order is left out.
 */
export async function optimiseDay(
  dayPlan: DayPlan,
  timing: TimingConfig,
  { preset = 'balanced' }: OptimiseOptions = {},
): Promise<OptimiseResponse> {
  const weights = ORDERING_PRESETS[preset]

  const res = await authFetch('/api/optimise', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dayPlan, timing, ...weights }),
  })

  if (!res.ok) {
    throw new Error(`Optimise failed (${res.status})`)
  }
  return res.json()
}

/**
 * Applies one ring's proposed order, returning a new rings array.
 *
 * The server sends class numbers rather than whole slots so that pins, lunch
 * settings and anything else the client holds cannot be dropped in transit —
 * the client reorders its own slots and keeps everything attached to them.
 */
export function applyRingOrder(rings: Ring[], ringNumber: number, order: number[]): Ring[] {
  return rings.map((ring) => {
    if (ring.number !== ringNumber) return ring

    const byNumber = new Map(ring.slots.map((s) => [s.class.number, s]))
    const reordered = order
      .map((n) => byNumber.get(n))
      .filter((s): s is NonNullable<typeof s> => s !== undefined)

    // Refuse a partial application rather than silently dropping classes.
    if (reordered.length !== ring.slots.length) return ring

    // The lunch break is stored as a slot INDEX, so it has to travel with the
    // class it was attached to rather than stay on a stale position.
    let lunchBreakPosition = ring.lunchBreakPosition
    if (
      lunchBreakPosition !== undefined &&
      lunchBreakPosition >= 0 &&
      lunchBreakPosition < ring.slots.length
    ) {
      const anchor = ring.slots[lunchBreakPosition].class.number
      const moved = reordered.findIndex((s) => s.class.number === anchor)
      lunchBreakPosition = moved >= 0 ? moved : undefined
    }

    return { ...ring, slots: reordered, lunchBreakPosition }
  })
}
