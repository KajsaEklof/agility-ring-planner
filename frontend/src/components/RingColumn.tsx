import { Coffee, EllipsisVertical, Footprints, X } from 'lucide-react'
import { useDroppable, useDraggable } from '@dnd-kit/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import type { ClassSlot, Ring, Clash, TimingConfig } from '../types'
import {
  axisTicks,
  durationToHeight,
  formatMins,
  isRunningAt,
  lunchWindow,
  minsToOffset,
  timeToOffset,
  COLUMN_MIN_PX,
  PX_PER_MIN,
  RING_HEADER_PX,
  type DayBounds,
} from '../lib/timeAxis'
import { clashSentenceFor, type ClashDetail } from '../lib/clashes'
import { suggestedWalks, walkOptions, walkRange } from '../lib/walks'
import ClassCard, { type Emphasis } from './ClassCard'
import type { MoveAction, MoveTargetRing } from './MoveMenu'
import { classLabel } from '../lib/classLabel'

interface Props {
  ring: Ring
  clashes: Clash[]
  /** The same clashes in readable form, used to say what each card clashes with. */
  details: ClashDetail[]
  /** Class numbers the clash list is currently pointing at; their cards get a heavy outline. */
  focusedClassNums: ReadonlySet<number>
  timing: TimingConfig
  bounds: DayBounds
  /** Snapped time the active drag would land at, when this ring is the target. */
  dropAtMins: number | null
  /** Time the scan has settled on, shared across every ring. Drives both the
   *  hairline and card emphasis. Null until the pointer has been still a moment,
   *  so moving across the board never leaves a line under the cursor. */
  scanMins: number | null
  onEditRing: (ring: Ring) => void
  onDismissLunch: (ring: Ring) => void
  /** Pin the class at its current start time, or release it back to the sequence. */
  onTogglePin: (ringNumber: number, classNumber: number) => void
  /** Every ring on the day, so a card's Move menu can offer them as destinations. */
  allRings: MoveTargetRing[]
  /** Carry out a choice from a card's Move menu, e.g. "send class 12 to Ring 2". */
  onMoveClass: (classNumber: number, action: MoveAction) => void
}

function lunchBreakId(ringNum: number): string {
  return `lunch-break-${ringNum}`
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
      {/* The judge's lunch break: a pause in the course, so it is drawn as an
          empty slip with a dashed ink edge (the landing page's course-path
          dash) rather than a solid class card, with a cup icon and its name. */}
      <div className="h-full overflow-hidden flex items-center gap-1.5 px-2 rounded-md bg-card border-2 border-dashed border-muted-foreground select-none">
        <Coffee aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={2.4} />
        <span className="text-xs font-bold text-foreground flex-1 truncate">Lunch break</span>
        <button
          type="button"
          onPointerDown={e => e.stopPropagation()}
          onClick={onDismiss}
          className="-mr-1 rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Remove lunch break"
        >
          <X aria-hidden="true" className="size-3.5" strokeWidth={2.4} />
        </button>
      </div>
    </div>
  )
}

// Space left of the cards in a shared walk, in pixels: a 6px bracket with 2px
// clear on either side.
const WALK_INSET_PX = 10

// Shortest a "Walk together" button gets, in pixels: enough for its 11px text.
// The gap it sits in is 15px at the default 5-minute walk, and less if the
// organiser sets a shorter one.
const WALK_BUTTON_MIN_PX = 15

/**
 * The bracket down the left of the cards that share a course walk, drawn like a
 * "[" so the cards read as one group. Ink rather than a colour of its own: red
 * is only for clashes (DESIGN.md, the Red Pen Rule).
 *
 * `top` and `height` are pixels on the ring's timeline and span from the first
 * card's top to the last card's bottom. It is decoration (`aria-hidden`): each
 * card says in words who it walks with.
 */
function WalkBracket({ top, height }: { top: number; height: number }) {
  return (
    <div
      aria-hidden="true"
      data-walk-bracket=""
      className="pointer-events-none absolute left-0.5 w-1.5 border-y-2 border-l-2 border-foreground"
      style={{ top, height }}
    />
  )
}

