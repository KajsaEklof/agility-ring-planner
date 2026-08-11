import { axisTicks, minsToOffset, RING_HEADER_PX, type DayBounds } from '../lib/timeAxis'

interface Props {
  bounds: DayBounds
}

/**
 * Shared time gutter down the left edge of the ring board. Sticky horizontally
 * so it stays put while the ring columns scroll sideways; the spacer matches
 * RING_HEADER_PX so tick N lines up with tick N in every ring body.
 */
export default function TimeAxis({ bounds }: Props) {
  const ticks = axisTicks(bounds)

  return (
    <div className="sticky left-0 z-20 flex-shrink-0 w-12 bg-background">
      <div style={{ height: RING_HEADER_PX }} />
      <div className="relative" style={{ height: bounds.heightPx }}>
        {ticks.map(tick => (
          <div
            key={tick.mins}
            data-axis-tick={tick.mins}
            className="absolute right-1 -translate-y-1/2 font-mono tabular-nums text-muted-foreground"
            style={{ top: minsToOffset(tick.mins, bounds.startMins) }}
          >
            <span className={tick.isHour ? 'text-[11px]' : 'text-[10px] opacity-60'}>
              {tick.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
