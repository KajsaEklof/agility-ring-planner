import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { PlusCircle } from 'lucide-react'
import {
  DndContext,
  DragOverlay,
  closestCorners,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { Button } from '@/components/ui/button'
import type { DayPlan, TimingConfig, ClassSlot, Class, Ring } from '../types'
import { recalculateDayPlan } from '../lib/timing'
import { ClassCardDisplay } from './ClassCard'
import RingColumn, { buildMixed, lunchBreakId } from './RingColumn'
import UnassignedColumn from './UnassignedColumn'
import RingEditDialog from './RingEditDialog'

interface Props {
  day: DayPlan
  timing: TimingConfig
  onDayChange: (day: DayPlan) => void
}

// ---- helpers ----------------------------------------------------------------

type ContainerId = string // "ring-N" | "unassigned"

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

// Reorder within a ring using the mixed (class + lunch break) item list.
function reorderRing(
  day: DayPlan,
  activeId: string,
  overId: string,
  containerId: ContainerId,
  timing: TimingConfig,
): DayPlan {
  if (!containerId.startsWith('ring-')) return day
  const rn = parseInt(containerId.split('-')[1])

  return {
    ...day,
    rings: day.rings.map(r => {
      if (r.number !== rn) return r

      const lunchActive = r.lunchBreakEnabled !== false && (timing.lunchBreakMins ?? 0) > 0
      const mixed = buildMixed(r, lunchActive)
      const lid = lunchBreakId(r.number)

      const fromIdx = mixed.findIndex(item =>
        item.type === 'lunch' ? lid === activeId : String(item.slot.class.number) === activeId
      )
      const toIdx = mixed.findIndex(item =>
        item.type === 'lunch' ? lid === overId : String(item.slot.class.number) === overId
      )
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return r

      const newMixed = arrayMove(mixed, fromIdx, toIdx)
      const newSlots = newMixed.filter(item => item.type === 'class').map(item => item.slot)

      // Derive new lunchBreakPosition from where the lunch card landed in the mixed list.
      // lunchBreakPosition = index in slots[] after which the lunch break sits.
      let newLunchPos: number | undefined = r.lunchBreakPosition
      if (lunchActive) {
        const lunchMixedIdx = newMixed.findIndex(item => item.type === 'lunch')
        if (lunchMixedIdx >= 0) {
          const classCountBefore = newMixed.slice(0, lunchMixedIdx).filter(i => i.type === 'class').length
          newLunchPos = Math.max(0, classCountBefore - 1)
        }
      }

      return { ...r, slots: newSlots, lunchBreakPosition: newLunchPos }
    }),
  }
}

// Move a class cross-ring, adjusting lunchBreakPosition on both ends.
function moveItem(
  day: DayPlan,
  classNum: number,
  fromId: ContainerId,
  toId: ContainerId,
  overId: number | string,
  timing: TimingConfig,
): DayPlan {
  const overStr = String(overId)
  const overIsLunch = isLunchId(overStr)
  const overNum = overIsLunch ? NaN : Number(overId)

  let movingClass: Class | undefined
  let movingSlot: ClassSlot | undefined
  let rings = day.rings
  let unassigned = day.unassigned ?? []

  // Remove from source
  if (fromId.startsWith('ring-')) {
    const rn = parseInt(fromId.split('-')[1])
    rings = rings.map(r => {
      if (r.number !== rn) return r
      const slot = (r.slots ?? []).find(s => s.class.number === classNum)
      movingSlot = slot
      movingClass = slot?.class
      const oldSlots = r.slots ?? []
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

      let insertIdx: number
      if (overIsLunch) {
        // Dropping on the lunch break card → insert just before it
        insertIdx = r.lunchBreakPosition !== undefined
          ? Math.min(r.lunchBreakPosition + 1, slots.length)
          : slots.length
      } else {
        const idx = isNaN(overNum) ? -1 : slots.findIndex(s => s.class.number === overNum)
        insertIdx = idx >= 0 ? idx : slots.length
      }

      slots.splice(insertIdx, 0, newSlot)

      let newLunchPos = r.lunchBreakPosition
      if (newLunchPos !== undefined && insertIdx <= newLunchPos) {
        newLunchPos = newLunchPos + 1
      }

      return { ...r, slots, lunchBreakPosition: newLunchPos }
    })
  } else {
    const overIdx = isNaN(overNum) ? -1 : unassigned.findIndex(c => c.number === overNum)
    const next = [...unassigned]
    if (overIdx >= 0) next.splice(overIdx, 0, movingClass)
    else next.push(movingClass)
    unassigned = next
  }

  return { ...day, rings, unassigned }
}

function reorderInContainer(
  day: DayPlan,
  activeNum: number,
  overNum: number,
  containerId: ContainerId,
): DayPlan {
  if (activeNum === overNum) return day
  const ua = day.unassigned ?? []
  const from = ua.findIndex(c => c.number === activeNum)
  const to = ua.findIndex(c => c.number === overNum)
  if (from < 0 || to < 0) return day
  return { ...day, unassigned: arrayMove(ua, from, to) }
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
  const [editingRing, setEditingRing] = useState<Ring | null>(null)

  // Sync when parent updates (but not mid-drag)
  useEffect(() => {
    if (activeId === null && !activeLunchBreak) setCurrentDay(day)
  }, [day, activeId, activeLunchBreak])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const totalClashes = currentDay.clashes?.length ?? 0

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
  }

  function handleDragOver({ active, over }: DragOverEvent) {
    if (!over || active.id === over.id) return
    const activeStr = String(active.id)
    const fromId = findContainerId(currentDay, active.id)
    const toId = findContainerId(currentDay, over.id)
    if (!fromId || !toId) return

    // Lunch break can't cross rings
    if (isLunchId(activeStr) && fromId !== toId) return

    if (fromId !== toId) {
      // Cross-ring class move
      setCurrentDay(prev => moveItem(prev, Number(active.id), fromId, toId, over.id, timing))
    } else if (fromId.startsWith('ring-')) {
      // Within-ring reorder — handles both class↔class and class↔lunch
      setCurrentDay(prev => reorderRing(prev, activeStr, String(over.id), fromId, timing))
    } else {
      // Within-unassigned reorder
      const overNum = Number(over.id)
      if (!isNaN(overNum)) {
        setCurrentDay(prev => reorderInContainer(prev, Number(active.id), overNum, fromId))
      }
    }
  }

  function handleDragEnd({ over }: DragEndEvent) {
    setActiveId(null)
    setActiveSlot(null)
    setActiveLunchBreak(false)
    if (!over) {
      setCurrentDay(day) // revert on cancel
      return
    }
    const updated = recalculateDayPlan(currentDay, timing)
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
      collisionDetection={closestCorners}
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
            onClassesChange={unassigned => onDayChange({ ...currentDay, unassigned })}
          />
          {currentDay.rings.map((ring, i) => (
            <RingColumn
              key={ring.number}
              ring={ring}
              clashes={currentDay.clashes ?? []}
              timing={timing}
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
          <div className="min-w-[220px] flex-shrink-0 w-56 flex items-start pt-1">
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
            <div className="my-1.5 flex items-center gap-2 px-2 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 select-none">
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
