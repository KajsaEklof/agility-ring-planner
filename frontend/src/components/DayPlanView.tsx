import { useState, useEffect, useEffectEvent, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { CircleCheck, Coffee, History, PanelBottom, PanelRight, PlusCircle, Redo2, Undo2, WandSparkles } from 'lucide-react'
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  rectIntersection,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { DayPlan, TimingConfig, ClassSlot, Class, Ring } from '../types'
import { recalculateDayPlan } from '../lib/timing'
import {
  dayBounds,
  offsetToMins,
  snapMins,
  timeToInsertIndex,
  lunchPositionForTime,
  formatMins,
  PX_PER_MIN,
  TICK_MINS,
  RING_HEADER_PX,
  type DayBounds,
} from '../lib/timeAxis'
import { ClassCardDisplay } from './ClassCard'
import ClashTag from './ClashTag'
import ClashList from './ClashList'
import HistoryList from './HistoryList'
import type { MoveAction, MoveTargetRing } from './MoveMenu'
import { clashCountText, clashDetails, clashPairSentence, type ClashDetail } from '../lib/clashes'
import { classLabel } from '../lib/classLabel'
import { joinWords, keepSharedWalks, shareWalkWithNext, stopSharingWalk, walkLossText, walkRange } from '../lib/walks'
import { describeClassMove, locateClass, type DayHistory, type EditDescription } from '../lib/history'
import RingColumn from './RingColumn'
import { HeightKey } from './HeightTag'
import UnassignedColumn from './UnassignedColumn'
import RingEditDialog from './RingEditDialog'
import AutoOrderPanel from './AutoOrderPanel'
import TimeAxis from './TimeAxis'
import { ToolbarPortal } from '../lib/ToolbarSlot'

/**
 * - `day`: the show day this board edits.
 * - `timing`: the show's timing settings, used to work out clock times.
 * - `onDayChange(day, description)`: called after every edit with the edited
 *   day and how to describe the edit in the History list, e.g.
 *   { title: "Ring 3 deleted", detail: "5 classes moved to Unassigned" }.
 *   The parent records it in this day's history.
 * - `history`: this day's edit history (see DayHistory in lib/history.ts).
 * - `onGoToHistory(position)`: move the history cursor, undoing or redoing
 *   edits; the parent then hands back the restored day as `day`.
 */
interface Props {
  day: DayPlan
  timing: TimingConfig
  onDayChange: (day: DayPlan, description: EditDescription) => void
  history: DayHistory
  onGoToHistory: (position: number) => void
}

// True on Apple devices, where the undo shortcut is ⌘Z rather than Ctrl+Z.
// Only used to word tooltips; the shortcut itself accepts either key.
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const UNDO_KEYS = IS_MAC ? '⌘Z' : 'Ctrl+Z'
const REDO_KEYS = IS_MAC ? '⇧⌘Z' : 'Ctrl+Y'

// ---- helpers ----------------------------------------------------------------

type ContainerId = string // "ring-N" | "unassigned"

/** Where the active drag would land: a container plus a slot index within it. */
interface DropTarget {
  containerId: ContainerId
  index: number
  /** Snapped drop time — set for ring targets, null for unassigned. */
  mins: number | null
}

function isLunchId(id: string | number): boolean {
  return typeof id === 'string' && id.startsWith('lunch-break-')
}

function ringNumFromLunchId(id: string): number {
  return parseInt(id.split('-')[2])
}

function findContainerId(day: DayPlan, id: number | string): ContainerId | null {
  if (typeof id === 'string' && (id.startsWith('ring-') || id === 'unassigned')) return id
  if (isLunchId(id)) {
    const rn = ringNumFromLunchId(String(id))
    if (day.rings.some(r => r.number === rn)) return `ring-${rn}`
    return null
  }
  const num = Number(id)
  for (const ring of day.rings) {
    if ((ring.slots ?? []).some(s => s.class.number === num)) return `ring-${ring.number}`
  }
  if ((day.unassigned ?? []).some(c => c.number === num)) return 'unassigned'
  return null
}

function findActiveSlot(day: DayPlan, classNum: number): ClassSlot | null {
  for (const ring of day.rings) {
    const slot = (ring.slots ?? []).find(s => s.class.number === classNum)
    if (slot) return slot
  }
  const cls = (day.unassigned ?? []).find(c => c.number === classNum)
  if (cls) return { class: cls, startTime: '', endTime: '', gapMins: 0 }
  return null
}

/**
 * Move a class to `index` within `toId`, adjusting lunchBreakPosition at both
 * ends and keeping shared course walks for the classes that are still next to
 * each other. Times are not written here — recalculateDayPlan derives them from the
 * new slot order.
 */
function applyMove(
  day: DayPlan,
  classNum: number,
  fromId: ContainerId,
  toId: ContainerId,
  index: number,
): DayPlan {
  let movingClass: Class | undefined
  let movingSlot: ClassSlot | undefined
  let rings = day.rings
  let unassigned = day.unassigned ?? []

  // Remove from source
  if (fromId.startsWith('ring-')) {
    const rn = parseInt(fromId.split('-')[1])
    rings = rings.map(r => {
      if (r.number !== rn) return r
      const oldSlots = r.slots ?? []
      const slot = oldSlots.find(s => s.class.number === classNum)
      movingSlot = slot
      movingClass = slot?.class
      const newSlots = oldSlots.filter(s => s.class.number !== classNum)

      let newLunchPos = r.lunchBreakPosition
      if (newLunchPos !== undefined) {
        const removedIdx = oldSlots.findIndex(s => s.class.number === classNum)
        if (removedIdx !== -1 && removedIdx <= newLunchPos) {
          newLunchPos = Math.max(0, newLunchPos - 1)
        }
        if (newSlots.length < 2) newLunchPos = undefined
      }

      return { ...r, slots: newSlots, lunchBreakPosition: newLunchPos }
    })
  } else {
    movingClass = unassigned.find(c => c.number === classNum)
    unassigned = unassigned.filter(c => c.number !== classNum)
  }

  if (!movingClass) return day

  const newSlot: ClassSlot = movingSlot ?? { class: movingClass, startTime: '', endTime: '', gapMins: 0 }

  // Insert into target
  if (toId.startsWith('ring-')) {
    const rn = parseInt(toId.split('-')[1])
    rings = rings.map(r => {
      if (r.number !== rn) return r
      const slots = [...(r.slots ?? [])]
      const insertIdx = Math.min(Math.max(index, 0), slots.length)
      slots.splice(insertIdx, 0, newSlot)

      let newLunchPos = r.lunchBreakPosition
      if (newLunchPos !== undefined && insertIdx <= newLunchPos) newLunchPos = newLunchPos + 1

      return { ...r, slots, lunchBreakPosition: newLunchPos }
    })
  } else {
    const next = [...unassigned]
    next.splice(Math.min(Math.max(index, 0), next.length), 0, movingClass)
    unassigned = next
  }

  return keepSharedWalks(day, { ...day, rings, unassigned })
}

/**
 * Set or clear a class's pin. Classes in the unassigned column have no time
 * axis and are stored as bare Class records, so a pin is dropped automatically
 * when one is moved out of a ring.
 */
function setPin(day: DayPlan, classNum: number, pinnedStart: string | undefined): DayPlan {
  return {
    ...day,
    rings: day.rings.map(r => ({
      ...r,
      slots: (r.slots ?? []).map(s =>
        s.class.number === classNum ? { ...s, pinnedStart } : s
      ),
    })),
  }
}

/** Reposition a ring's lunch break to the boundary nearest the drop time. */
function applyLunchMove(day: DayPlan, ringNum: number, mins: number, dayStartMins: number): DayPlan {
  return {
    ...day,
    rings: day.rings.map(r => {
      if (r.number !== ringNum) return r
      const slots = r.slots ?? []
      if (slots.length < 2) return r
      return { ...r, lunchBreakPosition: lunchPositionForTime(slots, mins, dayStartMins) }
    }),
  }
}

// Prefer the droppable under the pointer; fall back to overlap for keyboard drags.
const collisionStrategy: CollisionDetection = args => {
  const hits = pointerWithin(args)
  return hits.length > 0 ? hits : rectIntersection(args)
}

/** Horizontal distance between adjacent ring columns, measured live because
 *  column widths flex with the ring count. */
function columnPitch(): number {
  const bodies = document.querySelectorAll('[data-ring-body]')
  if (bodies.length < 2) return 240
  const a = bodies[0].getBoundingClientRect()
  const b = bodies[1].getBoundingClientRect()
  return Math.abs(b.left - a.left) || 240
}

/**
 * Keyboard drag movement for the ring board.
 *
 * sortableKeyboardCoordinates resolves neighbours through SortableContext, which
 * ring cards are no longer in — they are absolutely positioned by time. Since
 * resolveDropTarget is already purely positional, moving the drag point is all
 * that is needed: one tick interval vertically, one column horizontally.
 */
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  const dy = TICK_MINS * PX_PER_MIN

  switch (event.code) {
    case 'ArrowDown':
      event.preventDefault()
      return { ...currentCoordinates, y: currentCoordinates.y + dy }
    case 'ArrowUp':
      event.preventDefault()
      return { ...currentCoordinates, y: currentCoordinates.y - dy }
    case 'ArrowRight':
      event.preventDefault()
      return { ...currentCoordinates, x: currentCoordinates.x + columnPitch() }
    case 'ArrowLeft':
      event.preventDefault()
      return { ...currentCoordinates, x: currentCoordinates.x - columnPitch() }
  }
  return undefined
}

