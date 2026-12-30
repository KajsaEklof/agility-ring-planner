import { useRef, useState } from 'react'
import { Menu } from '@base-ui/react/menu'
import { ArrowDown, ArrowUp, ChevronDown, Footprints, Inbox, TriangleAlert, Unlink } from 'lucide-react'
import { joinWords, type WalkOptions } from '../lib/walks'

/**
 * What the organiser asked for from the Move menu. A "discriminated union":
 * TypeScript's way of saying "exactly one of these shapes", told apart by the
 * `kind` field. It is like a Go interface with one concrete type per shape, and a
 * `switch (action.kind)` handles each one.
 *
 * - `earlier` / `later`: swap one place up or down within the class's own ring.
 * - `ring`: send the class to the end of another ring, e.g.
 *   `{ kind: 'ring', ringNumber: 2 }` means "the end of Ring 2".
 * - `unassign`: take the class off its ring and park it in the Unassigned column.
 * - `shareWalk`: walk the course together with the class after it, so there is no
 *   gap between them (docs/adr/0008-shared-walks.md).
 * - `stopSharingWalk`: give the class its own course walk again.
 */
export type MoveAction =
  | { kind: 'earlier' }
  | { kind: 'later' }
  | { kind: 'ring'; ringNumber: number }
  | { kind: 'unassign' }
  | { kind: 'shareWalk' }
  | { kind: 'stopSharingWalk' }

/** A ring as the menu needs to name it, e.g. `{ number: 2, name: "Ring 2" }`. */
export interface MoveTargetRing {
  number: number
  name: string
}

interface Props {
  /** The class in words, e.g. "#12 Lge G3–5 Agility". Names the menu and the button. */
  classLabel: string
  /**
   * Where the class is now. `'unassigned'` for a class in the Unassigned column;
   * otherwise the ring it is in, whether it is first or last there, so
   * "Earlier" and "Later" can be switched off at the ends, and `walk`: who it
   * shares a course walk with and whether the class after it could join.
   */
  where:
    | 'unassigned'
    | { ring: MoveTargetRing; isFirst: boolean; isLast: boolean; walk: WalkOptions }
  /** Every ring on the day. The class's own ring is left out of the list. */
  rings: MoveTargetRing[]
  /** Called once with the chosen action; the menu closes itself afterwards. */
  onMove: (action: MoveAction) => void
  /**
   * What this class clashes with, as one sentence (see `clashSentenceFor`), or
   * null when it does not clash. Shown at the top of the menu. A hover tooltip
   * is the only other place this appears, and keyboard and touch users cannot
   * hover, so the menu is where they read it.
   */
  clashSentence?: string | null
  /**
   * Draw the visible "Move ▾" label in the bottom-right corner of the button.
   * Pass false when the card draws its own `MoveChip` in its layout, or has no
   * room for one; the button is then invisible but still covers the whole card.
   */
  showLabel: boolean
}

/**
 * The small boxed "Move ▾" label that tells people a card can be moved without
 * dragging. It is only a picture of a button: the real, clickable button is the
 * invisible one stretched over the whole card (see `MoveMenu`), so this ignores
 * the pointer (`pointer-events-none`) and is hidden from screen readers
 * (`aria-hidden`), which already hear the real button's label.
 *
 * The word "Move" is always spelled out: an arrow on its own does not tell
 * people what the control does.
 *
 * `className` is for the caller's placement, e.g. `ml-auto` to push it to the
 * right-hand end of a row.
 *
 * `leading-none` sets the line height to the text itself, so the chip is 16px
 * tall: the same height as a 12px line of card text, so it can sit in a card's
 * row without making the row taller. Exported so a card can place the chip
 * inside its own rows, where it never covers the card's text.
 */
export function MoveChip({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={[
        'pointer-events-none inline-flex shrink-0 items-center gap-0.5 rounded border-2 border-foreground/70 bg-background/80 px-1 text-xs leading-none font-medium text-foreground',
        className,
      ].join(' ')}
    >
      Move
      <ChevronDown className="size-3" />
    </span>
  )
}

/**
 * A "Move" menu for a class card: the way to move a class without dragging.
 *
 * Dragging is not obvious to everyone (many organisers are volunteers who do
 * not expect it), and it needs fine pointer control. This gives the same result
 * from a button, with plain words.
 *
 * How it sits on a card: the button is stretched to cover the whole card
 * (`absolute inset-0`), so even a card only 6px tall can be clicked or reached
 * with the keyboard. The card is also a drag handle, so pressing and moving
 * still drags; only a press-and-release without moving counts as a click and
 * opens the menu (the drag library cancels the click after a real drag).
 *
 * Why the menu is "controlled" (`open` and `onOpenChange` below): Base UI's own
 * trigger opens the menu on the mouse button going *down*, which would pop the
 * menu open at the start of every drag. A plain button that opens on *click*
 * avoids that.
 */
