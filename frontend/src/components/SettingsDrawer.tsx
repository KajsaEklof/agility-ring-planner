import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Info } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import type { TimingConfig } from '../types'

interface Props {
  open: boolean
  onClose: () => void
  timing: TimingConfig
  onChange: (timing: TimingConfig) => void
}

export default function SettingsDrawer({ open, onClose, timing, onChange }: Props) {
  const lunchEnabled = (timing.lunchBreakMins ?? 0) > 0
  const num = (e: React.ChangeEvent<HTMLInputElement>) => parseInt(e.target.value, 10)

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
            <Field>
              <FieldLabel>Agility — secs per dog</FieldLabel>
              <Input type="number" value={timing.secsPerDogAgility} placeholder="90"
                onChange={e => onChange({ ...timing, secsPerDogAgility: num(e) })} />
            </Field>

            <Field>
              <FieldLabel>Jumping / Steeplechase — secs per dog</FieldLabel>
              <Input type="number" value={timing.secsPerDogOther} placeholder="60"
                onChange={e => onChange({ ...timing, secsPerDogOther: num(e) })} />
            </Field>

            <Field>
              <FieldLabel>Course walk (min)</FieldLabel>
              <Input type="number" value={timing.walkMins} placeholder="5"
                onChange={e => onChange({ ...timing, walkMins: num(e) })} />
            </Field>

            <Field>
              <FieldLabel className="flex items-center gap-1">
                Course change (min)
                <Tooltip>
                  <TooltipTrigger className="cursor-default text-muted-foreground">
                    <Info size={13} />
                  </TooltipTrigger>
                  <TooltipContent>Added on top of walk time</TooltipContent>
                </Tooltip>
              </FieldLabel>
              <Input type="number" value={timing.changeMins} placeholder="10" 
                onChange={e => onChange({ ...timing, changeMins: num(e) })} />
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
                <FieldLabel className="flex items-center gap-1">
                  Lunch break duration (min)
                  <Tooltip>
                    <TooltipTrigger className="cursor-default text-muted-foreground">
                      <Info size={13} />
                    </TooltipTrigger>
                    <TooltipContent>Inserted at the class boundary closest to 13:00</TooltipContent>
                  </Tooltip>
                </FieldLabel>
                <Input type="number" min={30} value={timing.lunchBreakMins}
                  onChange={e => onChange({ ...timing, lunchBreakMins: num(e) })} />
              </Field>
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
