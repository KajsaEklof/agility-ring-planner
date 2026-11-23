import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { COLUMN_MIN_PX } from '../lib/timeAxis'
import type { Class } from '../types'

function UnassignedCard({ cls }: { cls: Class }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: cls.number,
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
      className="rounded-md border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground"
    >
      <div className="font-medium text-foreground">
        #{cls.number} {cls.height} {cls.type}
      </div>
      {cls.grades && cls.grades.length > 0 && (
        <div className="mt-0.5">
          {cls.gradePrefix ?? cls.format}{cls.grades[0]}–{cls.grades[cls.grades.length - 1]}
          <span className="ml-1">· {cls.entries} entries</span>
        </div>
      )}
    </div>
  )
}

interface Props {
  classes: Class[]
  /** Index the active drag would land at, when unassigned is the target. */
  dropIndex: number | null
  onClassesChange: (classes: Class[]) => void
}

function DropLine() {
  return <div className="h-0.5 -my-0.5 bg-primary rounded-full" />
}

export default function UnassignedColumn({ classes, dropIndex }: Props) {
  const items = classes ?? []
  const { setNodeRef, isOver } = useDroppable({ id: 'unassigned' })

  // Sticky to the top of the board viewport: ring columns run ~1700px, so a
  // fixed position here would leave the drop target a full board-length drag
  // away whenever you are working late in the day. Horizontal pinning is handled
  // by the left rail in DayPlanView, so this stays reachable at any scroll.
  return (
    <div
      className="sticky top-0 self-start flex-shrink-0"
      style={{ width: COLUMN_MIN_PX }}
    >
      {/* A real border rather than Card's default ring: a ring is an outset
          box-shadow, and this column sits flush against the scroll container's
          top-left origin, so overflow clips the 1px that falls outside. */}
      <Card className="border border-dashed border-border ring-0">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm text-muted-foreground">Unassigned</h3>
            <Badge variant="outline" className="text-xs">{items.length}</Badge>
          </div>
        </CardHeader>
        <CardContent
          ref={setNodeRef}
          className={[
            'pt-0 space-y-1.5 min-h-[4rem] rounded-b-lg transition-colors',
            isOver ? 'bg-muted/50' : '',
          ].join(' ')}
        >
          <SortableContext items={items.map(c => c.number)} strategy={verticalListSortingStrategy}>
            {items.length === 0 ? (
              <div className="border-2 border-dashed border-border rounded-md h-12 flex items-center justify-center">
                <span className="text-xs text-muted-foreground">Drop here</span>
              </div>
            ) : (
              items.map((cls, i) => (
                <div key={cls.number} className="space-y-1.5">
                  {dropIndex === i && <DropLine />}
                  <UnassignedCard cls={cls} />
                </div>
              ))
            )}
            {dropIndex !== null && dropIndex >= items.length && items.length > 0 && <DropLine />}
          </SortableContext>
        </CardContent>
      </Card>
    </div>
  )
}
