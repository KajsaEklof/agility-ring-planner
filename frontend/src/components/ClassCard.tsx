import { ClockAlert, Pin, PinOff } from 'lucide-react'
import { useDraggable } from '@dnd-kit/core'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import type { ClassSlot } from '../types'
import { gradeLabel } from '../lib/classLabel'
import { classLabel } from '../lib/classLabel'
import ClashTag from './ClashTag'
import HeightTag from './HeightTag'
import { heightColour } from '../lib/heightColour'
import MoveMenu, { MoveChip, type MoveAction, type MoveTargetRing } from './MoveMenu'
import { joinWords, type WalkOptions } from '../lib/walks'

function formatTime(t: string): string {
  return t
}

// A card is sized by its class duration, so short classes get less room than the
// full three-line layout needs. Drop lines rather than let the text spill.
//
// 'sliver' is the floor: below ~18px no text is legible at all, so the card
// becomes a bare bar filled with its height colour and defers its detail to
// hover. Roughly one
// class in six runs under 10 minutes, so this rung sees real use.
export type Density = 'full' | 'compact' | 'tiny' | 'sliver'

// The cut-offs are the heights each layout needs, worked out from its rows
// (every row is one 16px line, including the 16px Move chip) plus its padding
// (`pad` below) and a clash card's 2px border top and bottom:
// - full, three rows: 16 + 2 + 16 + 4 + 16 (rows and gaps) + 12 (py-1.5) + 4 = 70px
// - compact, two rows: 16 + 16 + 4 (py-0.5) + 4 = 40px, plus 2px so that the
//   Move chip in the bottom-right corner (16px tall, 4px in from the edge)
//   clears the first row: 42px
// - tiny, one row: 16, centred, no vertical padding
// A card shorter than its layout would clip its last row, or push the corner
// Move chip up into the row above it, so these must change if a row, the
// padding or the chip does.
function densityFor(heightPx: number): Density {
  if (heightPx >= 70) return 'full'
  if (heightPx >= 42) return 'compact'
  if (heightPx >= 18) return 'tiny'
  return 'sliver'
}

/**
 * How the time hairline marks this card. 'none' when no hairline is active —
 * the resting state, where every card reads at full strength.
 */
export type Emphasis = 'none' | 'running' | 'idle'

interface Props {
  slot: ClassSlot
  isClash: boolean
  /**
   * What this class clashes with, as one sentence, e.g. "Clashes with #14 Lge G3–4
   * Jumping in Ring 2 (both running 10:30–10:50)". Shown in the hover
   * tooltip and read out by screen readers. Null or omitted when there is no
   * clash.
   */
  clashSentence?: string | null
  /**
   * True while the clash list or "Next clash" is pointing at this card. Draws a
   * heavy ink outline so the organiser can find it on a board that is often
   * 1,700px tall. Ink rather than red: red already means "clash" on every
   * clashing card, so it cannot also mean "this is the one".
   */
  focused?: boolean
  density?: Density
  emphasis?: Emphasis
  /** Omitted in the DragOverlay, where the toggle would have nothing to act on. */
  onTogglePin?: () => void
  /**
   * Everything the Move menu needs: where this class is now, every ring it
   * could go to, and what to call when the organiser picks an action. Omitted in
   * the DragOverlay (the floating copy of a card mid-drag), which has no menu.
   */
  move?: {
    where: { ring: MoveTargetRing; isFirst: boolean; isLast: boolean; walk: WalkOptions }
    rings: MoveTargetRing[]
    onMove: (action: MoveAction) => void
  }
}

/**
 * Attaches a tooltip to a card only when there is something to say, so the
 * majority of the board carries no hover behaviour at all. Base UI needs the
 * trigger rendered as the card's own element rather than its default button —
 * the card is a drag handle, and a nested button would break both the drag and
 * the markup.
 */