/**
 * The "Walk together" button in the gap between two classes that could share a
 * course walk. Nothing changes until it is pressed.
 *
 * - `top`, `height`: where the gap is on the ring's timeline, in pixels. In a gap
 *   shorter than the button, the button is centred over it.
 * - `label`: both classes, for screen readers, e.g. "Walk together: #10 Sml G1–2
 *   Agility and #23 Med G1–2 Agility".
 * - `hint`: the tooltip, e.g. "One course walk for 33 entries, saves 5 min".
 *
 * It is quiet at rest (small soft-ink text, no border), because a day can have
 * several and they are suggestions rather than problems. The class's Move menu
 * offers the same thing with a full-size target.
 */
function WalkTogetherButton({ top, height, label, hint, onClick }: {
  top: number
  height: number
  label: string
  hint: string
  onClick: () => void
}) {
  const size = Math.max(height, WALK_BUTTON_MIN_PX)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="absolute left-0 right-0 z-10 flex items-center justify-center gap-1 rounded-sm bg-well text-[11px] leading-none font-medium text-muted-foreground hover:bg-rule hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            style={{ top: top - (size - height) / 2, height: size }}
          >
            <Footprints aria-hidden="true" className="size-3 shrink-0" />
            Walk together
          </button>
        }
      />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

