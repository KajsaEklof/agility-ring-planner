import { MapPin, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ClashDetail } from '../lib/clashes'

/**
 * The list of every clash on the current day, one row per pair of classes.
 *
 * Why it exists: on the board a clash is a red card, but a red card cannot say
 * which other class it clashes with, and the partner is often a screen's height
 * away in another ring. Here each pair is named in words, with both rings, both
 * running times and the overlap. Choosing a row asks the parent to scroll the
 * board to that pair and outline both cards.
 *
 * Props:
 * - `id`: the element id, so the button that opens the list can point at it
 *   with `aria-controls` (an accessibility link between a control and the
 *   region it shows or hides).
 * - `details`: the clashes in readable form (see `clashDetails` in
 *   lib/clashes.ts). One row each.
 * - `onSelect`: called with the chosen pair when its row is activated, by click,
 *   Enter or Space (a `<button>` handles all three without extra code).
 * - `onClose`: called by the close button in the list's header.
 *
 * Where it sits: from 1536px wide (Tailwind's `2xl:` prefix) it is a fixed-width
 * column to the right of the board, as tall as the board. On anything narrower
 * it floats over the board's right-hand edge as a drawer (`absolute`), 20rem
 * wide. Taking that width from the board would squeeze the ring columns to their
 * minimum and cut every class name short, which defeats the point of a list
 * that exists to help you read the cards; floating it also means opening and
 * closing it never moves the board. Putting it under the board would take
 * height instead, and a working day is 9 hours tall, so height is the scarcest
 * thing on the page.
 */
export default function ClashList({
  id,
  details,
  onSelect,
  onClose,
}: {
  id: string
  details: ClashDetail[]
  onSelect: (detail: ClashDetail) => void
  onClose: () => void
}) {
  return (
    <div
      id={id}
      // Escape closes the list from anywhere inside it, the usual way out of a
      // panel that opened on top of the page.
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}
      className="absolute inset-y-0 right-0 z-30 flex w-80 max-w-[85%] flex-col overflow-hidden rounded-md border-2 border-foreground bg-card text-card-foreground 2xl:static 2xl:z-auto 2xl:max-w-none 2xl:shrink-0"
    >
      <div className="flex items-center justify-between border-b border-border py-1 pl-3 pr-1">
        <h2 className="text-sm font-semibold">Clashes on this day</h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close the list of clashes">
          <X aria-hidden="true" />
        </Button>
      </div>

      {/* Says why these pairs count, once, in plain words. The glossary rule:
          same height and a grade in common, so one dog could enter both. */}
      <p className="border-b border-border px-3 py-2 text-sm text-muted-foreground">
        Each pair is the same height with a grade in common, so one dog could be
        entered in both. They clash while they run at the same time in different rings.
      </p>

      {/* Its own scroll, so a day with 40 clashes cannot push past the panel's
          height. `relative` is deliberate: each row holds screen-reader-only
          text, which is positioned absolutely. An absolutely positioned child is
          only clipped by a scrolling ancestor that is itself positioned, so
          without this the hidden text of rows scrolled out of view would stretch
          the whole page and give it a scrollbar. */}
      <ul className="relative min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {details.map(d => (
          // A pair is identified by its two class numbers, which are unique on a
          // day, e.g. "12-14". React uses this `key` to tell rows apart when the
          // list changes after a move.
          <li key={`${d.a.classNumber}-${d.b.classNumber}`}>
            <button
              type="button"
              onClick={() => onSelect(d)}
              className="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
            >
              <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block font-medium text-foreground">
                  {d.a.label} <span className="font-normal text-muted-foreground">and</span> {d.b.label}
                </span>
                <span className="block text-muted-foreground">
                  {d.a.ringName} {d.a.start}–{d.a.end} · {d.b.ringName} {d.b.start}–{d.b.end} ·
                  overlap {d.overlapStart}–{d.overlapEnd}
                </span>
                <span className="sr-only">. Show on the board.</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