function WithTooltip({ text, children }: { text: string; children: React.ReactElement }) {
  if (!text) return children
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The words for an overrun: a class pinned to start before the class before it
 * in the ring can finish. Input: how many minutes too early, e.g. 15. Output:
 * e.g. "Starts 15 min before the previous class can finish". Used for the
 * tooltip and for screen readers, so both say the same thing.
 */
function overrunText(mins: number): string {
  return `Starts ${mins} min before the previous class can finish`
}

/**
 * Holds a class at a fixed wall-clock time. Shown only on hover while the class
 * is floating with the sequence, and permanently once pinned — a pin changes how
 * the ring is timed, so it has to be visible at rest rather than on hover.
 */
function PinToggle({ isPinned, onToggle }: { isPinned: boolean; onToggle: () => void }) {
  const Icon = isPinned ? PinOff : Pin
  const label = isPinned
    ? 'Unpin class start time'
    : 'Pin to this start time'

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            // The card body is the drag handle, so the press must not reach it.
            onPointerDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); onToggle() }}
            aria-label={label}
            className={[
              // `relative z-10` lifts the pin above the card-wide Move button.
              // The icon is 11px, but the button is a 24px square (`size-6`),
              // the smallest target WCAG 2.5.8 accepts, so it can be hit
              // without landing on the Move button around it. The negative
              // margins (`-my-1.5 -mx-1`) let that square overhang the row
              // instead of making the row, and so the card, taller.
              'relative z-10 grid size-6 shrink-0 -my-1.5 -mx-1 place-items-center rounded transition-opacity hover:bg-foreground/10',
              isPinned
                ? 'text-primary opacity-100'
                : 'text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100',
            ].join(' ')}
          >
            <Icon size={11} />
          </button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

