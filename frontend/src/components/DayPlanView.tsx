import { useState, useEffect, useMemo } from 'react'
import { toast } from 'sonner'
import { PlusCircle } from 'lucide-react'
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
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { Button } from '@/components/ui/button'
import type { DayPlan, TimingConfig, ClassSlot, Class, Ring } from '../types'
import { recalculateDayPlan } from '../lib/timing'
import {
  dayBounds,
  offsetToMins,
  snapMins,
  timeToInsertIndex,
  lunchPositionForTime,
  RING_HEADER_PX,
  type DayBounds,
} from '../lib/timeAxis'
import { ClassCardDisplay } from './ClassCard'
import RingColumn from './RingColumn'
import UnassignedColumn from './UnassignedColumn'
import RingEditDialog from './RingEditDialog'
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
  const [editingRing, setEditingRing] = useState<Ring | null>(null)

  // Sync when parent updates (but not mid-drag)
  useEffect(() => {
    if (activeId === null && !activeLunchBreak) setCurrentDay(day)
  }, [day, activeId, activeLunchBreak])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const bounds = useMemo(
    () => dayBounds(currentDay.rings, timing),
    [currentDay.rings, timing],
  )

  const totalClashes = currentDay.clashes?.length ?? 0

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
      next = applyMove(currentDay, Number(event.active.id), fromId, target.containerId, target.index)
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
    <DndContext
      sensors={sensors}
      collisionDetection={collisionStrategy}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      {/* Stats bar */}
      <div className="flex items-center gap-6 text-sm text-muted-foreground">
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
      </div>

      {/* Scroll viewport → inner flex row */}
      <div className="overflow-x-auto pb-4 mt-4">
        <div className="flex gap-4 items-start w-max min-w-full">
          <UnassignedColumn
            classes={currentDay.unassigned ?? []}
            dropIndex={dropTarget?.containerId === 'unassigned' ? dropTarget.index : null}
            onClassesChange={unassigned => onDayChange({ ...currentDay, unassigned })}
          />

          <TimeAxis bounds={bounds} />

          {currentDay.rings.map((ring, i) => (
            <RingColumn
              key={ring.number}
              ring={ring}
              clashes={currentDay.clashes ?? []}
              timing={timing}
              bounds={bounds}
              dropAtMins={
                dropTarget?.containerId === `ring-${ring.number}` ? dropTarget.mins : null
              }
              onRingChange={updated => {
                const rings = [...currentDay.rings]
                rings[i] = updated
                onDayChange({ ...currentDay, rings })
              }}
              onEditRing={setEditingRing}
              onDismissLunch={dismissLunch}
            />
          ))}

          {/* Add ring button */}
          <div
            className="min-w-[220px] flex-shrink-0 w-56 flex items-start"
            style={{ paddingTop: RING_HEADER_PX - 72 }}
          >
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
        onClose={() => setEditingRing(null)}
      />

    </DndContext>
  )
}
