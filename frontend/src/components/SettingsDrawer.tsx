import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import type { TimingConfig } from '../types'

interface FieldProps {
  label: string
  hint: string
  value: number
  min: number
  max: number
  onChange: (n: number) => void
}

function Field({ label, hint, value, min, max, onChange }: FieldProps) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-medium text-foreground">{label}</label>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={e => {
          const n = parseInt(e.target.value, 10)
          if (!isNaN(n)) onChange(n)
        }}
        className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
    </div>
  )
}

interface Props {
  open: boolean
  onClose: () => void
  timing: TimingConfig
  onChange: (timing: TimingConfig) => void
}

export default function SettingsDrawer({ open, onClose, timing, onChange }: Props) {
  return (
    <Sheet open={open} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Timing settings</SheetTitle>
          <SheetDescription>
            Changes apply immediately and recalculate all ring timings and clash detection.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-5 px-4 pb-4">
          <Field
            label="Seconds per dog — Agility"
            hint="How long each dog takes in an Agility class"
            value={timing.secsPerDogAgility}
            min={10}
            max={180}
            onChange={n => onChange({ ...timing, secsPerDogAgility: n })}
          />

          <Field
            label="Seconds per dog — Jumping & Steeplechase"
            hint="How long each dog takes in a Jumping or Steeplechase class"
            value={timing.secsPerDogOther}
            min={10}
            max={180}
            onChange={n => onChange({ ...timing, secsPerDogOther: n })}
          />

          <Field
            label="Walk time (minutes)"
            hint="Course walk before each class"
            value={timing.walkMins}
            min={0}
            max={30}
            onChange={n => onChange({ ...timing, walkMins: n })}
          />

          <Field
            label="Course change (minutes)"
            hint="Extra time on top of walk when the course changes"
            value={timing.changeMins}
            min={0}
            max={60}
            onChange={n => onChange({ ...timing, changeMins: n })}
          />

          <div className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Defaults: </span>
            90s agility · 60s other · 10 min walk · 15 min change
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
