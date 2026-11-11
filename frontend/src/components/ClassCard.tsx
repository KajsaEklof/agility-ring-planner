import { Pin, PinOff } from 'lucide-react'
import { useDraggable } from '@dnd-kit/core'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import type { Class, ClassSlot } from '../types'

function formatTime(t: string): string {
  return t
}

// Matches heightAbbreviation in the Go exporter, and the vernacular the source
// sheets already use ("Sml Jumping C1-2"). Combined heights like "Int/Lge" are
// abbreviated at source and pass through untouched.
const HEIGHT_ABBREV: Record<string, string> = {
  Large: 'Lge',
  Medium: 'Med',
  Small: 'Sml',
  Intermediate: 'Int',
}

/**
 * The grade range, e.g. "G1–2" or "C3". Null for classes carrying no grades,
 * such as Anysize. A clash turns on height plus overlapping grades, so this is
 * half the answer to whether a class can move — it earns a place on every card
 * that shows any text at all.
 */
function gradeLabel(cls: Class): string | null {
  const grades = cls.grades ?? []
  if (grades.length === 0) return null
  const lo = grades[0]
  const hi = grades[grades.length - 1]
  return `${cls.gradePrefix ?? cls.format}${lo}${hi !== lo ? `–${hi}` : ''}`
}

// A card is sized by its class duration, so short classes get less room than the
// full three-line layout needs. Drop lines rather than let the text spill.
//
// 'sliver' is the floor: below ~18px no text is legible at all, so the card
// becomes a bare height-coloured bar and defers its detail to hover. Roughly one
// class in six runs under 10 minutes, so this rung sees real use.
export type Density = 'full' | 'compact' | 'tiny' | 'sliver'

function densityFor(heightPx: number): Density {
  if (heightPx >= 62) return 'full'
  if (heightPx >= 36) return 'compact'
  if (heightPx >= 18) return 'tiny'
  return 'sliver'
}

/**
 * How the time hairline marks this card. 'none' when no hairline is active —
 * the resting state, where every card reads at full strength.
 */
export type Emphasis = 'none' | 'running' | 'idle'

interface Props {
  slot: ClassSlot
  isClash: boolean
  heightColor: string
  density?: Density
  emphasis?: Emphasis
  /** Omitted in the DragOverlay, where the toggle would have nothing to act on. */
  onTogglePin?: () => void
}

/**
 * Attaches a tooltip to a card only when there is something to say, so the
 * majority of the board carries no hover behaviour at all. Base UI needs the
 * trigger rendered as the card's own element rather than its default button —
 * the card is a drag handle, and a nested button would break both the drag and
 * the markup.
 */
function WithTooltip({ text, children }: { text: string; children: React.ReactElement }) {
  if (!text) return children
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Holds a class at a fixed wall-clock time. Shown only on hover while the class
 * is floating with the sequence, and permanently once pinned — a pin changes how
 * the ring is timed, so it has to be visible at rest rather than on hover.
 */
function PinToggle({ isPinned, onToggle }: { isPinned: boolean; onToggle: () => void }) {
  const Icon = isPinned ? PinOff : Pin
  const label = isPinned
    ? 'Unpin class start time'
    : 'Pin to this start time'

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            // The card body is the drag handle, so the press must not reach it.
            onPointerDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); onToggle() }}
            aria-label={label}
            className={[
              'shrink-0 -my-0.5 -mr-0.5 p-0.5 rounded transition-opacity hover:bg-foreground/10',
              isPinned
                ? 'text-primary opacity-100'
                : 'text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100',
            ].join(' ')}
          >
            <Icon size={11} />
          </button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

