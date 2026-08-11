import { Pencil } from 'lucide-react'
import { useDroppable, useDraggable } from '@dnd-kit/core'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ClassSlot, Ring, Clash, TimingConfig } from '../types'
import {
  axisTicks,
  durationToHeight,
  formatMins,
  lunchWindow,
  minsToOffset,
  type LunchWindow,
  timeToOffset,
  PX_PER_MIN,
  RING_HEADER_PX,
  type DayBounds,
} from '../lib/timeAxis'
import ClassCard from './ClassCard'

interface Props {
  ring: Ring
  clashes: Clash[]
  timing: TimingConfig
  bounds: DayBounds
  /** Snapped time the active drag would land at, when this ring is the target. */
  dropAtMins: number | null
  onRingChange: (ring: Ring) => void
  onEditRing: (ring: Ring) => void
  onDismissLunch: (ring: Ring) => void
}

function lunchBreakId(ringNum: number): string {
  return `lunch-break-${ringNum}`
}

const HEIGHT_COLORS: Record<string, string> = {
  Large:        'border-l-blue-500',
  Medium:       'border-l-green-600',
  Small:        'border-l-orange-500',
  Intermediate: 'border-l-purple-500',
  Anysize:      'border-l-slate-400',
}

interface PlacedSlot {
  slot: ClassSlot
  top: number
  height: number
}

/**
 * Position every slot on the ring's timeline. Cards shorter than MIN_CARD_PX are
 * clamped up for grabbability, so trim any card that would then run into what
 * follows it — the next class, or the lunch block. The timeline must never show
 * a collision the schedule doesn't have.
 */
function placeSlots(
  slots: ClassSlot[],
  dayStartMins: number,
  lunch: LunchWindow | null,
  lunchTop: number,
): PlacedSlot[] {
  const placed: PlacedSlot[] = slots
    .filter(s => s.startTime)
    .map(slot => ({
      slot,
      top: timeToOffset(slot.startTime, dayStartMins),
      height: durationToHeight(slot.startTime, slot.endTime),
    }))

  const lunchFollows = lunch ? slots[lunch.afterIndex]?.class.number : undefined

  for (let i = 0; i < placed.length; i++) {
    const next = placed[i + 1]?.top
    const ceiling = placed[i].slot.class.number === lunchFollows
      ? Math.min(next ?? lunchTop, lunchTop)
      : next
    if (ceiling === undefined) continue

    const available = ceiling - placed[i].top - 2
    if (available > 8) placed[i].height = Math.min(placed[i].height, available)
  }

  return placed
}

function LunchBreakBlock({
  ringNumber, top, height, onDismiss,
}: {
  ringNumber: number
  top: number
  height: number
  onDismiss: () => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lunchBreakId(ringNumber) })

  return (
    <div
      ref={setNodeRef}
      style={{ position: 'absolute', top, height, left: 0, right: 0, opacity: isDragging ? 0.35 : 1 }}
      {...attributes}
      {...listeners}
      className="cursor-grab active:cursor-grabbing"
    >
      <div className="h-full overflow-hidden flex items-center gap-1.5 px-2 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 select-none">
        <span className="text-xs">☀️</span>
        <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex-1 truncate">Lunch break</span>
        <button
          type="button"
          onPointerDown={e => e.stopPropagation()}
          onClick={onDismiss}
          className="text-amber-500 hover:text-amber-700 dark:text-amber-500 dark:hover:text-amber-300 leading-none"
          aria-label="Remove lunch break"
        >
          ×
        </button>
      </div>
    </div>
  )
}

export default function RingColumn({
  ring, clashes, timing, bounds, dropAtMins, onEditRing, onDismissLunch,
}: Props) {
  const slots = ring.slots ?? []
  const totalEntries = slots.reduce((n, s) => n + s.class.entries, 0)

  const { setNodeRef, isOver } = useDroppable({ id: `ring-${ring.number}` })

  const clashingClassNums = new Set<number>()
  for (const c of clashes) {
    if (c.ringA === ring.number) clashingClassNums.add(c.classA)
    if (c.ringB === ring.number) clashingClassNums.add(c.classB)
  }

  const lunch = lunchWindow(ring, timing, bounds.startMins)
  const lunchTop = lunch ? minsToOffset(lunch.startMins, bounds.startMins) : 0
  const placed = placeSlots(slots, bounds.startMins, lunch, lunchTop)
  const ticks = axisTicks(bounds)

  return (
    <div className="min-w-[220px] flex-shrink-0 w-56">
      <Card className="gap-0 py-0">
        <div
          className="flex flex-col justify-start px-4 pt-4 pb-2 overflow-hidden"
          style={{ height: RING_HEADER_PX }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-semibold text-sm">{ring.name}</h3>
              {ring.judge && (
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{ring.judge}</p>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Badge variant="secondary" className="text-xs">{totalEntries} runs</Badge>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => onEditRing(ring)}
              >
                <Pencil size={12} />
              </Button>
            </div>
          </div>
          {ring.startTime && (
            <p className="text-xs text-muted-foreground mt-auto">Start: {ring.startTime}</p>
          )}
        </div>

        <div
          ref={setNodeRef}
          data-ring-body=""
          className={[
            'relative rounded-b-xl transition-colors',
            isOver ? 'bg-muted/40' : '',
          ].join(' ')}
          style={{ height: bounds.heightPx }}
        >
          {/* Gridlines — shared tick times, so rows line up across every ring */}
          <div className="absolute inset-0 pointer-events-none">
            {ticks.map(tick => (
              <div
                key={tick.mins}
                data-tick={tick.mins}
                className={[
                  'absolute left-0 right-0 border-t',
                  tick.isHour ? 'border-border' : 'border-border/40',
                ].join(' ')}
                style={{ top: minsToOffset(tick.mins, bounds.startMins) }}
              />
            ))}
          </div>

          {/* Cards layer */}
          <div className="absolute inset-0 px-2">
            {placed.length === 0 && (
              <div
                className="absolute left-2 right-2 border-2 border-dashed border-border rounded-md h-12 flex items-center justify-center"
                style={{ top: Math.max(0, timeToOffset(ring.startTime ?? '09:00', bounds.startMins)) }}
              >
                <span className="text-xs text-muted-foreground">Drop here</span>
              </div>
            )}

            {placed.map(({ slot, top, height }) => (
              <ClassCard
                key={slot.class.number}
                slot={slot}
                isClash={clashingClassNums.has(slot.class.number)}
                heightColor={HEIGHT_COLORS[slot.class.height] ?? 'border-l-slate-300'}
                top={top}
                height={height}
              />
            ))}

            {lunch && (
              <LunchBreakBlock
                ringNumber={ring.number}
                top={lunchTop}
                height={Math.max(18, lunch.durationMins * PX_PER_MIN)}
                onDismiss={() => onDismissLunch(ring)}
              />
            )}

            {dropAtMins !== null && (
              <div
                className="absolute left-2 right-2 pointer-events-none z-10 flex items-center"
                style={{ top: minsToOffset(dropAtMins, bounds.startMins) }}
              >
                <span className="h-0.5 flex-1 bg-primary rounded-full" />
                <span className="ml-1 px-1 rounded bg-primary text-primary-foreground text-[10px] font-mono leading-tight">
                  {formatMins(dropAtMins)}
                </span>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}
