import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import type { TimingConfig } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  timing: TimingConfig
  onChange: (timing: TimingConfig) => void
}

const onNum = (onChange: (n: number) => void) =>
  (e: React.ChangeEvent<HTMLInputElement>) => {
    const n = parseInt(e.target.value, 10)
    if (!isNaN(n)) onChange(n)
  }

export default function SettingsDrawer({ open, onClose, timing, onChange }: Props) {
  const lunchEnabled = (timing.lunchBreakMins ?? 0) > 0

  return (
    <Sheet open={open} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Timing settings</SheetTitle>
          <SheetDescription>
            Changes apply immediately and recalculate all ring timings and clash detection.
          </SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-4">
          <FieldGroup>
            <Field>
              <FieldLabel>Agility — secs per dog</FieldLabel>
              <Input type="number" min={10} max={180} value={timing.secsPerDogAgility}
                onChange={onNum(n => onChange({ ...timing, secsPerDogAgility: n }))} />
            </Field>

            <Field>
              <FieldLabel>Jumping / Steeplechase — secs per dog</FieldLabel>
              <Input type="number" min={10} max={180} value={timing.secsPerDogOther}
                onChange={onNum(n => onChange({ ...timing, secsPerDogOther: n }))} />
            </Field>

            <Field>
              <FieldLabel>Course walk (min)</FieldLabel>
              <Input type="number" min={0} max={30} value={timing.walkMins}
                onChange={onNum(n => onChange({ ...timing, walkMins: n }))} />
            </Field>

            <Field>
              <FieldLabel>Course change (min)</FieldLabel>
              <FieldDescription>Added on top of walk</FieldDescription>
              <Input type="number" min={0} max={60} value={timing.changeMins}
                onChange={onNum(n => onChange({ ...timing, changeMins: n }))} />
            </Field>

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
              <Field className="pl-6">
                <FieldLabel>Lunch break duration (min)</FieldLabel>
                <FieldDescription>Inserted at the class boundary closest to 13:00</FieldDescription>
                <Input type="number" min={5} max={120} value={timing.lunchBreakMins}
                  onChange={onNum(n => onChange({ ...timing, lunchBreakMins: n }))} />
              </Field>
            )}

            <div className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Defaults: </span>
              90s agility · 60s other · 10 min walk · 15 min change
            </div>
          </FieldGroup>
        </div>
      </SheetContent>
    </Sheet>
  )
}
