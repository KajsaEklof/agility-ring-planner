import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Info } from 'lucide-react'
import { useAuth } from '@/lib/AuthContext'
import { useCurrentPlan } from '@/lib/PlanContext'
import ConfirmDialog from '../components/ConfirmDialog'
import { displayShowName } from '../lib/showName'
import { droppedWalkLines } from '../lib/walks'
import type { DroppedWalk, ShowPlan } from '../types'
import ErrorMessage from '../components/ErrorMessage'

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

// Shown when the request never reached the server or no answer came back,
// e.g. the laptop lost its Wi-Fi. fetch() reports that as a TypeError whose
// message ("Failed to fetch", "Load failed") means nothing to an organiser.
const OFFLINE_MESSAGE =
  "Couldn't reach Agility Ring Planner. Check your internet connection, then press Generate plan again."

// Shown when the server answered with something other than our JSON, e.g. an
// HTML "502 Bad Gateway" page while the server restarts.
const SERVER_MESSAGE =
  'The planner had a problem reading your file just now. Please press Generate plan again in a minute.'

/**
 * Checks a chosen or dropped file before anything is uploaded, and returns a
 * message saying what is wrong, or null if it looks like a ring plan.
 *
 * Only the name is checked: the browser's file picker filters by `accept`, but
 * drag and drop does not, and macOS lets people switch the picker to "All
 * files". The server still checks the contents (see importErrorMessage in
 * main.go), so this is a quick early answer, not the only guard.
 *
 * `file.name` is e.g. "Ring plan 2026.xlsx" (null), "notes.md" or the older
 * "Ring plan.xls" (each gets a message naming the file and the fix).
 */
function checkRingPlanFile(file: File): string | null {
  const name = file.name.toLowerCase()
  if (name.endsWith('.xlsx')) return null
  if (name.endsWith('.xls')) {
    return `“${file.name}” is in the older Excel format. Open it in Excel, save it as an Excel Workbook (.xlsx), then choose the new file.`
  }
  return `“${file.name}” isn't an Excel spreadsheet. Choose the ring plan you downloaded from Agility Plaza; its name ends in .xlsx.`
}

/**
 * Tells the organiser which shared course walks in the file could not be kept,
 * e.g. because late entries have taken one over the limit. Does nothing when
 * `dropped` is empty.
 *
 * It stays until it is closed: competitors may already have been told that these
 * classes walk together, so it must not vanish while the board is loading. The
 * pop-up belongs to the whole app (main.tsx), so it carries over to the board.
 */
function showDroppedWalks(dropped: DroppedWalk[]) {
  if (dropped.length === 0) return
  toast(dropped.length === 1 ? "A shared course walk wasn't kept" : `${dropped.length} shared course walks weren't kept`, {
    description: (
      <>
        {droppedWalkLines(dropped).map((line, i) => (
          <p key={i} className={i > 0 ? 'mt-2' : undefined}>{line}</p>
        ))}
      </>
    ),
    duration: Infinity,
    closeButton: true,
  })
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
  // The signed-in visitor, if any. `user.is_anonymous` is true for a visitor
  // trying the app without an account; they get the note under "Generate
  // plan" saying that saving and exporting will ask for a free account.
  const { user } = useAuth()
  // The plan already on the board, if any. Importing replaces it, so when it
  // has unsaved changes Generate plan asks first (`confirmReplace` below).
  const { plan: boardPlan, hasUnsavedChanges } = useCurrentPlan()
  // True while the "Replace the plan you're working on?" dialog is showing.
  const [confirmReplace, setConfirmReplace] = useState(false)

  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  // Two kinds of error, each shown where the organiser is looking when it
  // happens. `fileError` is about the chosen file and sits under the drop
  // zone, e.g. "“notes.md” isn't an Excel spreadsheet…". `error` comes back
  // from Generate plan and sits just above that button, e.g. the server
  // saying the spreadsheet has no Unassigned column.
  const [fileError, setFileError] = useState<string | null>(null)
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

      // fetch() only throws when no answer arrived at all (offline, DNS,
      // connection dropped); any HTTP status, even 500, counts as an answer.
      let res: Response
      try {
        res = await fetch('/api/import', { method: 'POST', body: form })
      } catch {
        throw new Error(OFFLINE_MESSAGE)
      }
      // .catch(() => null) turns a body that is not JSON into null instead of
      // a "Unexpected token '<'" error.
      const json = await res.json().catch(() => null)
      if (!json) throw new Error(SERVER_MESSAGE)
      // The server's message is already written for organisers (main.go).
      if (!json.success) throw new Error(json.error ?? SERVER_MESSAGE)
      onPlanLoaded(json.plan)
      navigate('/plan')
      showDroppedWalks(json.droppedWalks ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : SERVER_MESSAGE)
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

  // Takes a file the organiser chose or dropped. A file that isn't an .xlsx
  // is not kept: the drop zone goes back to empty and says why, so Generate
  // plan can't send it. Either way, an error from an earlier attempt is
  // cleared, since it was about a different file.
  const chooseFile = useCallback((f: File) => {
    const problem = checkRingPlanFile(f)
    setFileError(problem)
    setError(null)
    setFile(problem ? null : f)
    setSampleLoaded(false)
  }, [])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) chooseFile(f)
  }, [chooseFile])

  const onFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) chooseFile(f)
    // Empty the input so choosing the same file again (after fixing it)
    // still counts as a change and is picked up.
    e.target.value = ''
  }, [chooseFile])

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
                        onClick={e => { e.preventDefault(); setFile(null); setSampleLoaded(false); setError(null) }}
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
                    aria-invalid={fileError ? true : undefined}
                    aria-describedby={fileError ? 'ring-plan-file-error' : undefined}
                  />
                </label>
                {/* Read out as soon as it appears (ErrorMessage is an alert),
                    since focus stays on the picker. */}
                {fileError && <ErrorMessage id="ring-plan-file-error">{fileError}</ErrorMessage>}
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

              {/* Sits directly above the button just pressed, so it is in
                  view on a short laptop screen too. */}
              {error && <ErrorMessage>{error}</ErrorMessage>}

              <Button
                className="w-full"
                disabled={!file || loading}
                onClick={() => {
                  if (!file) return
                  if (hasUnsavedChanges) setConfirmReplace(true)
                  else upload(file)
                }}
              >
                {loading ? 'Importing…' : 'Generate plan'}
              </Button>

              {/* Said here, before any work, so the sign-up at Export is
                  expected rather than a wall at the end. Matches the landing
                  page's wording ("Exporting needs a free account"). Only for
                  visitors without an account; `?.` reads is_anonymous only
                  when there is a user, giving undefined (falsy) otherwise. */}
              {user?.is_anonymous && (
                <p className="text-center text-sm text-balance text-muted-foreground">
                  No account needed to see clashes and move classes. Saving or exporting asks for a free account.
                </p>
              )}

            </FieldGroup>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmReplace}
        title="Replace the plan you're working on?"
        confirmLabel="Discard changes and import"
        onCancel={() => setConfirmReplace(false)}
        onConfirm={() => {
          setConfirmReplace(false)
          if (file) upload(file)
        }}
      >
        Your changes to “{boardPlan ? displayShowName(boardPlan.showName) : 'your plan'}” aren't saved.
        Importing this file replaces it on the board.
      </ConfirmDialog>
    </div>
  )
}