// Pure display — used inside DragOverlay where no draggable context exists
export function ClassCardDisplay({
  slot, isClash, clashSentence = null, focused = false, density = 'full', emphasis = 'none', onTogglePin, move,
}: Props) {
  const { class: cls, startTime, endTime } = slot

  const grade = gradeLabel(cls)
  const isPinned = Boolean(slot.pinnedStart)
  const overrun = slot.pinOverrunMins ?? 0

  // Only ever says what the card itself cannot. A sliver shows no text at all,
  // so it needs the lot; a card with room already shows everything except why
  // it is pinned or in conflict, and most cards are neither — which keeps
  // tooltips off the great majority of the board.
  const timing = [
    isPinned ? `Pinned to ${slot.pinnedStart}` : null,
    overrun > 0 ? overrunText(overrun) : null,
  ].filter(Boolean).join(' · ')

  // What the clash is, in words. Falls back to the bare word when the sentence
  // is not available (it is built from the whole day, so it can be missing for
  // a moment between a move and the recalculation).
  const clashText = isClash ? (clashSentence ?? 'Clash') : null

  // Who this class shares its course walk with, e.g. "Shares a course walk with
  // #23 Med G1–2 Agility", or null. The bracket beside the cards shows it; this
  // says it in words, in the tooltip and for screen readers.
  const sharedWith = move?.where.walk.sharedWith ?? []
  const walkText = sharedWith.length > 0 ? `Shares a course walk with ${joinWords(sharedWith)}` : null

  const detail = density === 'sliver'
    ? [
        clashText,
        `#${cls.numberLabel ?? cls.number} ${cls.height} ${cls.type}`,
        grade,
        `${startTime}–${endTime}`,
        `${cls.entries} entries`,
        timing || null,
        walkText,
      ].filter(Boolean).join(' · ')
    // Cards with room already show their own name, grade and times, so the
    // tooltip adds only what they cannot: why they are pinned or in conflict,
    // and who they walk the course with.
    : [clashText, timing || null, walkText].filter(Boolean).join(' · ')

  // The "you are here" outline for the clash list and "Next clash". It is an
  // `outline` (drawn outside the box, not part of layout) rather than a `ring`
  // because the running-time emphasis already uses `ring`, and the two must be
  // able to show together.
  const focusClass = focused ? 'outline-[3px] outline-offset-2 outline-foreground' : ''

  // The visible "Move ▾" chip for a tiny card, drawn in its one row (see
  // below). Full and compact cards get theirs in the bottom-right corner from
  // MoveMenu instead, always, however short the card: dragging is not obvious
  // to every organiser (PRODUCT.md), and the short cards are often the
  // clashing ones they need to move. The chip is only a picture; the real
  // button is the invisible one over the whole card (see MoveMenu). Null in
  // the DragOverlay, which has no menu.
  const moveChip = move ? <MoveChip /> : null

  // Padding per layout. The vertical padding is part of the heights in
  // `densityFor`, so change both together. A tiny card has no vertical padding
  // and centres its one row instead (`flex flex-col justify-center`), so the
  // 16px row fits the shortest tiny card (18px) inside its border.
  const pad = density === 'full'
    ? 'px-2.5 py-1.5'
    : density === 'compact'
      ? 'px-2.5 py-0.5'
      : 'flex flex-col justify-center px-2'

  // One border colour, chosen by priority, so two border-colour classes never
  // compete (Tailwind would then pick by stylesheet order, not by intent).
  // A clash is the pen red; a pin that cannot be honoured (an overrun) is the
  // next most urgent and is ink, never red, because it is not a clash
  // (DESIGN.md, the Red Pen Rule); then a plain pin; then the resting grey.
  // The height is shown by the height tag (or a sliver's fill), never by the
  // border, so this never touches the height cue.
  const borderColour = isClash
    ? 'border-clash'
    : overrun > 0
      ? 'border-foreground'
      : isPinned
        ? 'border-primary'
        : 'border-border'

  // How thick the border is. A clash and an overrun both get 2px, so each
  // stands out from a plain pinned card (1px ink); colour, the clash tint and
  // the clock icon then tell the two apart.
  const borderWidth = isClash || overrun > 0 ? 'border-2' : 'border'

  // Secondary text (entries, times). The grey `muted-foreground` is 3.9:1
  // on the pale red tint of a clash card, under the 4.5:1 that WCAG AA asks of
  // 12px text, so clash cards use the body colour at 75% (about 8:1 there).
  const mutedText = isClash ? 'text-foreground/75' : 'text-muted-foreground'

  const emphasisClass =
    emphasis === 'running' ? 'ring-2 ring-primary ring-offset-1 ring-offset-background'
    : emphasis === 'idle' ? 'opacity-35'
    : ''

  // Below the text threshold there is no room for the height tag, so the
  // card carries its height as a pale fill in the height colour with a border
  // to match (the `sliver-tone` rule in index.css, which reads `--tone`).
  if (density === 'sliver') {
    return (
      <WithTooltip text={detail}>
        <div
          // `--tone` is a CSS variable set on this element only, e.g.
          // `var(--height-lge)`. React accepts custom properties in `style`,
          // but TypeScript's style type does not list them, hence the cast.
          style={{ '--tone': heightColour(cls.height) } as React.CSSProperties}
          className={[
            'relative h-full rounded-sm border transition-opacity sliver-tone',
            emphasisClass,
            focusClass,
            // A clash adds a full 2px pen border and diagonal pen hatching
            // over the height fill, so the clash does not depend on colour
            // alone and the height still shows through it. An overrun gets a
            // 2px ink border. A pin or an overrun takes over the border
            // colour too; at rest the border stays the height colour from
            // `sliver-tone`.
            borderWidth === 'border-2' ? 'border-2' : '',
            isClash ? 'clash-hatch' : '',
            borderColour === 'border-border' ? '' : borderColour,
          ].join(' ')}
        >
          {/* A sliver has no room for text, so say it for screen readers. */}
          {isClash && <span className="sr-only">{clashText}</span>}
          {overrun > 0 && <span className="sr-only">{overrunText(overrun)}</span>}
          {walkText && <span className="sr-only">{walkText}</span>}
          {/* Invisible, but covers the whole bar so it can still be clicked
              or reached by keyboard. */}
          {move && <MoveMenu classLabel={classLabel(cls)} showLabel={false} clashSentence={clashSentence} {...move} />}
        </div>
      </WithTooltip>
    )
  }

  return (
    <WithTooltip text={detail}>
    <div
      className={[
        // `@container/card` makes this card a size container named "card",
        // so rows inside it can respond to its width (see the entries count).
        '@container/card group/card relative h-full overflow-hidden rounded-md text-xs transition-opacity',
        borderWidth,
        pad,
        emphasisClass,
        focusClass,
        // The clash is the full 2px pen border, the pale pen tint, and the
        // "Clash" label further down. The height tag stays as it is, so a
        // clashing card still says Lge/Int/Med/Sml/Mic.
        isClash ? 'bg-clash/10' : 'bg-card',
        borderColour,
      ].join(' ')}
    >
      {/* The row reads number, height, grade, type, e.g. "#12 LGE G1–3
          Agility": the same order as the class's name everywhere else
          (classLabel), so a card and a clash note read alike. Height and grade
          are read together as one label: together they say which dogs run, so
          Lge G1–3 and Lge G4–5 are different competitors, and a clash needs
          the same height and an overlapping grade. The tag replaces the
          plain-text height, so the height is said once, in colour and word
          together; the grade is bold ink, as important as the height.

          In a narrow ring column something has to give. The tag and grade
          never shrink (`shrink-0`), and neither does the Clash tag on the
          right, which must always show in full. The type and the number may
          both be cut (`truncate`, with `min-w-0` letting them get narrower
          than their text), but the type gives way first: `shrink-[999]` makes
          it shrink 999 times faster than the number, so the number is only
          cut once the type is gone, e.g. "#12 LGE G1–3 Agi…", then "#12 LGE
          G1–3", and only on the narrowest clash cards "#… LGE G1–3 Clash".
          The full name is always in the hover note and the Move menu. The
          4px gaps (`gap-1`) leave the number as much room as they can. */}
      <div className="flex items-center gap-1">
        <span className={['font-medium text-foreground truncate min-w-0', density === 'tiny' ? 'leading-tight' : ''].join(' ')}>
          #{cls.numberLabel ?? cls.number}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          <HeightTag height={cls.height} />
          {grade && (
            <span className="font-bold tabular-nums whitespace-nowrap text-foreground">{grade}</span>
          )}
        </span>
        <span className={['font-medium text-foreground truncate min-w-0 shrink-[999]', density === 'tiny' ? 'leading-tight' : ''].join(' ')}>
          {cls.type}
        </span>
        <span className="ml-auto flex items-center gap-1 shrink-0">
          {/* On the tallest cards the Clash tag moves to the row below, so a
              narrow column keeps room for the class name; shorter cards have no
              spare row and keep it here. */}
          {isClash && density !== 'full' && <ClashTag className="shrink-0">Clash</ClashTag>}
          {/* An overrun: a clock with "!" beside the pin it comes from. The
              hover tooltip says it in words ("Starts 15 min before the
              previous class can finish"); the hidden span says it to screen
              readers, which don't get tooltips. */}
          {overrun > 0 && (
            <>
              <ClockAlert size={12} className="shrink-0 text-foreground" aria-hidden="true" />
              <span className="sr-only">{overrunText(overrun)}</span>
            </>
          )}
          {onTogglePin && <PinToggle isPinned={isPinned} onToggle={onTogglePin} />}
          {/* A tiny card (a 6–13 minute class) has this one row only, and a
              chip that is always there would cut the class name down to
              "#8 SML C1–2 …", losing the class type. So here the chip appears when
              the pointer is over the card (`group-hover/card`) or the Move
              button has keyboard focus (`group-focus-within/card`). The whole
              card still opens the menu on a click, the same as every other
              card, whose always-visible chips teach that. */}
          {density === 'tiny' && moveChip && (
            <span className="hidden group-hover/card:flex group-focus-within/card:flex">{moveChip}</span>
          )}
        </span>
      </div>

      {/* The card shows only the word "Clash"; this says what it clashes with.
          `sr-only` hides it visually but leaves it for screen readers. */}
      {clashSentence && <span className="sr-only">{clashSentence}</span>}
      {walkText && <span className="sr-only">{walkText}</span>}

      {density === 'full' && (
        <div className={['mt-0.5 flex items-center gap-2', mutedText].join(' ')}>
          {isClash && <ClashTag className="shrink-0">Clash</ClashTag>}
          <span>{cls.entries} entries</span>
        </div>
      )}

      {(density === 'full' || density === 'compact') && startTime && (
        // The last row of a full or compact card. The Move chip sits in the
        // card's bottom-right corner, level with this row, so `mr-12` (48px)
        // ends the row before the chip, and `overflow-hidden` clips anything
        // that would still run under it.
        <div className={['flex items-center gap-1 overflow-hidden mr-12', mutedText, density === 'full' ? 'mt-1' : ''].join(' ')}>
          {/* The dash is always closed up ("09:12–09:39"), on every card, so
              times read the same everywhere and leave room for the chip in
              the narrowest ring column. `whitespace-nowrap` keeps the range on
              one line. */}
          <span className="font-mono whitespace-nowrap">
            {formatTime(startTime)}–{formatTime(endTime)}
          </span>
          {/* The entries count on a compact card gives way first when the
              ring column is narrow (more rings on the day), so the times are
              never cut. `@[10rem]/card:inline` is a container query: it shows
              the count only when the card's content is at least 160px wide
              (times plus count plus the chip's 48px), measured on the card
              itself (`@container/card` below), not on the window. */}
          {density === 'compact' && <span className="hidden whitespace-nowrap @[10rem]/card:inline">· {cls.entries}</span>}
        </div>
      )}

      {/* The real Move button: invisible, covering the whole card, so a click
          anywhere on the card opens the menu. On full and compact cards it
          also draws the visible "Move ▾" chip in the bottom-right corner
          (`showLabel`), 4px in from the edges. The 16px chip then always sits
          level with the card's last row (the times), never the rows above:
          the layout heights in `densityFor` guarantee it. A tiny card draws
          its chip in its one row instead (above). */}
      {move && (
        <MoveMenu
          classLabel={classLabel(cls)}
          showLabel={density === 'full' || density === 'compact'}
          clashSentence={clashSentence}
          {...move}
        />
      )}
      </div>
    </WithTooltip>
  )
}

