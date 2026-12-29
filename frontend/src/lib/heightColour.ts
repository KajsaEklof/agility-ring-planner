/**
 * The colour token behind each height, keyed by every spelling a height can
 * arrive in: the full name the parser gives single-height classes ("Large")
 * and the short form that combined heights arrive in ("Int/Lge" splits into
 * "Int" and "Lge").
 *
 * The values are CSS custom property names (variables defined in index.css,
 * e.g. `--height-lge`). Cards and the key read the colour through these names
 * rather than holding hex values, so changing a height's colour is one change
 * to one variable. That is what will let organisers pick their own colours
 * later: the app would set `--height-lge` on the page and every tag follows.
 *
 * `Record<string, string>` is TypeScript for "an object whose keys and values
 * are both strings", like Go's `map[string]string`.
 */
const HEIGHT_TOKEN: Record<string, string> = {
  Large: '--height-lge', Lge: '--height-lge',
  Intermediate: '--height-int', Int: '--height-int',
  Medium: '--height-med', Med: '--height-med',
  Small: '--height-sml', Sml: '--height-sml',
  Micro: '--height-mic', Mic: '--height-mic',
  Anysize: '--height-any',
}

/**
 * The CSS colour for one height, as a `var(...)` reference, e.g.
 * heightColour('Large') returns 'var(--height-lge)'. A height the table does
 * not know (a spelling the source file has never used before) falls back to
 * the neutral Anysize colour, so a card is never left without a tag colour.
 *
 * Used by the height tag (components/HeightTag.tsx) and by the sliver card,
 * which has no room for a tag and shows the colour as its fill instead.
 */
export function heightColour(height: string): string {
  // A combined height such as "Int/Lge" takes its first part's colour here.
  const first = height.split('/')[0]
  return `var(${HEIGHT_TOKEN[first] ?? '--height-any'})`
}
