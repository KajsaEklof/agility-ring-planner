import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'

/**
 * Props for `ErrorMessage`.
 *
 * - `children`: what went wrong and what to do about it, e.g. "That email or
 *   password isn't right. Check them and try again." `ReactNode` is React's
 *   type for "anything it can draw", so this can be plain text or text with a
 *   link in it.
 * - `id` (optional): lets a form control point at the message with
 *   `aria-describedby`, so a screen reader reads it with the control, e.g.
 *   "ring-plan-file-error".
 * - `className` (optional): extra classes for spacing, e.g. "mt-1".
 */
interface ErrorMessageProps {
  children: ReactNode
  id?: string
  className?: string
}

/**
 * One error message, drawn the same way everywhere in the app: bold ink with a
 * circled "!" icon in front.
 *
 * Not red: red is kept for clashes, so that red on the board always means a
 * clash (DESIGN.md, the Red Pen Rule). The icon and the bold weight do the job
 * red usually does, making the message stand out from hints and help text,
 * and they don't depend on telling colours apart.
 *
 * `role="alert"` makes a screen reader read the message out as soon as it
 * appears, without moving keyboard focus to it.
 */
export default function ErrorMessage({ children, id, className = '' }: ErrorMessageProps) {
  return (
    <p id={id} role="alert" className={`flex items-start gap-1.5 text-sm font-bold ${className}`}>
      {/* mt-0.5 lines the 16px icon up with the first line of text when the
          message wraps onto a second line. aria-hidden: the icon is
          decoration, the words carry the meaning. */}
      <CircleAlert className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}