/**
 * Where the card goes in its ring column, on top of what it shows (`Props`).
 *
 * - `top`, `height`: pixels from the top of the ring's timeline, from the
 *   class's start time and duration, e.g. 45 and 90.
 * - `inset`: pixels to leave free on the left, e.g. 10 for the bracket that joins
 *   the cards of a shared walk. 0 for every other card.
 */
interface CardProps extends Props {
  top: number
  height: number
  inset: number
}

// Draggable wrapper — absolutely positioned on its ring's timeline.
export default function ClassCard({
  slot, isClash, clashSentence, focused, top, height, inset, emphasis, onTogglePin, move,
}: CardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: slot.class.number })

  // Both refs point at the same wrapper element. `setNodeRef` registers it as the
  // thing being dragged. `setActivatorNodeRef` tells the drag library which
  // element is the drag handle, which is what lets its keyboard support ignore
  // key presses that come from buttons *inside* the card. Without it, pressing
  // Enter or Space on the Move or Pin button was read as "pick this card up".
  const setRefs = (el: HTMLDivElement | null) => {
    setNodeRef(el)
    setActivatorNodeRef(el)
  }

  return (
    <div
      ref={setRefs}
      style={{
        position: 'absolute',
        top,
        height,
        left: inset,
        right: 0,
        opacity: isDragging ? 0.35 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
      }}
      {...attributes}
      {...listeners}
      data-card=""
      // Lets the clash list find this card on the board and scroll to it
      // (`querySelector('[data-class-number="12"]')`).
      data-class-number={slot.class.number}
    >
      <ClassCardDisplay
        slot={slot}
        isClash={isClash}
        clashSentence={clashSentence}
        focused={focused}
        density={densityFor(height)}
        emphasis={emphasis}
        onTogglePin={onTogglePin}
        move={move}
      />
    </div>
  )
}
