import { useDraggable } from '@dnd-kit/core'
import type { ClassSlot } from '../types'

function formatTime(t: string): string {
  return t
}

// A card is sized by its class duration, so short classes get less room than the
// full three-line layout needs. Drop lines rather than let the text spill.
export type Density = 'full' | 'compact' | 'tiny'

function densityFor(heightPx: number): Density {
  if (heightPx >= 62) return 'full'
  if (heightPx >= 38) return 'compact'
  return 'tiny'
}

interface Props {
  slot: ClassSlot
  isClash: boolean
  heightColor: string
  density?: Density
}

// Pure display — used inside DragOverlay where no draggable context exists
export function ClassCardDisplay({ slot, isClash, heightColor, density = 'full' }: Props) {
  const { class: cls, startTime, endTime } = slot

  const pad = density === 'full' ? 'px-2.5 py-2' : density === 'compact' ? 'px-2.5 py-1' : 'px-2 py-0.5'

  return (
    <div
      className={[
        'h-full overflow-hidden rounded-md border-l-4 border border-border text-xs',
        pad,
        isClash
          ? 'border-destructive border-l-destructive bg-destructive/5'
          : `${heightColor} bg-card`,
      ].join(' ')}
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className={['font-medium text-foreground truncate', density === 'tiny' ? 'leading-tight' : ''].join(' ')}>
          #{cls.numberLabel ?? cls.number} {cls.height} {cls.type}
        </span>
        {isClash && <span className="text-destructive shrink-0 font-medium">!</span>}
      </div>

      {density === 'full' && (
        cls.grades && cls.grades.length > 0 ? (
          <div className="text-muted-foreground mt-0.5">
            {cls.format}{cls.grades[0]}–{cls.grades[cls.grades.length - 1]}
            <span className="ml-1">· {cls.entries} entries</span>
          </div>
        ) : (
          <div className="text-muted-foreground mt-0.5">{cls.entries} entries</div>
        )
      )}

      {density !== 'tiny' && startTime && (
        <div className={['text-muted-foreground font-mono', density === 'full' ? 'mt-1' : ''].join(' ')}>
          {formatTime(startTime)} – {formatTime(endTime)}
          {density === 'compact' && <span className="ml-1 font-sans">· {cls.entries}</span>}
        </div>
      )}
    </div>
  )
}

interface CardProps extends Props {
  top: number
  height: number
}

// Draggable wrapper — absolutely positioned on its ring's timeline.
export default function ClassCard({ slot, isClash, heightColor, top, height }: CardProps) {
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
      />
    </div>
  )
}
