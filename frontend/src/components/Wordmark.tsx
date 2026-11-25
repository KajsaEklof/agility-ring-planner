/**
 * The app's name with its mark, as on the landing page's title strip: a small
 * drawn jump wing (two posts, a pole across them and a foot at each post's
 * base) beside "Agility Ring Planner" in Overpass 900, the plan's heavy
 * signage lettering. It links to the landing page ("/"), which sits outside
 * the React app, so it is a plain `<a>` rather than a router `Link`.
 *
 * Props:
 * - `collapse`: when true the name is hidden below 1024px (`lg:`) and only the
 *   mark shows, for the plan board's crowded toolbar. Screen readers still hear
 *   the name either way.
 */
export default function Wordmark({ collapse = false }: { collapse?: boolean }) {
  return (
    <a
      href="/"
      className="inline-flex shrink-0 items-center gap-2 rounded-sm font-display text-[1.1rem] leading-none font-black tracking-[-0.01em] text-foreground no-underline"
    >
      {/* The jump wing, drawn in ink with round line ends. The viewBox is
          the drawing's own 40 by 28 unit canvas, scaled to the icon's size.
          `mb-1` lifts it so the pole lines up with the letters' middle. */}
      <svg
        viewBox="0 0 40 28"
        aria-hidden="true"
        className="mb-1 h-[1.2rem] w-7 shrink-0 fill-none stroke-current"
        strokeWidth={2.8}
        strokeLinecap="round"
      >
        <path d="M4 26V4M36 26V4M4 12h32M2 26h6M32 26h6" />
      </svg>
      <span className={collapse ? 'sr-only lg:not-sr-only' : undefined}>Agility Ring Planner</span>
    </a>
  )
}
