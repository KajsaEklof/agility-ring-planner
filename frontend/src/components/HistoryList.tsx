import { Redo2, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HISTORY_LIMIT, type DayHistory } from '../lib/history'

/**
 * The list of edits made on the current day, newest first, so the organiser
 * can see what they changed and step back to any point.
 * Design: docs/adr/0007-board-edit-history.md.
 *
 * Each row is one edit, e.g. "#12 Lge G3–5 Agility" over "Ring 1, position 3
 * to Ring 2, position 1". Rows come in two kinds:
 * - Applied edits (on the board now). Choosing one undoes it together with
 *   every later edit; history is only ever stepped back in order, never one
 *   earlier edit on its own.
 * - Undone edits (above the applied ones, dimmed). Choosing one redoes every
 *   undone edit up to and including it.
 * Each row's trailing label says which, and how many edits it affects.
 *
 * Props:
 * - `id`: the element id, so the toolbar button that opens the list can point
 *   at it with `aria-controls` (an accessibility link between a control and
 *   the region it shows or hides).
 * - `history`: this day's history (entries oldest first, plus how many are
 *   applied; see DayHistory in lib/history.ts).
 * - `onGoTo`: called with the history position to move to, e.g. 3 means
 *   "the first three edits applied, the rest undone".
 * - `onClose`: called by the close button and by Escape.
 *
 * Where it sits: the same place and size as the clash list (ClashList.tsx,
 * which explains why it floats over the board below 1536px wide). The board
 * shows one of the two at a time.
 */
export default function HistoryList({
  id,
  history,
  onGoTo,
  onClose,
}: {
  id: string
  history: DayHistory
  onGoTo: (position: number) => void
  onClose: () => void
}) {
  const { entries, applied } = history
  // Each entry paired with its index in `entries` (its position in time,
  // 0 for the oldest), then reversed so the newest is listed first.
  const rows = entries.map((entry, index) => ({ entry, index })).reverse()

  return (
    <div
      id={id}
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}
      className="absolute inset-y-0 right-0 z-30 flex w-80 max-w-[85%] flex-col overflow-hidden rounded-md border-2 border-foreground bg-card text-card-foreground 2xl:static 2xl:z-auto 2xl:max-w-none 2xl:shrink-0"
    >
      <div className="flex items-center justify-between border-b border-border py-1 pl-3 pr-1">
        <h2 className="text-sm font-semibold">Edits on this day</h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close the list of edits">
          <X aria-hidden="true" />
        </Button>
      </div>

      <p className="border-b border-border px-3 py-2 text-sm text-muted-foreground">
        Choose an edit to undo it and everything after it. Undone edits stay
        listed until you make a new one, so you can redo them.
      </p>

      {rows.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">
          No edits yet. Moves, pins and ring changes you make on this day will be listed here.
        </p>
      ) : (
        // `relative` for the same reason as in ClashList: it keeps each row's
        // screen-reader-only text clipped inside this scrolling list.
        <ul className="relative min-h-0 flex-1 divide-y divide-border overflow-y-auto">
          {rows.map(({ entry, index }) => {
            const undone = index >= applied
            // Undo this one and every later applied edit: applied − index edits.
            // Redo this one and every earlier undone edit: index − applied + 1.
            const count = undone ? index - applied + 1 : applied - index
            const action = undone ? 'Redo' : 'Undo'
            const actionText = count > 1 ? `${action} ${count}` : action
            return (
              // The index is a stable key: an entry keeps its index until a
              // new edit replaces the undone ones or the oldest is dropped.
              <li key={index}>
                <button
                  type="button"
                  onClick={() => onGoTo(undone ? index + 1 : index)}
                  className={[
                    'group flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground',
                    undone ? 'text-muted-foreground' : '',
                  ].join(' ')}
                >
                  <span className="min-w-0 flex-1">
                    <span className={['block font-medium', undone ? 'line-through' : 'text-foreground'].join(' ')}>
                      {entry.title}
                    </span>
                    {entry.detail && <span className="block text-muted-foreground">{entry.detail}</span>}
                    {/* What a screen reader hears after the title and detail,
                        e.g. ". Undone. Redo this and 1 earlier edit." */}
                    <span className="sr-only">
                      {`. ${undone ? 'Undone. ' : ''}${action} ${
                        count > 1
                          ? `this and ${count - 1} ${undone ? 'earlier' : 'later'} edit${count > 2 ? 's' : ''}`
                          : 'this edit'
                      }.`}
                    </span>
                  </span>
                  {/* The action, shown on hover and keyboard focus so the list
                      reads as a log until you reach for a row. */}
                  <span
                    aria-hidden="true"
                    className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    {undone ? <Redo2 className="size-3.5" /> : <Undo2 className="size-3.5" />}
                    {actionText}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
        Keeps the last {HISTORY_LIMIT} edits on this day, until the page is reloaded or another plan is opened.
      </p>
    </div>
  )
}
