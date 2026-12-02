import { useRef, type ReactNode } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

/**
 * Props for `ConfirmDialog`.
 *
 * - `open`: whether the dialog is showing.
 * - `title`: the question, naming the thing at stake, e.g.
 *   "Delete “Kelluki September Show”?".
 * - `children`: what will happen and what will be lost, in a sentence or two.
 *   `ReactNode` is React's type for "anything it can draw": text, elements, or
 *   several of them, so a description can hold a `<strong>` show name.
 * - `confirmLabel`: the confirm button's words, naming the action and its cost,
 *   e.g. "Delete plan" or "Discard changes and open". Never just "OK".
 * - `onConfirm`: runs when the organiser presses the confirm button. The
 *   dialog does not close itself; the caller closes it by setting `open` to
 *   false, usually in the same handler.
 * - `onCancel`: runs on Cancel, on Escape, and on a click outside the dialog.
 */
interface ConfirmDialogProps {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Asks the organiser to confirm an action that throws work away and can't be
 * undone with Undo, such as deleting a saved plan or replacing a plan that has
 * unsaved changes. Edits on the board don't use it: they can all be undone,
 * so they go ahead and offer Undo instead.
 *
 * The confirm button is the dialog's one yellow action, as for every dialog's
 * confirm (DESIGN.md, Buttons), and its label says exactly what will be lost.
 * Keyboard focus starts on Cancel instead, so pressing Enter straight away, or
 * a second press of the key that opened the dialog, keeps the work.
 */
export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // A ref is a handle on a drawn element. Base UI's dialog moves keyboard
  // focus to the element in `initialFocus` when it opens: here, Cancel.
  const cancelRef = useRef<HTMLButtonElement>(null)

  return (
    // onOpenChange fires with false for every way of dismissing the dialog
    // (Escape, the × button, a click on the dimmed page behind it).
    <Dialog open={open} onOpenChange={isOpen => { if (!isOpen) onCancel() }}>
      <DialogContent initialFocus={cancelRef}>
        <DialogHeader>
          <DialogTitle className="pr-8">{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancelRef} variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