export default function MoveMenu({ classLabel, where, rings, onMove, showLabel, clashSentence = null }: Props) {
  const [open, setOpen] = useState(false)
  // A "ref" is a handle to the real DOM element, here the button. The menu uses
  // it to position itself next to the button and to return focus to it on close.
  const buttonRef = useRef<HTMLButtonElement>(null)

  const currentRingNumber = where === 'unassigned' ? null : where.ring.number
  // Every ring except the one the class is already in.
  const otherRings = rings.filter(r => r.number !== currentRingNumber)

  // Items share one look: a row that highlights under the pointer or keyboard
  // cursor (`data-highlighted` is set by Base UI) and dims when unavailable.
  const itemClass =
    'flex cursor-default select-none items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-muted data-[disabled]:opacity-50'

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        // Tell assistive technology this opens a menu and whether it is open.
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Move ${classLabel}`}
        className="absolute inset-0 z-0 flex cursor-[inherit] items-end justify-end rounded-[inherit] p-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
      >
        {showLabel && <MoveChip />}
      </button>

      <Menu.Root open={open} onOpenChange={setOpen}>
        <Menu.Portal>
          <Menu.Positioner anchor={buttonRef} side="bottom" align="end" sideOffset={4} className="z-50">
            <Menu.Popup
              finalFocus={buttonRef}
              className="min-w-52 max-w-80 rounded-md border-2 border-foreground bg-popover p-1 text-popover-foreground outline-none"
            >
              <Menu.Group>
                <Menu.GroupLabel className="px-2 py-1 text-xs font-medium text-muted-foreground">
                  Move {classLabel}
                </Menu.GroupLabel>

                {clashSentence && (
                  <p className="flex items-start gap-1.5 px-2 pb-2 text-xs font-medium text-clash">
                    <TriangleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                    {clashSentence}
                  </p>
                )}

                {where !== 'unassigned' && (
                  <>
                    <Menu.Item
                      className={itemClass}
                      disabled={where.isFirst}
                      onClick={() => onMove({ kind: 'earlier' })}
                    >
                      <ArrowUp aria-hidden="true" className="size-4" />
                      Earlier in {where.ring.name}
                    </Menu.Item>
                    <Menu.Item
                      className={itemClass}
                      disabled={where.isLast}
                      onClick={() => onMove({ kind: 'later' })}
                    >
                      <ArrowDown aria-hidden="true" className="size-4" />
                      Later in {where.ring.name}
                    </Menu.Item>
                  </>
                )}
              </Menu.Group>

              {/* Sharing a course walk. "Walk with next class" stays in the menu
                  when the rule doesn't allow it, dimmed and with the reason, so
                  an organiser who looks for it learns why rather than finding
                  it missing. */}
              {where !== 'unassigned' && (where.walk.next || where.walk.sharedWith.length > 0) && (
                <Menu.Group>
                  <Menu.GroupLabel className="mt-1 border-t border-border px-2 py-1 pt-2 text-xs font-medium text-muted-foreground">
                    Course walk
                  </Menu.GroupLabel>
                  {where.walk.next && (
                    <Menu.Item
                      className={itemClass}
                      disabled={where.walk.next.blocker !== null}
                      onClick={() => onMove({ kind: 'shareWalk' })}
                    >
                      <Footprints aria-hidden="true" className="size-4 shrink-0" />
                      <span className="flex flex-col">
                        Walk with next class
                        <span className="text-xs text-muted-foreground">
                          {where.walk.next.blocker ??
                            `${where.walk.next.label}, ${where.walk.next.entries} entries together`}
                        </span>
                      </span>
                    </Menu.Item>
                  )}
                  {where.walk.sharedWith.length > 0 && (
                    <Menu.Item className={itemClass} onClick={() => onMove({ kind: 'stopSharingWalk' })}>
                      <Unlink aria-hidden="true" className="size-4 shrink-0" />
                      <span className="flex flex-col">
                        Stop sharing walk
                        <span className="text-xs text-muted-foreground">
                          Now with {joinWords(where.walk.sharedWith)}
                        </span>
                      </span>
                    </Menu.Item>
                  )}
                </Menu.Group>
              )}

              {otherRings.length > 0 && (
                <Menu.Group>
                  <Menu.GroupLabel className="mt-1 border-t border-border px-2 py-1 pt-2 text-xs font-medium text-muted-foreground">
                    {where === 'unassigned' ? 'Place in ring' : 'Move to another ring'}
                  </Menu.GroupLabel>
                  {otherRings.map(r => (
                    <Menu.Item
                      key={r.number}
                      className={itemClass}
                      onClick={() => onMove({ kind: 'ring', ringNumber: r.number })}
                    >
                      {/* The class goes to the END of the ring, and the menu
                          says so rather than leave it to be discovered. */}
                      <span className="size-4" aria-hidden="true" />
                      {r.name}
                      <span className="ml-auto text-xs text-muted-foreground">at the end</span>
                    </Menu.Item>
                  ))}
                </Menu.Group>
              )}

              {where !== 'unassigned' && (
                <Menu.Item
                  className={[itemClass, 'mt-1 border-t border-border rounded-t-none pt-2'].join(' ')}
                  onClick={() => onMove({ kind: 'unassign' })}
                >
                  <Inbox aria-hidden="true" className="size-4" />
                  Move to Unassigned
                </Menu.Item>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </>
  )
}
