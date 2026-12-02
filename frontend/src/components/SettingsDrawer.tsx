import { useId, useState, type ReactNode } from 'react'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { CircleAlert, Info } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import type { TimingConfig } from '../types'

/**
 * Props for `SettingsDrawer`.
 *
 * - `open`: whether the drawer is showing.
 * - `onClose`: called when the organiser closes it (×, Escape, or a click
 *   outside).
 * - `timing`: the show's current timing settings, e.g. 90 seconds per dog for
 *   Agility, a 5-minute walk and a 30-minute lunch.
 * - `onChange`: called with the whole new TimingConfig each time a setting
 *   changes to a valid value. Every day's times and clashes are recalculated
 *   from it straight away (PlanPage's `updateTiming`).
 */
interface Props {
  open: boolean
  onClose: () => void
  timing: TimingConfig
  onChange: (timing: TimingConfig) => void
}

/**
 * The Show settings drawer: the per-dog run times, walk and course-change
 * times, and the judges' lunch break that every class time is worked out from.
 */
export default function SettingsDrawer({ open, onClose, timing, onChange }: Props) {
  const lunchEnabled = (timing.lunchBreakMins ?? 0) > 0

  return (
    <Sheet open={open} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Show settings</SheetTitle>
          <SheetDescription>
            Changes apply immediately and recalculate all ring timings and clash detection.
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-4">
          <FieldGroup>
            <NumberField
              label="Agility — secs per dog"
              value={timing.secsPerDogAgility}
              min={1}
              max={600}
              onCommit={n => onChange({ ...timing, secsPerDogAgility: n })}
            />

            <NumberField
              label="Jumping / Steeplechase — secs per dog"
              value={timing.secsPerDogOther}
              min={1}
              max={600}
              onCommit={n => onChange({ ...timing, secsPerDogOther: n })}
            />

            <NumberField
              label="Course walk (min)"
              value={timing.walkMins}
              min={0}
              max={60}
              onCommit={n => onChange({ ...timing, walkMins: n })}
            />

            <NumberField
              label={
                <>
                  Course change (min)
                  <Tooltip>
                    <TooltipTrigger className="cursor-default text-muted-foreground">
                      <Info size={13} />
                    </TooltipTrigger>
                    <TooltipContent>Added on top of walk time</TooltipContent>
                  </Tooltip>
                </>
              }
              value={timing.changeMins}
              min={0}
              max={60}
              onCommit={n => onChange({ ...timing, changeMins: n })}
            />

            <Field orientation="horizontal">
              <Checkbox
                checked={lunchEnabled}
                onCheckedChange={checked =>
                  onChange({ ...timing, lunchBreakMins: checked ? 30 : 0 })
                }
              />
              <FieldLabel>Judge lunch break per ring</FieldLabel>
            </Field>

            {lunchEnabled && (
              <NumberField
                className="pl-6"
                label={
                  <>
                    Lunch break duration (min)
                    <Tooltip>
                      <TooltipTrigger className="cursor-default text-muted-foreground">
                        <Info size={13} />
                      </TooltipTrigger>
                      <TooltipContent>Inserted at the class boundary closest to 13:00</TooltipContent>
                    </Tooltip>
                  </>
                }
                value={timing.lunchBreakMins}
                min={1}
                max={180}
                onCommit={n => onChange({ ...timing, lunchBreakMins: n })}
              />
            )}

            <div className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Defaults: </span>
              90s agility · 60s other · 5 min walk · 10 min change
            </div>
          </FieldGroup>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/**
 * Props for `NumberField`.
 *
 * - `label`: the field's label; `ReactNode` (anything React can draw) so it
 *   can hold an info tooltip beside the words.
 * - `value`: the setting's current value, e.g. 90.
 * - `min`, `max`: the whole numbers the setting accepts, e.g. 0 and 60 for a
 *   walk in minutes.
 * - `onCommit`: called with each new valid value as the organiser types.
 * - `className` (optional): extra classes for the field, e.g. an indent.
 */
interface NumberFieldProps {
  label: ReactNode
  value: number
  min: number
  max: number
  onCommit: (n: number) => void
  className?: string
}

/**
 * A whole-number setting that never hands the plan an unusable value.
 *
 * The input keeps its own text while the organiser types, and passes a value
 * on only when that text is a whole number from `min` to `max`. Without this,
 * clearing the box to type a new number would set the setting to NaN ("not a
 * number", what parseInt("") gives), and every class time on the board would
 * break, be kept across a reload and could be saved to the account.
 *
 * While the text isn't usable the plan keeps the last good value and a note
 * under the box says what to enter. Leaving the box puts that last good value
 * back in it.
 */
function NumberField({ label, value, min, max, onCommit, className }: NumberFieldProps) {
  // useId gives this field a unique id, e.g. ":r3:", to tie the note to the box.
  const hintId = useId()
  const [text, setText] = useState(String(value))
  // If the setting changes from outside while the box shows an older value
  // (the lunch checkbox setting 30, say), show the new one. This is React's
  // "adjust state while rendering" pattern: compare with the value seen last
  // time and update the text in the same render.
  const [seenValue, setSeenValue] = useState(value)
  if (value !== seenValue) {
    setSeenValue(value)
    setText(String(value))
  }

  // Number("") is 0, so an empty box is checked for separately.
  const parse = (t: string) => {
    const n = Number(t)
    return t.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null
  }
  const usable = parse(text) !== null

  return (
    <Field className={className}>
      <FieldLabel className="flex items-center gap-1">{label}</FieldLabel>
      {/* aria-invalid tells screen readers the text isn't accepted. Its
          styling is drawn in ink, overriding the UI kit's red: red is kept
          for clashes (DESIGN.md, the Red Pen Rule). */}
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        aria-invalid={!usable}
        aria-describedby={usable ? undefined : hintId}
        className="aria-invalid:border-foreground aria-invalid:ring-foreground/20 dark:aria-invalid:border-foreground dark:aria-invalid:ring-foreground/20"
        onChange={e => {
          setText(e.target.value)
          const n = parse(e.target.value)
          if (n !== null && n !== value) onCommit(n)
        }}
        onBlur={() => setText(String(value))}
      />
      {!usable && (
        <p id={hintId} className="flex items-center gap-1.5 text-sm font-bold">
          <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
          Enter a whole number from {min} to {max}. Until then the plan keeps {value}.
        </p>
      )}
    </Field>
  )
}
