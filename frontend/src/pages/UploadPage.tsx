import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import type { ShowPlan } from '../types'

interface Props {
  onPlanLoaded: (plan: ShowPlan) => void
}

const DEFAULT_TIMING = {
  secsPerDogAgility: 90,
  secsPerDogOther: 60,
  walkMins: 5,
  changeMins: 10,
}

export default function UploadPage({ onPlanLoaded }: Props) {
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const [showName, setShowName] = useState('')
  const [timing, setTiming] = useState(DEFAULT_TIMING)
  const [lunchBreak, setLunchBreak] = useState(false)
  const [lunchBreakMins, setLunchBreakMins] = useState(30)

  const setTimingField = (key: keyof typeof DEFAULT_TIMING, n: number) =>
    setTiming(t => ({ ...t, [key]: n }))

  const onNumChange = (onChange: (n: number) => void) =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const n = parseInt(e.target.value, 10)
      if (!isNaN(n)) onChange(n)
    }

  const upload = useCallback(async (file: File) => {
    setLoading(true)
    setError(null)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('showName', showName)
      form.append('secsPerDogAgility', String(timing.secsPerDogAgility))
      form.append('secsPerDogOther', String(timing.secsPerDogOther))
      form.append('walkMins', String(timing.walkMins))
      form.append('changeMins', String(timing.changeMins))
      form.append('lunchBreakMins', lunchBreak ? String(lunchBreakMins) : '0')

      const res = await fetch('/api/import', { method: 'POST', body: form })
      const json = await res.json()
      if (!json.success) throw new Error(json.error ?? 'Import failed')
      onPlanLoaded(json.plan)
      navigate('/plan')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }, [showName, timing, lunchBreak, lunchBreakMins, onPlanLoaded, navigate])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) upload(file)
  }, [upload])

  const onFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) upload(file)
  }, [upload])

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-4">
        <div className="text-center space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Ring Planner</h1>
          <p className="text-sm text-muted-foreground italic">Smarter ring plans, fewer clashes</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Import ring plan with entries</CardTitle>
            <CardDescription>
              Upload the spreadsheet exported from Agility Plaza to get started. The file must be in .xlsx format.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>

              {/* Show name */}
              <Field>
                <FieldLabel>Show name</FieldLabel>
                <Input
                  type="text"
                  placeholder="e.g. Kelluki Summer Show 2026"
                  value={showName}
                  onChange={e => setShowName(e.target.value)}
                />
              </Field>

              {/* File drop zone */}
              <Field>
                <FieldLabel>Ring plan file (.xlsx)</FieldLabel>
                <label
                  className={[
                    'flex flex-col items-center justify-center w-full h-36',
                    'border-2 border-dashed rounded-lg cursor-pointer transition-colors',
                    dragging
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-primary/50 hover:bg-muted/50',
                    loading ? 'pointer-events-none opacity-60' : '',
                  ].join(' ')}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                >
                  {loading ? (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <svg className="animate-spin" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                      </svg>
                      <span className="text-sm">Importing…</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="12" y1="18" x2="12" y2="12" />
                        <line x1="9" y1="15" x2="15" y2="15" />
                      </svg>
                      <span className="text-sm">Drop your file here</span>
                      <span className="text-xs">or</span>
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={e => { e.preventDefault(); inputRef.current?.click() }}
                      >
                        Browse files
                      </Button>
                    </div>
                  )}
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    className="sr-only"
                    onChange={onFileChange}
                    disabled={loading}
                  />
                </label>
              </Field>

              {/* Timing */}
              <FieldSet>
                <FieldLegend variant="label">Timings <span className="text-xs font-normal text-muted-foreground">(you can change these later)</span></FieldLegend>
                <div className="grid grid-cols-2 gap-3">
                  <Field>
                    <FieldLabel>Agility — secs per dog</FieldLabel>
                    <Input type="number" min={10} max={180} value={timing.secsPerDogAgility}
                      onChange={onNumChange(n => setTimingField('secsPerDogAgility', n))} />

                  </Field>
                  <Field>
                    <FieldLabel>Jumping / Steeplechase</FieldLabel>
                    <Input type="number" min={10} max={180} value={timing.secsPerDogOther}
                      onChange={onNumChange(n => setTimingField('secsPerDogOther', n))} />
                  </Field>
                  <Field>
                    <FieldLabel>Course walk (min)</FieldLabel>
                    <Input type="number" min={0} max={30} value={timing.walkMins}
                      onChange={onNumChange(n => setTimingField('walkMins', n))} />
                  </Field>
                  <Field>
                    <FieldLabel>Course change (min)</FieldLabel>
                    <Input type="number" min={0} max={60} value={timing.changeMins}
                      onChange={onNumChange(n => setTimingField('changeMins', n))} />
                      <FieldDescription>Added on top of walk</FieldDescription>
                  </Field>
                </div>
              </FieldSet>

              {/* Lunch break */}
              <Field orientation="horizontal">
                <Checkbox
                  checked={lunchBreak}
                  onCheckedChange={checked => setLunchBreak(checked === true)}
                />
                <FieldLabel>Include judge lunch break per ring</FieldLabel>
              </Field>
              {lunchBreak && (
                <Field className="pl-6">
                  <FieldLabel>Lunch break duration (min)</FieldLabel>
                  <Input type="number" min={5} max={120} value={lunchBreakMins}
                    onChange={onNumChange(setLunchBreakMins)} />
                </Field>
              )}

              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}

            </FieldGroup>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
