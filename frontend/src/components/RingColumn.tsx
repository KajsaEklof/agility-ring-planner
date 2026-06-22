import { Pencil } from 'lucide-react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { Ring, Clash, TimingConfig } from '../types'
import ClassCard from './ClassCard'

interface Props {
  ring: Ring
  clashes: Clash[]
  timing: TimingConfig
  onRingChange: (ring: Ring) => void
  onEditRing: (ring: Ring) => void
  onDismissLunch: (ring: Ring) => void
}

const HEIGHT_COLORS: Record<string, string> = {
  Large:        'border-l-blue-500',
  Medium:       'border-l-green-600',
  Small:        'border-l-orange-500',
  Intermediate: 'border-l-purple-500',
  Anysize:      'border-l-slate-400',
}

export default function RingColumn({ ring, clashes, onEditRing, onDismissLunch }: Props) {
  const slots = ring.slots ?? []
  const totalEntries = slots.reduce((n, s) => n + s.class.entries, 0)

  const { setNodeRef, isOver } = useDroppable({ id: `ring-${ring.number}` })

  const clashingClassNums = new Set<number>()
  for (const c of clashes) {
    if (c.ringA === ring.number) clashingClassNums.add(c.classA)
    if (c.ringB === ring.number) clashingClassNums.add(c.classB)
  }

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
          <SortableContext items={slots.map(s => s.class.number)} strategy={verticalListSortingStrategy}>
            {slots.length === 0 ? (
              <div className="border-2 border-dashed border-border rounded-md h-12 flex items-center justify-center">
                <span className="text-xs text-muted-foreground">Drop here</span>
              </div>
            ) : (
              slots.map(slot => (
                <div key={slot.class.number}>
                  <ClassCard
                    slot={slot}
                    isClash={clashingClassNums.has(slot.class.number)}
                    heightColor={HEIGHT_COLORS[slot.class.height] ?? 'border-l-slate-300'}
                  />
                  {slot.lunchBreakAfter && (
                    <div className="my-1.5 flex items-center gap-2 px-2 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                      <span className="text-xs">☀️</span>
                      <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex-1">
                        Lunch break
                      </span>
                      <button
                        type="button"
                        onClick={() => onDismissLunch(ring)}
                        className="text-amber-500 hover:text-amber-700 dark:text-amber-500 dark:hover:text-amber-300 leading-none"
                        aria-label="Remove lunch break"
                      >
                        ×
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </SortableContext>
        </CardContent>
      </Card>
    </div>
  )
}
