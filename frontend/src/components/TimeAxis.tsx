import { axisTicks, formatMins, minsToOffset, RING_HEADER_PX, type DayBounds } from '../lib/timeAxis'

interface Props {
  bounds: DayBounds
  /** Time the scan has settled on, or null when idle. */
  scanMins: number | null
}

/**
 * Shared time gutter down the left edge of the ring board. Horizontal stickiness
 * belongs to the left rail that wraps this and the Unassigned column; the spacer
 * matches RING_HEADER_PX so tick N lines up with tick N in every ring body.
 */
export default function TimeAxis({ bounds, scanMins }: Props) {
  const ticks = axisTicks(bounds)

  return (
    <div className="flex-shrink-0 w-14 bg-background">
      {/* Matches the ring headers' own sticky offset so the two never separate */}
      <div className="sticky top-0 z-10" style={{ height: RING_HEADER_PX }} />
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

        {scanMins !== null && (
          <div
            className="absolute right-1 -translate-y-1/2 z-10 px-1 rounded bg-primary text-primary-foreground font-mono tabular-nums text-[10px] leading-tight"
            style={{ top: minsToOffset(scanMins, bounds.startMins) }}
          >
            {formatMins(scanMins)}
          </div>
        )}
      </div>
    </div>
  )
}
