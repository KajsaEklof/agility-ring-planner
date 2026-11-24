import { TriangleAlert } from 'lucide-react'

/**
 * The one visual for "this is a clash" across the app: a warning triangle plus
 * words, in the judge's red pen (the `clash` colour token in index.css).
 *
 * Why a shared component: colour alone must never carry a clash (a colour-blind
 * organiser, or a greyscale printout, would lose it), so every place that marks
 * a clash pairs the red with an icon and a word. Keeping that pairing in one
 * file means the card, the day tab, the toolbar's clash count and the clash
 * list cannot drift apart.
 *
 * Props:
 * - `children`: the words to show, e.g. "Clash" on a card or "3 clashes" in a
 *   header. Never leave it empty; the text is the non-colour cue.
 * - `solid`: false (default) draws pen-coloured text on whatever is behind it,
 *   which suits a card that already has its own tinted ground. true draws white
 *   text on a pen-red pill, for small standalone badges such as the day tab.
 * - `className`: extra Tailwind classes for the caller's layout, e.g. `shrink-0`.
 *
 * Example: `<ClashTag solid>3 clashes</ClashTag>` renders a red pill reading
 * "⚠ 3 clashes" (the icon is an SVG, not a glyph).
 */
export default function ClashTag({
  children,
  solid = false,
  className = '',
}: {
  children: React.ReactNode
  solid?: boolean
  className?: string
}) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 whitespace-nowrap font-semibold',
        solid
          ? 'rounded-full bg-clash px-2 py-0.5 text-clash-foreground'
          : 'text-clash',
        className,
      ].join(' ')}
    >
      {/* Decorative: the adjacent text already says "clash", so a screen reader
          should not announce the icon as well. */}
      <TriangleAlert aria-hidden="true" className="size-3 shrink-0" strokeWidth={2.5} />
      {children}
    </span>
  )
}