// Pure display — used inside DragOverlay where no draggable context exists
export function ClassCardDisplay({
  slot, isClash, heightColor, density = 'full', emphasis = 'none', onTogglePin,
}: Props) {
  const { class: cls, startTime, endTime } = slot

  const height = HEIGHT_ABBREV[cls.height] ?? cls.height
  const grade = gradeLabel(cls)
  const isPinned = Boolean(slot.pinnedStart)
  const overrun = slot.pinOverrunMins ?? 0

  // Only ever says what the card itself cannot. A sliver shows no text at all,
  // so it needs the lot; a card with room already shows everything except why
  // it is pinned or in conflict, and most cards are neither — which keeps
  // tooltips off the great majority of the board.
  const timing = [
    isPinned ? `Pinned to ${slot.pinnedStart}` : null,
    overrun > 0 ? `Starts ${overrun} min before the previous class can finish` : null,
  ].filter(Boolean).join(' · ')

  const detail = density === 'sliver'
    ? [
        `#${cls.numberLabel ?? cls.number} ${cls.height} ${cls.type}`,
        grade,
        `${startTime}–${endTime}`,
        `${cls.entries} entries`,
        timing || null,
      ].filter(Boolean).join(' · ')
    : timing

  const pad = density === 'full' ? 'px-2.5 py-2' : density === 'compact' ? 'px-2.5 py-1' : 'px-2 py-0.5'

  const emphasisClass =
    emphasis === 'running' ? 'ring-2 ring-primary ring-offset-1 ring-offset-background'
    : emphasis === 'idle' ? 'opacity-35'
    : ''

  // Below the text threshold the card carries its meaning entirely through the
  // height-class colour, so keep the left border and drop everything else.
  if (density === 'sliver') {
    return (
      <WithTooltip text={detail}>
        <div
          className={[
            'h-full rounded-sm border-l-4 border transition-opacity',
            emphasisClass,
            isClash ? 'border-destructive border-l-destructive bg-destructive/20' : `${heightColor} bg-card`,
            overrun > 0 ? 'border-destructive' : isPinned ? 'border-primary' : 'border-border',
          ].join(' ')}
        />
      </WithTooltip>
    )
  }

  return (
    <WithTooltip text={detail}>
    <div
      className={[
        'group/card h-full overflow-hidden rounded-md border-l-4 border text-xs transition-opacity',
        pad,
        emphasisClass,
        isClash
          ? 'border-destructive border-l-destructive bg-destructive/5'
          : `${heightColor} bg-card`,
        // A pin that cannot be honoured outranks the pinned styling: the
        // conflict is the thing needing attention.
        overrun > 0 ? 'border-destructive' : isPinned ? 'border-primary' : 'border-border',
      ].join(' ')}
    >
      {/* Grade is shrink-0 so the class name yields first: a truncated name is
          still recognisable, but a missing grade hides half of what decides
          whether this class can move. Height is abbreviated because the left
          border already colour-codes it. */}
      <div className="flex items-center gap-1.5">
        <span className={['font-medium text-foreground truncate min-w-0', density === 'tiny' ? 'leading-tight' : ''].join(' ')}>
          #{cls.numberLabel ?? cls.number} {height} {cls.type}
        </span>
        <span className="ml-auto flex items-center gap-1 shrink-0">
          {grade && (
            <span className="font-medium text-muted-foreground tabular-nums">{grade}</span>
          )}
          {isClash && <span className="text-destructive font-medium">!</span>}
          {onTogglePin && <PinToggle isPinned={isPinned} onToggle={onTogglePin} />}
        </span>
      </div>

      {density === 'full' && (
        <div className="text-muted-foreground mt-0.5">{cls.entries} entries</div>
      )}

      {(density === 'full' || density === 'compact') && startTime && (
        <div className={['text-muted-foreground font-mono', density === 'full' ? 'mt-1' : ''].join(' ')}>
          {formatTime(startTime)} – {formatTime(endTime)}
          {density === 'compact' && <span className="ml-1 font-sans">· {cls.entries}</span>}
        </div>
      )}
      </div>
    </WithTooltip>
  )
}

interface CardProps extends Props {
  top: number
  height: number
}

// Draggable wrapper — absolutely positioned on its ring's timeline.
export default function ClassCard({
  slot, isClash, heightColor, top, height, emphasis, onTogglePin,
}: CardProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: slot.class.number })

  return (
    <div
      ref={setNodeRef}
      style={{
        position: 'absolute',
        top,
        height,
        left: 0,
        right: 0,
        opacity: isDragging ? 0.35 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
      }}
      {...attributes}
      {...listeners}
      data-card=""
    >
      <ClassCardDisplay
        slot={slot}
        isClash={isClash}
        heightColor={heightColor}
        density={densityFor(height)}
        emphasis={emphasis}
        onTogglePin={onTogglePin}
      />
    </div>
  )
}
