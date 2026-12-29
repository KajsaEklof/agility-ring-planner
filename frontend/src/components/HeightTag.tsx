import type { CSSProperties } from 'react'
import { HEIGHT_ABBREV } from '../lib/classLabel'
import { heightColour } from '../lib/heightColour'

/**
 * The heights in the key, in the order organisers list them (largest dogs
 * first; Intermediate sits between Large and Medium, and Micro, the smallest,
 * comes last). Anysize is left out: it is rare, never clashes, and its tag
 * spells out "Any" anyway.
 */
const KEY_HEIGHTS = ['Large', 'Intermediate', 'Medium', 'Small', 'Micro'] as const

/**
 * The tag's background. One height is one flat colour. A combined height
 * ("Int/Lge") is split down the middle, half in each height's colour, so a
 * combined class reads as both rather than as whichever came first.
 *
 * `linear-gradient(90deg, A 50%, B 50%)` with two stops at the same point
 * draws a hard edge rather than a blend: A on the left half, B on the right.
 */
function tagBackground(height: string): string {
  const parts = height.split('/')
  if (parts.length < 2) return heightColour(height)
  return `linear-gradient(90deg, ${heightColour(parts[0])} 50%, ${heightColour(parts[1])} 50%)`
}

/**
 * The tag's text: the abbreviation organisers write ("Lge"), or the combined
 * height as given ("Int/Lge"). Anysize shortens to "Any" so the tag stays
 * about as wide as the others in a narrow ring column.
 */
function tagText(height: string): string {
  if (height === 'Anysize') return 'Any'
  return HEIGHT_ABBREV[height] ?? height
}

/**
 * A class's height as a small filled tag, e.g. a blue tag reading "LGE". It
 * carries the height in both colour and word, so it reads without the key and
 * never relies on colour alone (DESIGN.md: don't show a ring by colour alone).
 *
 * Props:
 * - `height`: the class's height as the parser gives it, e.g. "Large" or
 *   "Int/Lge".
 * - `className`: extra classes for the caller's layout, e.g. `shrink-0`.
 *
 * The look (size, lettering, text colour) lives in the `.height-tag` rule in
 * index.css; this component only supplies the colour, through the
 * `background` style.
 */
export default function HeightTag({ height, className = '' }: { height: string; className?: string }) {
  // `CSSProperties` is React's type for an inline `style` object.
  const style: CSSProperties = { background: tagBackground(height) }
  return (
    <span className={['height-tag', className].join(' ')} style={style}>
      {tagText(height)}
    </span>
  )
}

/**
 * The board's key: each height's tag beside its full name, e.g.
 * "[LGE] Large  [INT] Intermediate  [MED] Medium  [SML] Small  [MIC] Micro".
 *
 * It lists the same tags the cards show, so a newcomer can learn the colours
 * once and then read the board by colour. It is built from the same tokens as
 * the cards, so if organisers can later choose colours, the key changes with
 * them without any change here.
 *
 * Rendered as a list (`<ul>`) with an accessible name, so a screen reader
 * announces "Height key, list, 5 items".
 */
export function HeightKey({ className = '' }: { className?: string }) {
  return (
    <div className={['flex items-center gap-3 text-xs', className].join(' ')}>
      {/* `id` lets the list name itself after this label (`aria-labelledby`). */}
      <span id="height-key-label" className="font-display text-[11px] font-extrabold uppercase tracking-widest">
        Key
      </span>
      <ul aria-labelledby="height-key-label" className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {KEY_HEIGHTS.map(h => (
          <li key={h} className="flex items-center gap-1.5">
            {/* The tag repeats the abbreviation next to the full name, so it
                is decoration to a screen reader, which reads the name. */}
            <span aria-hidden="true" className="flex shrink-0">
              <HeightTag height={h} />
            </span>
            <span>{h}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
