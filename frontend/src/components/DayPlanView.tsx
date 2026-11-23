import { useState, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { PlusCircle, Sparkles } from 'lucide-react'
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
import { TooltipProvider } from '@/components/ui/tooltip'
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
import RingColumn from './RingColumn'
import UnassignedColumn from './UnassignedColumn'
import RingEditDialog from './RingEditDialog'
import AutoOrderPanel from './AutoOrderPanel'
import TimeAxis from './TimeAxis'

interface Props {
  day: DayPlan
  timing: TimingConfig
  onDayChange: (day: DayPlan) => void
}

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
 * ends. Times are not written here — recalculateDayPlan derives them from the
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

  return { ...day, rings, unassigned }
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

const HEIGHT_COLORS: Record<string, string> = {
  Large:        'border-l-blue-500',
  Medium:       'border-l-green-600',
  Small:        'border-l-orange-500',
  Intermediate: 'border-l-purple-500',
  Anysize:      'border-l-slate-400',
}

export default function DayPlanView({ day, timing, onDayChange }: Props) {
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

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  )

  const bounds = useMemo(
    () => dayBounds(currentDay.rings, timing),
    [currentDay.rings, timing],
  )

  const totalClashes = currentDay.clashes?.length ?? 0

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
    if (isLunchId(activeIdStr)) {
      if (target.containerId !== fromId || target.mins === null) return
      next = applyLunchMove(currentDay, ringNumFromLunchId(activeIdStr), target.mins, bounds.startMins)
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
      if (wasPinned && target.containerId.startsWith('ring-') && target.mins !== null) {
        next = setPin(next, activeNum, formatMins(target.mins))
      }
    }

    const updated = recalculateDayPlan(next, timing)
    setCurrentDay(updated)
    onDayChange(updated)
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
    setCurrentDay(updated)
    onDayChange(updated)
    setEditingRing(newRing)
  }

  function saveRing(updated: Ring) {
    const rings = currentDay.rings.map(r => r.number === updated.number ? updated : r)
    const next = recalculateDayPlan({ ...currentDay, rings }, timing)
    setCurrentDay(next)
    onDayChange(next)
  }

  /**
   * Pin a class at the time it currently runs, or release it. Pinning is
   * deliberately a no-op on the board — it freezes the class where it already
   * is, so the act of pinning never moves anything.
   */
  function togglePin(ringNumber: number, classNumber: number) {
    const ring = currentDay.rings.find(r => r.number === ringNumber)
    const slot = (ring?.slots ?? []).find(s => s.class.number === classNumber)
    if (!slot) return

    const next = setPin(currentDay, classNumber, slot.pinnedStart ? undefined : slot.startTime)
    const updated = recalculateDayPlan(next, timing)
    setCurrentDay(updated)
    onDayChange(updated)
  }

  /**
   * Remove a ring from this day, returning its classes to Unassigned rather than
   * discarding them — a ring can hold most of a day's running, and there is no
   * other way to get those classes back.
   */
  function deleteRing(ring: Ring) {
    const index = currentDay.rings.findIndex(r => r.number === ring.number)
    if (index === -1) return

    const classes = (ring.slots ?? []).map(s => s.class)
    const next = recalculateDayPlan({
      ...currentDay,
      rings: currentDay.rings.filter(r => r.number !== ring.number),
      unassigned: [...(currentDay.unassigned ?? []), ...classes],
    }, timing)

    setCurrentDay(next)
    onDayChange(next)

    toast(`${ring.name} deleted`, {
      duration: 8000,
      description: classes.length > 0
        ? `${classes.length} class${classes.length !== 1 ? 'es' : ''} moved to Unassigned`
        : undefined,
      action: { label: 'Undo', onClick: () => restoreRing(ring, index) },
    })
  }

  function restoreRing(ring: Ring, index: number) {
    const day = dayRef.current

    // Any of the ring's classes that have since been placed elsewhere stay where
    // they are now, so undo can never duplicate a class into two rings.
    const placed = new Set(
      day.rings.flatMap(r => (r.slots ?? []).map(s => s.class.number)),
    )
    const slots = (ring.slots ?? []).filter(s => !placed.has(s.class.number))
    const restoredNums = new Set(slots.map(s => s.class.number))

    const rings = [...day.rings]
    rings.splice(Math.min(index, rings.length), 0, { ...ring, slots })

    const restored = recalculateDayPlan({
      ...day,
      rings,
      unassigned: (day.unassigned ?? []).filter(c => !restoredNums.has(c.number)),
    }, timing)

    setCurrentDay(restored)
    onDayChange(restored)
  }

  function dismissLunch(ring: Ring) {
    saveRing({ ...ring, lunchBreakEnabled: false, lunchBreakPosition: undefined })
    toast('Lunch break removed', {
      duration: 5000,
      action: {
        label: 'Undo',
        onClick: () => saveRing({ ...ring, lunchBreakEnabled: ring.lunchBreakEnabled ?? true }),
      },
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
      {/* Stats bar */}
      <div className="flex items-center gap-6 text-sm text-muted-foreground shrink-0">
        <span>{currentDay.rings.length} ring{currentDay.rings.length !== 1 ? 's' : ''}</span>
        <span>
          {currentDay.rings.reduce((n, r) => n + (r.slots ?? []).length, 0)} classes
        </span>
        <span>
          {currentDay.rings.reduce((n, r) =>
            n + (r.slots ?? []).reduce((m, s) => m + s.class.entries, 0), 0)} entries
        </span>
        {totalClashes > 0 && (
          <span className="text-destructive font-medium">
            {totalClashes} clash{totalClashes !== 1 ? 'es' : ''}
          </span>
        )}

        {/* Sits beside the clash count because that is the number it moves. */}
        <Button
          size="sm"
          variant={totalClashes > 0 ? 'default' : 'outline'}
          className="ml-auto"
          onClick={() => setAutoOrderOpen(true)}
        >
          <Sparkles size={14} />
          Auto-order
        </Button>
      </div>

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
        className="flex-1 min-h-0 overflow-auto pb-4 mt-4"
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
              onClassesChange={unassigned => onDayChange({ ...currentDay, unassigned })}
            />
            <TimeAxis bounds={bounds} scanMins={scanMins} />
          </div>

          {currentDay.rings.map((ring) => (
            <RingColumn
              key={ring.number}
              ring={ring}
              clashes={currentDay.clashes ?? []}
              timing={timing}
              bounds={bounds}
              dropAtMins={
                dropTarget?.containerId === `ring-${ring.number}` ? dropTarget.mins : null
              }
              scanMins={scanMins}
              onEditRing={setEditingRing}
              onDismissLunch={dismissLunch}
              onTogglePin={togglePin}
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

      {/* Drag overlay — follows the cursor */}
      <DragOverlay>
        {activeSlot && (
          <div className="w-56 shadow-lg rotate-1 opacity-95">
            <ClassCardDisplay
              slot={activeSlot}
              isClash={false}
              heightColor={HEIGHT_COLORS[activeSlot.class.height] ?? 'border-l-slate-300'}
            />
          </div>
        )}
        {activeLunchBreak && (
          <div className="w-56 shadow-lg rotate-1 opacity-95">
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 select-none">
              <span className="text-xs">☀️</span>
              <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex-1">Lunch break</span>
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
        onDayChange={next => { setCurrentDay(next); onDayChange(next) }}
      />}

    </DndContext>
    </TooltipProvider>
  )
}
