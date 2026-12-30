export interface Class {
  number: number
  numberLabel?: string  // set when class number has a letter suffix e.g. "57a"
  name: string
  format: 'G' | 'C' | 'Anysize' | 'ABC'
  type: string  // 'Agility' | 'Jumping' | 'Steeplechase' | special class names e.g. 'Pairs Steeplechase', 'Senior Jumping 60+'
  grades: number[]
  /** Grade letter as written in the class name ("G" or "C"); differs from format for an ABC class with grades. */
  gradePrefix?: string
  height: string  // 'Large' | 'Medium' | 'Small' | 'Intermediate' | 'Micro' | 'Anysize' | combined e.g. 'Int/Lge'
  entries: number
  agilityPlazaId?: string
  heightsAnnotation?: string
}

export interface ClassSlot {
  class: Class
  startTime: string
  endTime: string
  gapMins: number
  lunchBreakAfter?: boolean

  // Authored: holds this class at a wall-clock time instead of letting it drift
  // with the sequence. Everything after it flows on from the pin.
  pinnedStart?: string

  // Derived: minutes by which a pin cuts into the preceding class and its walk
  // /change gap. Set only when the pin asks for something unrunnable — the pin
  // is still honoured, so the plan shows the conflict rather than hiding it.
  pinOverrunMins?: number

  // Authored: this class walks the course together with the class just before
  // it, so there is no gap between them. See lib/walks.ts for the rule and how
  // a walk of three classes is stored. Left out (undefined) when false.
  walksWithPrevious?: boolean
}

export interface Ring {
  number: number
  name: string
  judge: string
  startTime?: string
  note?: string
  slots: ClassSlot[]
  lunchBreakEnabled?: boolean   // undefined = inherit global setting
  lunchBreakPosition?: number   // index in slots after which lunch break sits; undefined = auto
}

export interface Clash {
  ringA: number
  classA: number
  nameA: string
  ringB: number
  classB: number
  nameB: string
}

export interface DayPlan {
  date: string
  cellA1?: string
  rings: Ring[]
  unassigned: Class[]
  clashes: Clash[]
}

export interface TimingConfig {
  secsPerDogAgility: number
  secsPerDogOther: number
  walkMins: number
  changeMins: number
  lunchBreakMins: number
}

export interface ShowPlan {
  identifier: string
  showName: string
  dayPlans: DayPlan[]
  timing: TimingConfig
  overviewCells: string[][]
}

// ---- Auto-ordering ----

/** One ring's part of the proposal. The proposal is applied whole, never ring by ring. */
export interface RingReorder {
  ringNumber: number
  changed: boolean
  frozen: boolean
  /** false when the ring was too large to solve exhaustively. */
  exact: boolean
  /** Class numbers in the manager's current order. */
  before: number[]
  /** Class numbers in the proposed order. Absent for free-tier callers. */
  after?: number[]
  blockCount: number
  candidates: number
  note?: string
  /** When the ring's last class ends, on the board and under the proposal. */
  finishBefore: string
  finishAfter: string
  /** Why the finish moved, when it did. */
  finishReasons?: FinishReason[]
}

/** See the Finish* constants in schedule/reorder.go. */
export type FinishReason = 'courseGrouped' | 'lunchDropped' | 'lunchAdded'

/**
 * A clash that survived, with proof it cannot be reordered away: no ordering of
 * either ring clears the pair. Conservative — a clash NOT listed here is not
 * necessarily fixable, since clearing one can create another.
 */
export interface UnavoidableClash extends Clash {
  reason: string
}

export interface ReorderResult {
  clashesBefore: number
  clashesAfter: number
  clashMinutesBefore: number
  clashMinutesAfter: number
  daySpanBefore: number
  daySpanAfter: number
  sweeps: number
  rings: RingReorder[]
  unavoidable: UnavoidableClash[]
  /**
   * The clashes on the board that the new order removes, e.g. #12 Agility in
   * Ring 1 against #14 Jumping in Ring 4. `null` when there are none (the
   * server sends an empty Go list as JSON null).
   */
  cleared: Clash[] | null
  /**
   * The clashes the new order creates that the board doesn't have; an option
   * that trades clashes for shorter days can add some. `null` when none.
   */
  added: Clash[] | null
  /**
   * When the day's last ring finishes, on the board and under the new order.
   * Usually equal; a regrouped course or a moved lunch break can shift them
   * (docs/adr/0006). Each ring's own finish is on its RingReorder.
   */
  finishBefore: string
  finishAfter: string
}

export interface OptimiseResponse {
  success: boolean
  error?: string
  /** True when the caller may see the headline but not the orderings. */
  locked?: boolean
  reason?: string
  /**
   * When `locked`, the number of the one ring whose new order is still sent as
   * a sample, e.g. 3. Missing when not locked or when no ring changes.
   */
  sampleRing?: number
  result: ReorderResult
}

/**
 * A shared course walk that an imported file marked with * but that import could
 * not keep. Mirrors schedule.DroppedWalk in Go, and arrives beside the plan in
 * the answer from /api/import.
 *
 * - `date`: the day's sheet name, e.g. "Saturday, 23 August 2025".
 * - `ring`: the ring's name in the file, e.g. "Ring: 1".
 * - `classes`: the classes that were marked. Two or three when together they are
 *   over the entries limit; one when it had no class to walk with.
 */
export interface DroppedWalk {
  date: string
  ring: string
  classes: Class[]
}