// How long the pointer must settle before the scan engages. Long enough that
// crossing the board on the way to grab a card never triggers it, short enough
// that deliberately resting at a time doesn't feel like waiting.
const SCAN_DWELL_MS = 400

// ---- component --------------------------------------------------------------

export default function DayPlanView({ day, timing, onDayChange, history, onGoToHistory }: Props) {
  const [currentDay, setCurrentDay] = useState(day)
  const [activeId, setActiveId] = useState<number | null>(null)
  const [activeSlot, setActiveSlot] = useState<ClassSlot | null>(null)
  const [activeLunchBreak, setActiveLunchBreak] = useState(false)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [scanMins, setScanMins] = useState<number | null>(null)
  const [editingRing, setEditingRing] = useState<Ring | null>(null)
  const [autoOrderOpen, setAutoOrderOpen] = useState(false)
  const boardRef = useRef<HTMLDivElement>(null)
  const dwellRef = useRef<number | null>(null)

  // Sync when parent updates (but not mid-drag)
  useEffect(() => {
    if (activeId === null && !activeLunchBreak) setCurrentDay(day)
  }, [day, activeId, activeLunchBreak])

  // Mirrors currentDay for deferred actions — an Undo can fire minutes after the
  // toast appeared, by which time the closure's captured day is long stale.
  const dayRef = useRef(currentDay)
  useEffect(() => { dayRef.current = currentDay }, [currentDay])
  // The same for the history, so a toast's Undo moves the cursor from where
  // it is now, not from where it was when the toast appeared.
  const historyRef = useRef(history)
  useEffect(() => { historyRef.current = history }, [history])

  /**
   * Put an edited day on this board and hand it to the parent, which records
   * it in the day's history under `description`. Every edit goes through here.
   */
  function commit(next: DayPlan, description: EditDescription) {
    setCurrentDay(next)
    onDayChange(next, description)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  )

  const bounds = useMemo(
    () => dayBounds(currentDay.rings, timing),
    [currentDay.rings, timing],
  )

  const totalClashes = currentDay.clashes?.length ?? 0

  // ---- clash list, "Next clash" and the spoken announcement -------------------

  // The day's clashes in readable form (both classes, rings, times, overlap).
  // `useMemo` caches the result until `currentDay` changes, so it is not rebuilt
  // on every pointer-move re-render.
  const details = useMemo(() => clashDetails(currentDay), [currentDay])

  const [clashListOpen, setClashListOpen] = useState(false)
  // The class numbers whose cards carry the heavy outline right now, e.g.
  // Set {12, 14} after choosing the pair "#12 and #14". Empty when none.
  const [focusedClassNums, setFocusedClassNums] = useState<ReadonlySet<number>>(new Set())
  // Which clash "Next clash" shows next, 0 for the first. Wraps round at the end.
  const [clashCursor, setClashCursor] = useState(0)
  const focusTimerRef = useRef<number | null>(null)
  // The clash-count button that opens the list, so focus can return to it when
  // the list closes (the list, and the close button inside it, then disappear).
  const clashToggleRef = useRef<HTMLButtonElement>(null)

  // Text for the screen-reader-only live region (`role="status"`), e.g. "3
  // clashes, was 5". A live region is an element whose changes a screen reader
  // reads out without the user moving focus to it.
  const [announcement, setAnnouncement] = useState('')
  const [prevClashCount, setPrevClashCount] = useState(totalClashes)
  // React's documented way to react to a changed value is to compare during
  // render and set state right there (React re-renders at once, before showing
  // anything), rather than in an effect, which would cost an extra paint. Runs
  // after a move, an Auto-order apply, an undo or a timing change, whichever
  // altered the clash count. It stays silent on first load, when the previous
  // and current counts are equal.
  if (totalClashes !== prevClashCount) {
    setPrevClashCount(totalClashes)
    setAnnouncement(`${clashCountText(totalClashes)}, was ${prevClashCount}`)
  }

  // A visible confirmation for sighted users when this day reaches zero clashes
  // (the spoken announcement above reaches only screen-reader users, and the
  // red count simply vanishing is easy to miss). Deliberately limited to the
  // moment a day clears: a toast on every change would be noise during a long
  // session of moves.
  //
  // This is an effect rather than part of the render-time check above because
  // showing a toast is a side effect on something outside React, and React may
  // run render code more than once. The ref remembers the previous count
  // between renders without causing a re-render itself; it starts equal to the
  // current count, so opening a plan that is already clash-free shows nothing.
  const prevClashCountRef = useRef(totalClashes)
  useEffect(() => {
    const previous = prevClashCountRef.current
    prevClashCountRef.current = totalClashes
    if (previous > 0 && totalClashes === 0) {
      toast.success(`No clashes on this day, was ${previous}`, {
        // The product never promises a clash-free show, so the toast says what
        // is true now and what can still change.
        description: 'Withdrawals and other changes on the day can still cause new ones.',
        duration: 6000,
      })
    }
  }, [totalClashes])

  // Drop the outline timer if the day is unmounted (e.g. a tab switch) so it
  // cannot try to update a component that no longer exists.
  useEffect(() => () => {
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current)
  }, [])

  /**
   * Point the board at one clash: outline both cards, scroll them into view,
   * and say which pair it is. The outline fades after a few seconds so a stale
   * highlight never lingers on a board the organiser has moved on from.
   *
   * `position` is "2 of 5" style context, passed only by "Next clash".
   *
   * Scrolling is instant (`behavior: 'auto'`) rather than animated: two
   * back-to-back smooth scrolls cancel each other, and instant also respects
   * anyone who has asked their system for reduced motion.
   */
  function showClash(detail: ClashDetail, position?: string) {
    setFocusedClassNums(new Set([detail.a.classNumber, detail.b.classNumber]))
    setAnnouncement(`${position ? `Clash ${position}: ` : 'Clash: '}${clashPairSentence(detail)}`)

    const board = boardRef.current
    // Both classes run during the overlap, so once the first card is centred
    // the second is at most a class-length away; a second "nearest" scroll
    // brings it into view without undoing the first.
    board
      ?.querySelector(`[data-class-number="${detail.a.classNumber}"]`)
      ?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' })
    board
      ?.querySelector(`[data-class-number="${detail.b.classNumber}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })

    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current)
    focusTimerRef.current = window.setTimeout(() => setFocusedClassNums(new Set()), 6000)
  }

  /** Show the clash after the last one shown, wrapping to the first. */
  function showNextClash() {
    if (details.length === 0) return
    const i = clashCursor % details.length
    showClash(details[i], `${i + 1} of ${details.length}`)
    setClashCursor(i + 1)
  }

  // ---- undo, redo and the history list ---------------------------------------

  // Which side panel is open beside the board: the clash list, the history
  // list, or neither. One at a time, as they share the same place.
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyToggleRef = useRef<HTMLButtonElement>(null)
  const dragging = activeId !== null || activeLunchBreak

  // The latest applied edit (what Undo would take back) and the earliest
  // undone one (what Redo would bring back), or undefined if there is none.
  const undoEntry = history.applied > 0 ? history.entries[history.applied - 1] : undefined
  const redoEntry = history.entries[history.applied]

  /**
   * Move this day's history to `position` (see dayAtPosition in history.ts)
   * and say what happened in a toast, e.g. "Undone: #12 Lge G3–5 Agility"
   * with "Ring 1, position 3 to Ring 2, position 1" beneath, or "Undone 3
   * edits" for a jump. The toast has a fixed id, so a run of undos replaces
   * one toast rather than stacking several. Ignored mid-drag, when the board
   * is not showing the committed day.
   */
  function goToHistory(position: number) {
    const { entries, applied } = historyRef.current
    if (dragging || position < 0 || position > entries.length || position === applied) return
    const undoing = position < applied
    const count = Math.abs(position - applied)
    const entry = undoing ? entries[position] : entries[position - 1]
    const verb = undoing ? 'Undone' : 'Redone'
    onGoToHistory(position)
    toast(count === 1 ? `${verb}: ${entry.title}` : `${verb} ${count} edits`, {
      id: 'board-history',
      description: count === 1 ? entry.detail : undefined,
      duration: 4000,
    })
  }

  function undo() { goToHistory(historyRef.current.applied - 1) }
  function redo() { goToHistory(historyRef.current.applied + 1) }

  /**
   * The Undo button on a toast shown straight after an edit. It undoes through
   * the shared history, and only while that edit is still the latest one: if
   * the board has changed since, undoing now would take back a different edit.
   * `after` is the day the edit produced.
   */
  function undoFromToast(after: DayPlan) {
    if (dayRef.current !== after) {
      toast('Cannot undo from here: the plan has changed since. Use History to step back.')
      return
    }
    undo()
  }

  // Keyboard shortcuts: ⌘Z / Ctrl+Z undoes, ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y redoes.
  // They are left to the browser while typing in a field (where they undo the
  // typing) and inside a dialog such as Edit ring or Auto-order (which has its
  // own Undo). `useEffectEvent` makes a handler that always sees this render's
  // values, so the listener below is added once rather than on every render.
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return
    const key = e.key.toLowerCase()
    const isUndo = key === 'z' && !e.shiftKey
    const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey && !e.shiftKey)
    if (!isUndo && !isRedo) return
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"]')) return
    e.preventDefault()
    if (isUndo) undo()
    else redo()
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onShortcut(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  // ---- moving a class without dragging (the Move menu) -----------------------

  // Every ring as a name and number, handed to each card's Move menu as the
  // list of places a class can go. Cached until the rings change.
  const moveTargets = useMemo<MoveTargetRing[]>(
    () => currentDay.rings.map(r => ({ number: r.number, name: r.name })),
    [currentDay.rings],
  )

  // Whether the organiser has dismissed the "you can move a class" hint. Kept in
  // the browser's localStorage (a small key/value store that survives reloads)
  // so it is shown once per browser rather than on every plan. Reading storage
  // can throw (e.g. in a private window with storage blocked), so every access
  // is wrapped in try/catch and the hint then simply shows each time.
  const MOVE_HINT_KEY = 'ring-planner:move-hint-dismissed:v1'
  const [moveHintDismissed, setMoveHintDismissed] = useState(() => {
    try { return localStorage.getItem(MOVE_HINT_KEY) === '1' } catch { return false }
  })
  /** Hide the hint and remember that in the browser. Also called after the first successful move, since that shows the hint has done its job. */
  function dismissMoveHint() {
    setMoveHintDismissed(true)
    try { localStorage.setItem(MOVE_HINT_KEY, '1') } catch { /* storage unavailable: hint will reappear next visit */ }
  }

  /**
   * Carry out a choice from a card's Move menu. It does what a drag would, with
   * these differences, all so the result is predictable from the menu wording:
   * - "Move to <ring>" and "Place in <ring>" put the class at the END of that
   *   ring (a drag lets you pick the spot; the menu says "at the end").
   * - A pinned class has its pin released, because a pin holds a clock time and
   *   the menu moves by position, not by time. The toast says so.
   * - The toast offers Undo (through the shared history), valid only while
   *   nothing else has changed since.
   */
  function moveClass(classNumber: number, action: MoveAction) {
    if (action.kind === 'shareWalk' || action.kind === 'stopSharingWalk') {
      changeWalk(classNumber, action.kind)
      return
    }
    const day = currentDay
    const fromId = findContainerId(day, classNumber)
    const before = findActiveSlot(day, classNumber)
    if (!fromId || !before) return
    const label = classLabel(before.class)

    let toId: ContainerId = fromId
    let index: number
    let summary: string

    if (action.kind === 'earlier' || action.kind === 'later') {
      const ring = day.rings.find(r => `ring-${r.number}` === fromId)
      const slots = ring?.slots ?? []
      const at = slots.findIndex(s => s.class.number === classNumber)
      // The index is into the ring *after* the class is lifted out, which is
      // how applyMove reads it: one place up is at-1, one place down is at+1.
      index = action.kind === 'earlier' ? at - 1 : at + 1
      if (!ring || at === -1 || index < 0 || index >= slots.length) return
      summary = `${label} moved ${action.kind} in ${ring.name}`
    } else if (action.kind === 'ring') {
      const target = day.rings.find(r => r.number === action.ringNumber)
      if (!target) return
      toId = `ring-${target.number}`
      index = (target.slots ?? []).length
      summary = `${label} moved to the end of ${target.name}`
    } else {
      toId = 'unassigned'
      index = (day.unassigned ?? []).length
      summary = `${label} moved to Unassigned`
    }

    const wasPinned = Boolean(before.pinnedStart)
    const updated = recalculateDayPlan(
      setPin(applyMove(day, classNumber, fromId, toId, index), classNumber, undefined),
      timing,
    )
    commit(updated, describeClassMove(day, updated, classNumber))
    // They have found a way to move a class, so the hint has done its job.
    // dismissMoveHint()

    // The card may now be in a different column, which React builds as a new
    // element, so hand the focus to its Move button in its new place.
    focusMoveButton(classNumber)

    const notes = [
      wasPinned ? 'Its pinned start time was released.' : null,
      walkLossText(day, updated),
    ].filter(Boolean).join(' ')
    toast(summary, {
      duration: 8000,
      description: notes || undefined,
      action: { label: 'Undo', onClick: () => undoFromToast(updated) },
    })
  }

  /**
   * Put keyboard focus on a card's Move button once React has drawn the board
   * again. Without it, focus is lost to the top of the page whenever the button
   * the organiser pressed is gone after the edit.
   */
  function focusMoveButton(classNumber: number) {
    window.requestAnimationFrame(() => {
      boardRef.current
        ?.querySelector<HTMLElement>(`[data-class-number="${classNumber}"] button[aria-haspopup="menu"]`)
        ?.focus()
    })
  }

  /**
   * Start or stop sharing a course walk, from the "Walk together" button in a gap
   * or a card's Move menu (docs/adr/0008-shared-walks.md).
   *
   * `shareWalk` joins the class with the one after it, so the second starts as
   * the first ends and the rest of the ring runs earlier. `stopSharingWalk` gives
   * the class its own walk back. Either way the toast offers Undo.
   */
  function changeWalk(classNumber: number, kind: 'shareWalk' | 'stopSharingWalk') {
    const ring = currentDay.rings.find(r => (r.slots ?? []).some(s => s.class.number === classNumber))
    if (!ring) return
    const changed = kind === 'shareWalk'
      ? shareWalkWithNext(currentDay, classNumber)
      : stopSharingWalk(currentDay, classNumber)
    const updated = recalculateDayPlan(changed, timing)

    // Name every class in the walk as it now stands, or, when stopping, only the
    // class that left it.
    const slots = updated.rings.find(r => r.number === ring.number)?.slots ?? []
    const at = slots.findIndex(s => s.class.number === classNumber)
    const [start, end] = walkRange(slots, at)
    const names = joinWords(slots.slice(start, end + 1).map(s => classLabel(s.class)))
    const title = kind === 'shareWalk' ? 'Course walk shared' : 'Course walk no longer shared'
    const detail = kind === 'shareWalk'
      ? `${names} in ${ring.name}`
      : walkLossText(currentDay, updated) ?? `${names} in ${ring.name}`

    commit(updated, { title, detail })
    focusMoveButton(classNumber)
    toast(title, {
      duration: 8000,
      description: detail,
      action: { label: 'Undo', onClick: () => undoFromToast(updated) },
    })
  }

  function endScan() {
    if (dwellRef.current !== null) window.clearTimeout(dwellRef.current)
    dwellRef.current = null
    setScanMins(null)
  }

  useEffect(() => () => {
    if (dwellRef.current !== null) window.clearTimeout(dwellRef.current)
  }, [])

  /**
   * Track the pointer as a time, so the board can answer "what is running at
   * 11:30" across every ring at once. Measured against the board's own scroll
   * box, offset past the sticky ring headers to reach the timeline body.
   *
   * Nothing shows until the pointer has been still for SCAN_DWELL_MS. Following
   * the pointer live put a line under the cursor during every approach to a card,
   * which read as clutter in the way rather than as an answer to a question.
   */
  function handleBoardPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const board = boardRef.current
    if (!board || activeId !== null || activeLunchBreak) return

    const rect = board.getBoundingClientRect()
    const bodyY = e.clientY - rect.top + board.scrollTop - RING_HEADER_PX
    const mins = Math.round(offsetToMins(bodyY, bounds.startMins))

    if (bodyY < 0 || mins > bounds.endMins) {
      endScan()
      return
    }

    setScanMins(null)
    if (dwellRef.current !== null) window.clearTimeout(dwellRef.current)
    dwellRef.current = window.setTimeout(() => setScanMins(mins), SCAN_DWELL_MS)
  }

  /**
   * Resolve a drag position to a container + insertion index.
   *
   * For ring targets the drop time comes from the dragged card's top edge — the
   * edge that represents its start time — measured against the ring body. Class
   * times are derived from slot order, so that time is then resolved to the
   * insertion index whose neighbours straddle it.
   */
  function resolveDropTarget(
    event: DragOverEvent | DragEndEvent,
    dayState: DayPlan,
    axis: DayBounds,
  ): DropTarget | null {
    const { active, over } = event
    if (!over) return null

    const toId = findContainerId(dayState, over.id)
    if (!toId) return null

    if (!toId.startsWith('ring-')) {
      // Unassigned has no time axis — index comes from the card being hovered.
      const overNum = Number(over.id)
      const items = dayState.unassigned ?? []
      const idx = isNaN(overNum) ? -1 : items.findIndex(c => c.number === overNum)
      return { containerId: toId, index: idx >= 0 ? idx : items.length, mins: null }
    }

    const rect = active.rect.current.translated
    if (!rect) return null

    const raw = offsetToMins(rect.top - over.rect.top, axis.startMins)
    const mins = Math.min(Math.max(snapMins(raw), axis.startMins), axis.endMins)

    const rn = parseInt(toId.split('-')[1])
    const ring = dayState.rings.find(r => r.number === rn)
    if (!ring) return null

    const activeNum = Number(active.id)
    const slots = (ring.slots ?? []).filter(s => s.class.number !== activeNum)

    return { containerId: toId, index: timeToInsertIndex(slots, mins, axis.startMins), mins }
  }

  function handleDragStart({ active }: DragStartEvent) {
    const aid = String(active.id)
    if (isLunchId(aid)) {
      setActiveLunchBreak(true)
      setActiveId(null)
      setActiveSlot(null)
    } else {
      const num = Number(active.id)
      setActiveId(num)
      setActiveSlot(findActiveSlot(currentDay, num))
      setActiveLunchBreak(false)
    }
    setDropTarget(null)
    endScan()
  }

  function handleDragOver(event: DragOverEvent) {
    const fromId = findContainerId(currentDay, event.active.id)
    const target = resolveDropTarget(event, currentDay, bounds)

    // Lunch break belongs to its ring and can't cross columns
    if (isLunchId(String(event.active.id)) && target?.containerId !== fromId) {
      setDropTarget(null)
      return
    }

    setDropTarget(target)
  }

  function handleDragEnd(event: DragEndEvent) {
    const activeIdStr = String(event.active.id)
    const fromId = findContainerId(currentDay, event.active.id)
    const target = resolveDropTarget(event, currentDay, bounds)

    setActiveId(null)
    setActiveSlot(null)
    setActiveLunchBreak(false)
    setDropTarget(null)

    if (!fromId || !target) return

    let next: DayPlan
    let description: EditDescription
    if (isLunchId(activeIdStr)) {
      if (target.containerId !== fromId || target.mins === null) return
      const ringNum = ringNumFromLunchId(activeIdStr)
      next = applyLunchMove(currentDay, ringNum, target.mins, bounds.startMins)
      const ring = currentDay.rings.find(r => r.number === ringNum)
      const lunchBefore = ring?.lunchBreakPosition
      const lunchAfter = next.rings.find(r => r.number === ringNum)?.lunchBreakPosition
      // Dropped where it already was: nothing to record.
      if (lunchBefore !== undefined && lunchBefore === lunchAfter) return
      description = { title: 'Lunch break moved', detail: ring?.name }
    } else {
      const activeNum = Number(event.active.id)

      // For unassigned, target.index is a *display* index into the rendered
      // list, which still contains the dragged card. applyMove removes before
      // it inserts, so a downward move within the column needs one taken off.
      // Ring targets need no adjustment: timeToInsertIndex already excludes the
      // dragged slot, so its index is a model index already.
      let index = target.index
      if (target.containerId === 'unassigned' && fromId === 'unassigned') {
        const origIdx = (currentDay.unassigned ?? []).findIndex(c => c.number === activeNum)
        if (origIdx !== -1 && origIdx < index) index -= 1
      }

      const wasPinned = Boolean(findActiveSlot(currentDay, activeNum)?.pinnedStart)
      next = applyMove(currentDay, activeNum, fromId, target.containerId, index)

      // Dragging a pinned class moves its pin to where it was dropped, rather
      // than releasing it back to sequence timing. It is still reordered to the
      // matching index, so array order stays consistent with clock order — the
      // gap calculation pairs each class with its array neighbour.
      const pinnedAt = wasPinned && target.containerId.startsWith('ring-') && target.mins !== null
        ? formatMins(target.mins)
        : undefined
      if (pinnedAt) next = setPin(next, activeNum, pinnedAt)

      // Dropped back where it started (and, if pinned, at its old time):
      // the board is unchanged, so there is nothing to record or undo.
      const from = locateClass(currentDay, activeNum)
      const to = locateClass(next, activeNum)
      const samePlace = from && to && from.ringNumber === to.ringNumber && from.index === to.index
      const oldPin = findActiveSlot(currentDay, activeNum)?.pinnedStart
      if (samePlace && (!pinnedAt || pinnedAt === oldPin)) return

      description = describeClassMove(currentDay, next, activeNum)
      if (pinnedAt) {
        description = { ...description, detail: `${description.detail ?? ''}, pinned at ${pinnedAt}` }
      }
    }

    const updated = recalculateDayPlan(next, timing)
    commit(updated, description)
    // A drag normally needs no message, as the organiser sees the card land. It
    // can also end a shared walk for other classes, which is easy to miss.
    const walkLoss = walkLossText(currentDay, updated)
    if (walkLoss) {
      toast('Course walk no longer shared', {
        duration: 8000,
        description: walkLoss,
        action: { label: 'Undo', onClick: () => undoFromToast(updated) },
      })
    }
    // A completed drag also shows they know how to move a class.
    // dismissMoveHint()
  }

  function addRing() {
    const nextNum = currentDay.rings.length > 0
      ? Math.max(...currentDay.rings.map(r => r.number)) + 1
      : 1
    const newRing: Ring = {
      number: nextNum,
      name: `Ring ${nextNum}`,
      judge: '',
      startTime: '09:00',
      slots: [],
    }
    const updated = recalculateDayPlan(
      { ...currentDay, rings: [...currentDay.rings, newRing] },
      timing,
    )
    commit(updated, { title: `${newRing.name} added` })
    setEditingRing(newRing)
  }

  /**
   * Replace one ring's settings (name, judge, start time, lunch break) and
   * record the edit. `description` defaults to "<ring name> edited", as when
   * saved from the Edit ring dialog. Returns the edited day, so a caller can
   * offer an Undo for exactly that edit.
   */
  function saveRing(
    updated: Ring,
    description: EditDescription = { title: `${updated.name} edited` },
  ): DayPlan {
    const rings = currentDay.rings.map(r => r.number === updated.number ? updated : r)
    const next = recalculateDayPlan({ ...currentDay, rings }, timing)
    commit(next, description)
    return next
  }

  /**
   * Pin a class at the time it currently runs, or release it. Pinning is
   * deliberately a no-op on the board — it freezes the class where it already
   * is, so the act of pinning never moves anything.
   */
  function togglePin(ringNumber: number, classNumber: number) {
    const ring = currentDay.rings.find(r => r.number === ringNumber)
    const slot = (ring?.slots ?? []).find(s => s.class.number === classNumber)
    if (!ring || !slot) return

    const next = setPin(currentDay, classNumber, slot.pinnedStart ? undefined : slot.startTime)
    const updated = recalculateDayPlan(next, timing)
    commit(updated, {
      title: classLabel(slot.class),
      detail: slot.pinnedStart ? `Pin released in ${ring.name}` : `Pinned at ${slot.startTime} in ${ring.name}`,
    })
  }

  /**
   * Remove a ring from this day, returning its classes to Unassigned rather than
   * discarding them — a ring can hold most of a day's running, and there is no
   * other way to get those classes back. Undo (from the toast, the toolbar or
   * History) restores the ring with its running order.
   */
  function deleteRing(ring: Ring) {
    if (!currentDay.rings.some(r => r.number === ring.number)) return

    const classes = (ring.slots ?? []).map(s => s.class)
    const next = recalculateDayPlan({
      ...currentDay,
      rings: currentDay.rings.filter(r => r.number !== ring.number),
      unassigned: [...(currentDay.unassigned ?? []), ...classes],
    }, timing)

    const moved = classes.length > 0
      ? `${classes.length} class${classes.length !== 1 ? 'es' : ''} moved to Unassigned`
      : undefined
    commit(next, { title: `${ring.name} deleted`, detail: moved })

    toast(`${ring.name} deleted`, {
      duration: 8000,
      description: moved,
      action: { label: 'Undo', onClick: () => undoFromToast(next) },
    })
  }

  function dismissLunch(ring: Ring) {
    const next = saveRing(
      { ...ring, lunchBreakEnabled: false, lunchBreakPosition: undefined },
      { title: 'Lunch break removed', detail: ring.name },
    )
    toast('Lunch break removed', {
      duration: 5000,
      action: { label: 'Undo', onClick: () => undoFromToast(next) },
    })
  }

  return (
    // The app-wide provider opens tooltips instantly, which on a dense board
    // would fire under the cursor constantly and fight the scan dwell. A nested
    // provider overrides the delay for everything inside the board.
    <TooltipProvider delay={SCAN_DWELL_MS + 200}>
    <DndContext
      sensors={sensors}
      collisionDetection={collisionStrategy}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      {/* This day's controls, drawn into the plan page's single toolbar rather
          than in a row of their own above the board (see lib/ToolbarSlot.tsx).
          They still live here because they use this day's state. */}
      <ToolbarPortal>
        {totalClashes === 0 && (
          // Course green with a tick and the words, so the state is never green
          // alone. It describes this day's plan as it stands, not the show:
          // withdrawals and long courses can still cause clashes on the day.
          <span className="flex items-center gap-1 whitespace-nowrap text-sm font-medium text-ok">
            <CircleCheck aria-hidden="true" className="size-4" />
            No clashes
          </span>
        )}
        {totalClashes > 0 && (
          <>
            {/* The count is a button, not a dropdown: it opens a panel that appears
                away from it (beside the board on a wide window, under it on a
                narrower one), so it is drawn like the "Next clash" button beside
                it rather than as something that unfolds in place. The icon shows
                where the panel will open: on the right from 1280px (`xl:`), at the
                bottom below that. The button style already gives the pressed look
                while the panel is open (it reacts to `aria-expanded`).
                `aria-expanded` tells a screen reader whether the panel is open;
                `aria-controls` names the panel. */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    ref={clashToggleRef}
                    variant="outline"
                    onClick={() => {
                      setClashListOpen(open => !open)
                      setHistoryOpen(false)
                    }}
                    aria-expanded={clashListOpen}
                    aria-controls={clashListOpen ? 'clash-list' : undefined}
                  >
                    <ClashTag>{clashCountText(totalClashes)}</ClashTag>
                    <PanelRight aria-hidden="true" className="hidden text-muted-foreground xl:block" />
                    <PanelBottom aria-hidden="true" className="text-muted-foreground xl:hidden" />
                    <span className="sr-only">{clashListOpen ? 'Hide' : 'Show'} the list of clashes</span>
                  </Button>
                }
              />
              <TooltipContent>{clashListOpen ? 'Hide' : 'Show'} the list of clashes</TooltipContent>
            </Tooltip>
            <Button variant="outline" onClick={showNextClash} disabled={details.length === 0}>
              Next clash
              {/* Where "Next clash" has got to, e.g. "2 of 7", inside the
                  button so the toolbar does not shift when it appears. Shown
                  only while a pair is outlined on the board (the outline fades
                  after a few seconds), so it never lingers as a stale number. */}
              {focusedClassNums.size > 0 && clashCursor > 0 && details.length > 0 && (
                <span className="text-muted-foreground tabular-nums">
                  {((clashCursor - 1) % details.length) + 1}/{details.length}
                </span>
              )}
            </Button>
          </>
        )}

        {/* Sits beside the clash count because that is the number it moves.
            The wand says it works out a new order for you; the word beside
            it says what. */}
        <Button
          variant={totalClashes > 0 ? 'default' : 'outline'}
          onClick={() => setAutoOrderOpen(true)}
        >
          <WandSparkles aria-hidden="true" />
          Auto-order
        </Button>

        {/* Undo, Redo and the list of edits on this day. Icon buttons to keep
            the row short; each tooltip names the edit it would undo or redo
            and the keyboard shortcut. `aria-label` gives a screen reader the
            same words. */}
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="outline"
                  size="icon"
                  onClick={undo}
                  disabled={!undoEntry}
                  aria-label={undoEntry ? `Undo ${undoEntry.title}` : 'Undo'}
                >
                  <Undo2 aria-hidden="true" />
                </Button>
              }
            />
            <TooltipContent>
              {undoEntry ? `Undo: ${undoEntry.title}` : 'Nothing to undo'} ({UNDO_KEYS})
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="outline"
                  size="icon"
                  onClick={redo}
                  disabled={!redoEntry}
                  aria-label={redoEntry ? `Redo ${redoEntry.title}` : 'Redo'}
                >
                  <Redo2 aria-hidden="true" />
                </Button>
              }
            />
            <TooltipContent>
              {redoEntry ? `Redo: ${redoEntry.title}` : 'Nothing to redo'} ({REDO_KEYS})
            </TooltipContent>
          </Tooltip>
          <Button
            ref={historyToggleRef}
            variant="outline"
            onClick={() => {
              setHistoryOpen(open => !open)
              setClashListOpen(false)
            }}
            aria-expanded={historyOpen}
            aria-controls={historyOpen ? 'history-list' : undefined}
          >
            <History aria-hidden="true" />
            History
          </Button>
        </div>

        {/* Ring, class and entry counts for the day: reference figures, so
            they sit at the far end of the row (`ml-auto`) and are left out
            below 1024px wide (`lg:`) where the row has no room to spare. */}
        <span className="ml-auto hidden whitespace-nowrap text-sm text-muted-foreground tabular-nums lg:inline">
          {currentDay.rings.length} ring{currentDay.rings.length !== 1 ? 's' : ''}
          {' · '}
          {currentDay.rings.reduce((n, r) => n + (r.slots ?? []).length, 0)} classes
          {' · '}
          {currentDay.rings.reduce((n, r) =>
            n + (r.slots ?? []).reduce((m, s) => m + s.class.entries, 0), 0)} entries
        </span>
      </ToolbarPortal>

      {/* One slim line above the board: the first-visit hint on the left,
          the height key on the right (`ml-auto`). `min-h-8` keeps the line the
          height of the hint's button, so the board does not jump up when the
          hint goes. */}
      <div className="mb-2 flex min-h-8 shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
        {/* The hint shows only until the organiser has moved a class or
            pressed "Got it"; after that it is gone for good. */}
        {!moveHintDismissed && (
          <p className="flex items-center gap-2 text-sm">
            Drag a class, or select it and choose Move.
            <Button size="sm" variant="outline" onClick={dismissMoveHint}>
              Got it
            </Button>
          </p>
        )}
        <HeightKey className="ml-auto" />
      </div>

      {/* Always present, even when empty: a screen reader only speaks changes
          to a live region that already existed on the page. */}
      <div role="status" className="sr-only">{announcement}</div>

      {/* The working area: the board, plus the clash list when it is open.
          From 1536px wide (`2xl:`) they sit side by side (`2xl:flex-row`). On a
          narrower window the list does not take width from the board: it floats
          over the right-hand edge as a drawer, so the cards keep their full
          width and opening it does not reflow anything. `relative` anchors that
          drawer. */}
      <div className="relative flex min-h-0 flex-1 flex-col gap-3 2xl:flex-row">
      {/* The board is its own scroll viewport in both axes, which is what lets
          the time gutter stick left and the ring headers stick top. Page-level
          scrolling would leave them anchored to a box that never scrolls. */}
      <div
        ref={boardRef}
        onPointerMove={handleBoardPointerMove}
        onPointerLeave={endScan}
        // Pressing is the start of a drag, not a scan — drop the line straight
        // away rather than waiting for dnd-kit's 6px activation threshold.
        onPointerDown={endScan}
        // While a list (clashes or history) floats over the board, cards scrolled into view (by
        // "Next clash" or a list row) stop 21rem short of the right edge, so
        // they land beside the drawer and not underneath it. `scroll-mr-*` is
        // "scroll margin right", used by `scrollIntoView`.
        className={[
          'min-h-0 min-w-0 flex-1 overflow-auto pb-4',
          (clashListOpen && details.length > 0) || historyOpen
            ? '[&_[data-class-number]]:scroll-mr-[21rem] 2xl:[&_[data-class-number]]:scroll-mr-0'
            : '',
        ].join(' ')}
      >
        <div className="flex gap-4 items-start min-w-full">
          {/* Left rail: Unassigned and the time gutter pinned together as one
              sticky unit. Sticking them separately would leave the flex gap
              between them transparent, and ring cards would scroll through the
              seam. z-40 keeps the rail above the ring headers' own z-20. */}
          <div className="sticky left-0 z-40 flex gap-4 bg-background">
            <UnassignedColumn
              classes={currentDay.unassigned ?? []}
              dropIndex={dropTarget?.containerId === 'unassigned' ? dropTarget.index : null}
              onClassesChange={unassigned => commit({ ...currentDay, unassigned }, { title: 'Unassigned reordered' })}
              rings={moveTargets}
              onMoveClass={moveClass}
            />
            <TimeAxis bounds={bounds} scanMins={scanMins} />
          </div>

          {currentDay.rings.map((ring) => (
            <RingColumn
              key={ring.number}
              ring={ring}
              clashes={currentDay.clashes ?? []}
              details={details}
              focusedClassNums={focusedClassNums}
              timing={timing}
              bounds={bounds}
              dropAtMins={
                dropTarget?.containerId === `ring-${ring.number}` ? dropTarget.mins : null
              }
              scanMins={scanMins}
              onEditRing={setEditingRing}
              onDismissLunch={dismissLunch}
              onTogglePin={togglePin}
              allRings={moveTargets}
              onMoveClass={moveClass}
            />
          ))}

          {/* Add ring button — aligned with the ring headers' top padding */}
          <div className="flex-shrink-0 w-40 flex items-start sticky top-0">
            <Button
              variant="outline"
              className="w-full gap-2 border-dashed text-muted-foreground"
              onClick={addRing}
            >
              <PlusCircle size={15} />
              Add ring
            </Button>
          </div>
        </div>
      </div>


      {clashListOpen && details.length > 0 && (
        <ClashList
          id="clash-list"
          details={details}
          onSelect={d => {
            showClash(d)
            // "Next clash" carries on from the pair just chosen, instead of
            // starting again from the first and repeating it.
            setClashCursor(details.indexOf(d) + 1)
          }}
          onClose={() => {
            setClashListOpen(false)
            clashToggleRef.current?.focus()
          }}
        />
      )}

      {historyOpen && (
        <HistoryList
          id="history-list"
          history={history}
          onGoTo={goToHistory}
          onClose={() => {
            setHistoryOpen(false)
            historyToggleRef.current?.focus()
          }}
        />
      )}

      </div>

      {/* Drag overlay — follows the cursor */}
      <DragOverlay>
        {activeSlot && (
          <div className="w-56 shadow-lg rotate-1 opacity-95">
            <ClassCardDisplay
              slot={activeSlot}
              isClash={false}
            />
          </div>
        )}
        {activeLunchBreak && (
          <div className="w-56 shadow-lg rotate-1 opacity-95">
            {/* The same slip as the lunch break on the board (RingColumn.tsx). */}
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-card border-2 border-dashed border-muted-foreground select-none">
              <Coffee aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={2.4} />
              <span className="text-xs font-bold text-foreground flex-1">Lunch break</span>
            </div>
          </div>
        )}
      </DragOverlay>

      <RingEditDialog
        ring={editingRing}
        timing={timing}
        onSave={saveRing}
        onDelete={deleteRing}
        onClose={() => setEditingRing(null)}
      />

      {/* Fed currentDay rather than the day prop so the proposal is solved
          against the board as it now stands, including unsaved drags. */}
      {autoOrderOpen && <AutoOrderPanel
        onClose={() => setAutoOrderOpen(false)}
        day={currentDay}
        timing={timing}
        onApply={next => commit(next, { title: 'Auto-order applied' })}
        onUndo={undo}
      />}

    </DndContext>
    </TooltipProvider>
  )
}
