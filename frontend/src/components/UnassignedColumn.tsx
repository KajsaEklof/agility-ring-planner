import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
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
          {cls.format}{cls.grades[0]}–{cls.grades[cls.grades.length - 1]}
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

  return (
    <div className="min-w-[220px] flex-shrink-0 w-56">
      <Card className="border-dashed">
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
