import { Pencil } from 'lucide-react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ClassSlot, Ring, Clash, TimingConfig } from '../types'
import ClassCard from './ClassCard'

interface Props {
  ring: Ring
  clashes: Clash[]
  timing: TimingConfig
  onRingChange: (ring: Ring) => void
  onEditRing: (ring: Ring) => void
  onDismissLunch: (ring: Ring) => void
}

export type MixedItem = { type: 'class'; slot: ClassSlot } | { type: 'lunch' }

export function lunchBreakId(ringNum: number): string {
  return `lunch-break-${ringNum}`
}

export function buildMixed(ring: Ring, lunchActive: boolean): MixedItem[] {
  const slots = ring.slots ?? []
  const base: MixedItem[] = slots.map(slot => ({ type: 'class', slot }))
  if (!lunchActive || slots.length < 2) return base

  let insertIdx: number
  if (ring.lunchBreakPosition !== undefined && ring.lunchBreakPosition >= 0 && ring.lunchBreakPosition < slots.length - 1) {
    insertIdx = ring.lunchBreakPosition + 1
  } else {
    const breakIdx = slots.findIndex(s => s.lunchBreakAfter)
    if (breakIdx === -1 || breakIdx >= slots.length - 1) return base
    insertIdx = breakIdx + 1
  }

  const result = [...base]
  result.splice(insertIdx, 0, { type: 'lunch' })
  return result
}

const HEIGHT_COLORS: Record<string, string> = {
  Large:        'border-l-blue-500',
  Medium:       'border-l-green-600',
  Small:        'border-l-orange-500',
  Intermediate: 'border-l-purple-500',
  Anysize:      'border-l-slate-400',
}

function SortableLunchBreakCard({ ringNumber, onDismiss }: { ringNumber: number; onDismiss: () => void }) {
  const id = lunchBreakId(ringNumber)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })

  // dnd-kit requires inline style for the CSS transform — no alternative
  const dragStyle = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0 : 1 }

  return (
    <div ref={setNodeRef} style={dragStyle} {...attributes} {...listeners}>
      <div className="my-1.5 flex items-center gap-2 px-2 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 cursor-grab active:cursor-grabbing select-none">
        <span className="text-xs">☀️</span>
        <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex-1">Lunch break</span>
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

export default function RingColumn({ ring, clashes, timing, onEditRing, onDismissLunch }: Props) {
  const slots = ring.slots ?? []
  const totalEntries = slots.reduce((n, s) => n + s.class.entries, 0)

  const { setNodeRef, isOver } = useDroppable({ id: `ring-${ring.number}` })

  const clashingClassNums = new Set<number>()
  for (const c of clashes) {
    if (c.ringA === ring.number) clashingClassNums.add(c.classA)
    if (c.ringB === ring.number) clashingClassNums.add(c.classB)
  }

  const lunchActive = ring.lunchBreakEnabled !== false && (timing.lunchBreakMins ?? 0) > 0
  const mixed = buildMixed(ring, lunchActive)
  const lunchId = lunchBreakId(ring.number)
  const sortableIds = mixed.map(item => item.type === 'lunch' ? lunchId : item.slot.class.number)

  return (
    <div className="min-w-[220px] flex-shrink-0 w-56">
      <Card className="h-full">
        <CardHeader className="pb-2">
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
            <p className="text-xs text-muted-foreground">Start: {ring.startTime}</p>
          )}
        </CardHeader>
        <CardContent
          ref={setNodeRef}
          className={[
            'pt-0 space-y-1.5 min-h-[4rem] rounded-b-lg transition-colors',
            isOver ? 'bg-muted/50' : '',
          ].join(' ')}
        >
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            {mixed.length === 0 ? (
              <div className="border-2 border-dashed border-border rounded-md h-12 flex items-center justify-center">
                <span className="text-xs text-muted-foreground">Drop here</span>
              </div>
            ) : (
              mixed.map((item) =>
                item.type === 'lunch' ? (
                  <SortableLunchBreakCard
                    key="lunch-break"
                    ringNumber={ring.number}
                    onDismiss={() => onDismissLunch(ring)}
                  />
                ) : (
                  <ClassCard
                    key={item.slot.class.number}
                    slot={item.slot}
                    isClash={clashingClassNums.has(item.slot.class.number)}
                    heightColor={HEIGHT_COLORS[item.slot.class.height] ?? 'border-l-slate-300'}
                  />
                )
              )
            )}
          </SortableContext>
        </CardContent>
      </Card>
    </div>
  )
}
