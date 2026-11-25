import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { COLUMN_MIN_PX } from '../lib/timeAxis'
import type { Class } from '../types'
import { classLabel } from '../lib/classLabel'
import HeightTag from './HeightTag'
import MoveMenu, { type MoveAction, type MoveTargetRing } from './MoveMenu'

/**
 * One class waiting in the Unassigned column. Draggable onto a ring, and also
 * has a Move menu ("Place in ring") for organisers who would rather not drag.
 * `rings` lists the destinations; `onMove` is called with the chosen action.
 */
function UnassignedCard({
  cls, rings, onMove,
}: {
  cls: Class
  rings: MoveTargetRing[]
  onMove: (action: MoveAction) => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: cls.number,
  })

  // Register the card as the drag handle too, so key presses on the Move button
  // inside it are not mistaken for "pick this card up" (see ClassCard).
  const setRefs = (el: HTMLDivElement | null) => {
    setNodeRef(el)
    setActivatorNodeRef(el)
  }

  return (
    <div
      ref={setRefs}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
      }}
      {...attributes}
      {...listeners}
      // Lets the board find this card to hand keyboard focus back to it after a
      // Move menu choice (`querySelector('[data-class-number="31"]')`).
      data-class-number={cls.number}
      // `pb-8` leaves a row at the bottom for the "Move" label, which would
      // otherwise sit on top of the class details in this narrow card.
      className="relative rounded-md border border-dashed border-border px-2.5 pt-2 pb-8 text-xs text-muted-foreground"
    >
      {/* The same height tag as the cards on the board, so a class looks the
          same before and after it is placed in a ring. */}
      <div className="flex items-center gap-1.5 font-medium text-foreground">
        <HeightTag height={cls.height} />
        <span className="min-w-0">#{cls.number} {cls.type}</span>
      </div>
      {cls.grades && cls.grades.length > 0 && (
        <div className="mt-0.5">
          {cls.gradePrefix ?? cls.format}{cls.grades[0]}–{cls.grades[cls.grades.length - 1]}
          <span className="ml-1">· {cls.entries} entries</span>
        </div>
      )}
      {/* Covers the card: click it to place the class in a ring without dragging. */}
      <MoveMenu classLabel={classLabel(cls)} where="unassigned" rings={rings} onMove={onMove} showLabel />
    </div>
  )
}

interface Props {
  classes: Class[]
  /** Index the active drag would land at, when unassigned is the target. */
  dropIndex: number | null
  onClassesChange: (classes: Class[]) => void
  /** Every ring on the day, offered as destinations in each card's Move menu. */
  rings: MoveTargetRing[]
  /** Carry out a Move menu choice for the class with this number. */
  onMoveClass: (classNumber: number, action: MoveAction) => void
}

function DropLine() {
  return <div className="h-0.5 -my-0.5 bg-primary rounded-full" />
}

/**
 * The column holding classes that are not in any ring yet.
 *
 * It has two shapes, chosen by whether anything is in it:
 * - Empty: a thin vertical strip (44px wide) reading "Unassigned" sideways with a
 *   0 badge. Most of the time nothing is parked here, and a full 170px column of
 *   empty "Drop here" space is room the rings could use. The strip is still a
 *   drop target, so a class can be dragged onto it.
 * - Holding classes: the standard column width, with a card per class.
 *
 * The switch happens when the plan changes, e.g. after "Move to Unassigned"
 * (it widens) or after the last class is placed in a ring (it thins). It does
 * not change while a drag is in progress: the dragged class stays in the list
 * until it is dropped, so the board never shifts under the pointer.
 *
 * Props:
 * - `classes`: the unassigned classes, e.g. one Large Steeplechase G4-5.
 * - `dropIndex`: the position an active drag would land at in this column, or
 *   null when this column is not the target.
 * - `rings` / `onMoveClass`: feed each card's Move menu (see MoveMenu).
 */
export default function UnassignedColumn({ classes, dropIndex, rings, onMoveClass }: Props) {
  const items = classes ?? []
  // `useDroppable` makes an element a place a dragged card can be dropped. The
  // returned `setNodeRef` says which element, and `isOver` is true while a drag
  // is hovering over it. The id 'unassigned' is how the drop handling recognises
  // this column.
  const { setNodeRef, isOver } = useDroppable({ id: 'unassigned' })

  // Nothing parked here: show the thin strip instead of the full column.
  if (items.length === 0) {
    return (
      <div
        ref={setNodeRef}
        role="group"
        aria-label="Unassigned classes: none. Drag a class here to set it aside."
        className={[
          'sticky top-0 flex h-44 w-11 flex-shrink-0 flex-col items-center gap-2 self-start rounded-lg border border-dashed py-2 text-muted-foreground transition-colors',
          isOver ? 'border-foreground bg-muted/50' : 'border-border',
        ].join(' ')}
      >
        <Badge variant="outline" className="text-xs">0</Badge>
        {/* `writing-mode: vertical-rl` turns the text to run top to bottom. */}
        <span className="text-sm font-semibold [writing-mode:vertical-rl]">Unassigned</span>
      </div>
    )
  }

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
            <h2 className="font-semibold text-sm text-muted-foreground">Unassigned</h2>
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
            {items.map((cls, i) => (
              <div key={cls.number} className="space-y-1.5">
                {dropIndex === i && <DropLine />}
                <UnassignedCard cls={cls} rings={rings} onMove={action => onMoveClass(cls.number, action)} />
              </div>
            ))}
            {dropIndex !== null && dropIndex >= items.length && <DropLine />}
          </SortableContext>
        </CardContent>
      </Card>
    </div>
  )
}
