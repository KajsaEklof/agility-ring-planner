import { useState, useEffect, useRef } from 'react'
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
import RingColumn from './RingColumn'
import UnassignedColumn from './UnassignedColumn'
import RingEditDialog from './RingEditDialog'

interface Props {
  day: DayPlan
  timing: TimingConfig
  onDayChange: (day: DayPlan) => void
}

// ---- helpers ----------------------------------------------------------------

type ContainerId = string // "ring-N" | "unassigned"

function findContainerId(day: DayPlan, id: number | string): ContainerId | null {
  if (typeof id === 'string' && (id.startsWith('ring-') || id === 'unassigned')) return id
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

function moveItem(
  day: DayPlan,
  classNum: number,
  fromId: ContainerId,
  toId: ContainerId,
  overId: number | string,
): DayPlan {
  const overNum = typeof overId === 'string' ? NaN : Number(overId)

  // Remove from source
  let movingClass: Class | undefined
  let movingSlot: ClassSlot | undefined
  let rings = day.rings
  let unassigned = day.unassigned ?? []

  if (fromId.startsWith('ring-')) {
    const rn = parseInt(fromId.split('-')[1])
    rings = rings.map(r => {
      if (r.number !== rn) return r
      const slot = (r.slots ?? []).find(s => s.class.number === classNum)
      movingSlot = slot
      movingClass = slot?.class
      return { ...r, slots: (r.slots ?? []).filter(s => s.class.number !== classNum) }
    })
  } else {
    movingClass = unassigned.find(c => c.number === classNum)
    unassigned = unassigned.filter(c => c.number !== classNum)
  }

  if (!movingClass) return day

  // Insert into target
  const newSlot: ClassSlot = movingSlot ?? { class: movingClass, startTime: '', endTime: '', gapMins: 0 }

  if (toId.startsWith('ring-')) {
    const rn = parseInt(toId.split('-')[1])
    rings = rings.map(r => {
      if (r.number !== rn) return r
      const slots = [...(r.slots ?? [])]
      const overIdx = isNaN(overNum) ? -1 : slots.findIndex(s => s.class.number === overNum)
      if (overIdx >= 0) slots.splice(overIdx, 0, newSlot)
      else slots.push(newSlot)
      return { ...r, slots }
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

  if (containerId.startsWith('ring-')) {
    const rn = parseInt(containerId.split('-')[1])
    const rings = day.rings.map(r => {
      if (r.number !== rn) return r
      const slots = r.slots ?? []
      const from = slots.findIndex(s => s.class.number === activeNum)
      const to = slots.findIndex(s => s.class.number === overNum)
      if (from < 0 || to < 0) return r
      return { ...r, slots: arrayMove(slots, from, to) }
    })
    return { ...day, rings }
  } else {
    const ua = day.unassigned ?? []
    const from = ua.findIndex(c => c.number === activeNum)
    const to = ua.findIndex(c => c.number === overNum)
    if (from < 0 || to < 0) return day
    return { ...day, unassigned: arrayMove(ua, from, to) }
  }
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
  const [editingRing, setEditingRing] = useState<Ring | null>(null)
  const [undoRing, setUndoRing] = useState<Ring | null>(null)
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Sync when parent updates (but not mid-drag)
  useEffect(() => {
    if (activeId === null) setCurrentDay(day)
  }, [day, activeId])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const totalClashes = currentDay.clashes?.length ?? 0

  function handleDragStart({ active }: DragStartEvent) {
    const num = Number(active.id)
    setActiveId(num)
    setActiveSlot(findActiveSlot(currentDay, num))
  }

  function handleDragOver({ active, over }: DragOverEvent) {
    if (!over || active.id === over.id) return
    const fromId = findContainerId(currentDay, active.id)
    const toId = findContainerId(currentDay, over.id)
    if (!fromId || !toId) return

    if (fromId !== toId) {
      setCurrentDay(prev => moveItem(prev, Number(active.id), fromId, toId, over.id))
    } else {
      const overNum = Number(over.id)
      if (!isNaN(overNum)) {
        setCurrentDay(prev => reorderInContainer(prev, Number(active.id), overNum, fromId))
      }
    }
  }

  function handleDragEnd({ over }: DragEndEvent) {
    setActiveId(null)
    setActiveSlot(null)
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
    setUndoRing(ring)
    if (undoTimer.current) clearTimeout(undoTimer.current)
    undoTimer.current = setTimeout(() => setUndoRing(null), 5000)
    saveRing({ ...ring, lunchBreakEnabled: false })
  }

  function undoDismiss() {
    if (!undoRing) return
    if (undoTimer.current) clearTimeout(undoTimer.current)
    saveRing({ ...undoRing, lunchBreakEnabled: undoRing.lunchBreakEnabled ?? true })
    setUndoRing(null)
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
      </DragOverlay>

      <RingEditDialog
        ring={editingRing}
        timing={timing}
        onSave={saveRing}
        onClose={() => setEditingRing(null)}
      />

      {/* Undo toast — bottom right */}
      {undoRing && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-lg border bg-background px-4 py-3 shadow-lg text-sm">
          <span className="text-muted-foreground">Lunch break removed</span>
          <button
            type="button"
            onClick={undoDismiss}
            className="font-medium text-primary hover:underline"
          >
            Undo
          </button>
        </div>
      )}
    </DndContext>
  )
}
