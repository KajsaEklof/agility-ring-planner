import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { ClassSlot } from '../types'

// "08:30" → "8.30am", "13:05" → "1.05pm"
function formatTime(t: string): string {
  const [h, m] = t.split(':').map(Number)
  const period = h < 12 ? 'am' : 'pm'
  const hour = h % 12 || 12
  return `${hour}.${String(m).padStart(2, '0')}${period}`
}

interface Props {
  slot: ClassSlot
  isClash: boolean
  heightColor: string
}

// Pure display — used inside DragOverlay where no sortable context exists
export function ClassCardDisplay({ slot, isClash, heightColor }: Props) {
  const { class: cls, startTime, endTime } = slot
  return (
    <div
      className={[
        'rounded-md border-l-4 border border-border px-2.5 py-2 text-xs',
        isClash
          ? 'border-destructive border-l-destructive bg-destructive/5'
          : `${heightColor} bg-card`,
      ].join(' ')}
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="font-medium text-foreground truncate">
          #{cls.number} {cls.height} {cls.type}
        </span>
        {isClash && <span className="text-destructive shrink-0 font-medium">!</span>}
      </div>
      {cls.grades && cls.grades.length > 0 && (
        <div className="text-muted-foreground mt-0.5">
          {cls.format}{cls.grades[0]}–{cls.grades[cls.grades.length - 1]}
          <span className="ml-1">· {cls.entries} entries</span>
        </div>
      )}
      {(!cls.grades || cls.grades.length === 0) && (
        <div className="text-muted-foreground mt-0.5">{cls.entries} entries</div>
      )}
      {startTime && (
        <div className="text-muted-foreground mt-1 font-mono">
          {formatTime(startTime)} – {formatTime(endTime)}
        </div>
      )}
    </div>
  )
}

// Sortable wrapper — used inside SortableContext inside each RingColumn
export default function ClassCard({ slot, isClash, heightColor }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: slot.class.number,
  })

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
      }}
      {...attributes}
      {...listeners}
    >
      <ClassCardDisplay slot={slot} isClash={isClash} heightColor={heightColor} />
    </div>
  )
}