export default function RingColumn({
  ring, clashes, details, focusedClassNums, timing, bounds, dropAtMins, scanMins, onEditRing, onDismissLunch, onTogglePin, allRings, onMoveClass,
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
  const ticks = axisTicks(bounds)

  // Card heights are true to duration, so recalculateRing's guaranteed gap
  // between consecutive classes is enough to keep them apart — no trim pass.
  const placed = slots
    .filter(s => s.startTime)
    .map(slot => ({
      slot,
      top: timeToOffset(slot.startTime, bounds.startMins),
      height: durationToHeight(slot.startTime, slot.endTime),
    }))

  // Every shared walk as pixels: from the top of its first card to the bottom of
  // its last. `flatMap` keeps only the slots that start a walk, by returning an
  // empty list for the rest.
  const brackets = slots.flatMap((slot, i) => {
    const [start, end] = walkRange(slots, i)
    if (start !== i || end === i || !slot.startTime) return []
    const top = timeToOffset(slot.startTime, bounds.startMins)
    const last = slots[end]
    return [{
      key: slot.class.number,
      top,
      height: timeToOffset(last.startTime, bounds.startMins) + durationToHeight(last.startTime, last.endTime) - top,
    }]
  })

  // Every pair that could share a walk, placed in the gap between its cards.
  const walkButtons = suggestedWalks(slots).flatMap(i => {
    const upper = slots[i - 1]
    const lower = slots[i]
    const next = walkOptions(slots, i - 1).next
    if (!next || !upper.endTime || !lower.startTime) return []
    const top = timeToOffset(upper.endTime, bounds.startMins)
    return [{
      upperNumber: upper.class.number,
      top,
      height: timeToOffset(lower.startTime, bounds.startMins) - top,
      label: `Walk together: ${classLabel(upper.class)} and ${next.label}`,
      hint: `One course walk for ${next.entries} entries, saves ${lower.gapMins} min`,
    }]
  })

  const emphasisFor = (slot: ClassSlot): Emphasis => {
    if (scanMins === null) return 'none'
    return isRunningAt(slot, scanMins, bounds.startMins) ? 'running' : 'idle'
  }

  return (
    <div
      className="flex-1 basis-0 bg-card text-card-foreground"
      style={{ minWidth: COLUMN_MIN_PX }}
    >
      {/* Sticky so the ring stays identifiable anywhere down a ~2000px board.
          Deliberately outside a Card — Card sets overflow-hidden, which traps
          position:sticky inside a box that never scrolls.

          Square-topped and fully bordered on purpose. A rounded top would leave
          its two corners unpainted, and cards scrolling underneath show through
          them; nothing can clip that, because any clipping ancestor between the
          scroller and this element also kills the stickiness. Owning all four
          borders also means the header keeps a top edge once it detaches from
          the column, which a border on the wrapper cannot do. */}
      <div
        className="sticky top-0 z-20 flex flex-col px-4 pt-4 pb-3 overflow-hidden bg-card border border-border"
        style={{ height: RING_HEADER_PX }}
      >
        {/* Identity — the one line that has to survive a 2000px scroll */}
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-display text-base leading-5 font-extrabold truncate min-w-0">{ring.name}</h2>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 -mt-0.5 -mr-2 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => onEditRing(ring)}
            aria-label={`${ring.name} options`}
          >
            <EllipsisVertical size={16} />
          </Button>
        </div>

        {/* Attribution — full width, so a long judge name has the whole row
            before it truncates */}
        {ring.judge && (
          <p className="mt-1.5 text-xs leading-4 text-muted-foreground truncate">{ring.judge}</p>
        )}

        {/* Data — bottom-pinned so it sits at the same height in every column,
            including rings with no judge assigned. The bare count leaves room
            for the full start time at the 170px minimum column width. */}
        <div className="mt-auto flex items-center gap-2 justify-between min-w-0">
          {ring.startTime && (
            <span className="text-xs leading-4 text-muted-foreground tabular-nums truncate">
              Start: {ring.startTime}
            </span>
          )}
          <Tooltip>
            <TooltipTrigger render={<span className="shrink-0 cursor-default" />}>
              <Badge variant="secondary" className="text-xs tabular-nums">
                {totalEntries}
              </Badge>
            </TooltipTrigger>
            <TooltipContent>{totalEntries} runs in this ring</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div
        ref={setNodeRef}
        data-ring-body=""
        className={[
          // The lane is a quiet well (`bg-well`, one step off the sheet) so the
          // class cards on it read as slips of paper. Square corners: a panel,
          // not a control. While a card is dragged over it the well deepens to
          // the pale rule blue, so the organiser sees which ring will take it.
          'relative border-x border-b border-border transition-colors',
          isOver ? 'bg-rule/60' : 'bg-well',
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
                tick.isHour ? 'border-border' : 'border-rule',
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

          {brackets.map(b => <WalkBracket key={b.key} top={b.top} height={b.height} />)}

          {placed.map(({ slot, top, height }) => {
            // `slots` is in running order, so the index says what is next to it.
            const index = slots.indexOf(slot)
            const walk = walkOptions(slots, index)
            return (
              <ClassCard
                key={slot.class.number}
                slot={slot}
                isClash={clashingClassNums.has(slot.class.number)}
                clashSentence={clashSentenceFor(details, slot.class.number)}
                focused={focusedClassNums.has(slot.class.number)}
                top={top}
                height={height}
                inset={walk.sharedWith.length > 0 ? WALK_INSET_PX : 0}
                emphasis={emphasisFor(slot)}
                onTogglePin={() => onTogglePin(ring.number, slot.class.number)}
                move={{
                  where: {
                    ring: { number: ring.number, name: ring.name },
                    isFirst: index === 0,
                    isLast: index === slots.length - 1,
                    walk,
                  },
                  rings: allRings,
                  onMove: action => onMoveClass(slot.class.number, action),
                }}
              />
            )
          })}

          {walkButtons.map(b => (
            <WalkTogetherButton
              key={b.upperNumber}
              top={b.top}
              height={b.height}
              label={b.label}
              hint={b.hint}
              onClick={() => onMoveClass(b.upperNumber, { kind: 'shareWalk' })}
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

          {/* Scan hairline — the horizontal read across every ring at one time */}
          {scanMins !== null && dropAtMins === null && (
            <div
              className="absolute -left-2 -right-2 pointer-events-none z-10 border-t border-primary/70"
              style={{ top: minsToOffset(scanMins, bounds.startMins) }}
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
    </div>
  )
}
