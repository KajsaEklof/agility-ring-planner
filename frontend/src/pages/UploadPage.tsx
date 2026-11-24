import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Info } from 'lucide-react'
import type { ShowPlan } from '../types'

interface Props {
  onPlanLoaded: (plan: ShowPlan) => void
}

// The made-up sample show the landing page's "Try with sample data" button
// loads. The file lives with the landing page (landing/downloads/) and the Go
// server serves it from the site root, so this absolute path works from the
// app at /app. In development the Vite dev server forwards /downloads to the
// Go server (see vite.config.ts).
const SAMPLE_PLAN_URL = '/downloads/sample-ring-plan.xlsx'
const SAMPLE_SHOW_NAME = 'Sample show'

const DEFAULT_TIMING = {
  secsPerDogAgility: 90,
  secsPerDogOther: 60,
  walkMins: 5,
  changeMins: 10,
}

export default function UploadPage({ onPlanLoaded }: Props) {
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement>(null)

  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  // True while the form holds the sample show from the landing page's
  // "Try with sample data" button, e.g. after visiting /app?sample=1. It shows
  // a short note saying what to do next, and goes back to false as soon as
  // the visitor removes the file or picks their own.
  const [sampleLoaded, setSampleLoaded] = useState(false)

  const [showName, setShowName] = useState('')
  const [timing, setTiming] = useState(DEFAULT_TIMING)
  const [lunchBreak, setLunchBreak] = useState(true)
  const [lunchBreakMins, setLunchBreakMins] = useState(30)

  const setTimingField = (key: keyof typeof DEFAULT_TIMING, e: React.ChangeEvent<HTMLInputElement>) =>
    setTiming(t => ({ ...t, [key]: parseInt(e.target.value, 10) }))

  // Sends the spreadsheet and the form's show name and timings to the Go
  // server's /api/import, which parses it into a ShowPlan, then opens the
  // planner. file is the .xlsx to import, e.g. the organiser's Agility Plaza
  // export or the sample show.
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

  // "Try with sample data" on the landing page links to /app?sample=1.
  // useSearchParams reads the ?key=value part of the address; here
  // searchParams.get('sample') is "1" when the visitor came from that button.
  const [searchParams, setSearchParams] = useSearchParams()
  // A ref is a value that survives re-renders without causing one. It makes
  // sure the sample is imported once: React's development StrictMode runs
  // every effect twice on purpose, which would otherwise import it twice.
  const sampleStarted = useRef(false)

  // When opened with ?sample=1: fetch the sample spreadsheet and fill in the
  // form with it, as if the visitor had chosen the file and typed the name.
  // Nothing is imported yet: the visitor can rename the show and change the
  // timings and lunch break, then press "Generate plan" as usual. The
  // ?sample=1 is removed from the address first, so refreshing the page
  // doesn't fetch the sample again over anything they've changed.
  useEffect(() => {
    if (searchParams.get('sample') !== '1' || sampleStarted.current) return
    sampleStarted.current = true
    setSearchParams({}, { replace: true })
    ;(async () => {
      // loading greys out the drop zone and the button while the file arrives.
      setLoading(true)
      try {
        const res = await fetch(SAMPLE_PLAN_URL)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        // A Blob is raw file bytes; wrapping it in a File gives it a name and
        // type, so it travels to /api/import exactly like a chosen file.
        const blob = await res.blob()
        const sample = new File([blob], 'sample-ring-plan.xlsx', {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
        setFile(sample)
        setShowName(SAMPLE_SHOW_NAME)
        setSampleLoaded(true)
      } catch {
        setError("Couldn't load the sample ring plan. Please try again, or upload your own file.")
      } finally {
        setLoading(false)
      }
    })()
  }, [searchParams, setSearchParams])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) { setFile(f); setSampleLoaded(false) }
  }, [])

  const onFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) { setFile(f); setSampleLoaded(false) }
  }, [])

  return (
    <div className="min-h-screen bg-background flex justify-center p-6">
      <div className="w-full max-w-lg space-y-4">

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
                  placeholder="Enter name of show..."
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
                  {file ? (
                    <div className="flex flex-col items-center gap-2">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-primary">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <polyline points="9 11 12 14 15 11" />
                        <line x1="12" y1="14" x2="12" y2="8" />
                      </svg>
                      <span className="text-sm font-medium">{file.name}</span>
                      <Button variant="ghost" size="sm" type="button"
                        onClick={e => { e.preventDefault(); setFile(null); setSampleLoaded(false) }}
                        className="text-xs text-muted-foreground h-auto py-0">
                        Remove
                      </Button>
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
                      <Button variant="outline" size="sm" type="button"
                        onClick={e => { e.preventDefault(); inputRef.current?.click() }}>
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
                    <Input type="number" value={timing.secsPerDogAgility} placeholder="90"
                      onChange={e => setTimingField('secsPerDogAgility', e)} />
                  </Field>
                  <Field>
                    <FieldLabel>Jumping / Steeplechase</FieldLabel>
                    <Input type="number" value={timing.secsPerDogOther} placeholder="60"
                      onChange={e => setTimingField('secsPerDogOther', e)} />
                  </Field>
                  <Field>
                    <FieldLabel>Course walk (min)</FieldLabel>
                    <Input type="number" value={timing.walkMins} placeholder="5"
                      onChange={e => setTimingField('walkMins', e)} />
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
                      onChange={e => setTimingField('changeMins', e)} />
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
                  <Input type="number" min={30} value={lunchBreakMins} placeholder="30"
                    onChange={e => setLunchBreakMins(parseInt(e.target.value, 10))} />
                </Field>
              )}

              {/* role="status" makes screen readers announce the note when it
                  appears, since the sample arrives a moment after the page.
                  The element is always there and only its text changes,
                  because screen readers reliably announce changes inside a
                  status area that already exists, not one that is newly added.
                  empty:hidden hides it (no gap in the form) while it's empty. */}
              <p role="status" className="text-sm text-muted-foreground empty:hidden">
                {sampleLoaded && (
                  <>
                    The sample show is ready. Change the name or timings if you like, then press{' '}
                    <strong>Generate plan</strong>.
                  </>
                )}
              </p>

              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}

              <Button
                className="w-full"
                disabled={!file || loading}
                onClick={() => file && upload(file)}
              >
                {loading ? 'Importing…' : 'Generate plan'}
              </Button>

            </FieldGroup>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
