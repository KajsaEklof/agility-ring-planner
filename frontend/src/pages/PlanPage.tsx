import { useState } from 'react'
import { toast } from 'sonner'
import { Download, Settings, Save, Check } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { authFetch } from '@/lib/api'
import { useAuth } from '@/lib/AuthContext'
import { useCurrentPlan } from '@/lib/PlanContext'
import { ToolbarSlotProvider } from '@/lib/ToolbarSlot'
import type { ShowPlan, TimingConfig } from '../types'
import { recalculateDayPlan } from '../lib/timing'
import { shortDayLabel } from '../lib/dayLabel'
import { displayShowName } from '../lib/showName'
import { hasSharedWalk } from '../lib/walks'
import AppMenu from '../components/AppMenu'
import Wordmark from '../components/Wordmark'
import ClashTag from '../components/ClashTag'
import DayPlanView from '../components/DayPlanView'
import SettingsDrawer from '../components/SettingsDrawer'

interface Props {
  plan: ShowPlan
  onPlanChange: (plan: ShowPlan) => void
  savedPlanId: string | null
  onSaved: (id: string, savedPlan: ShowPlan) => void
}

/**
 * The plan board page (`/plan`): one toolbar across the top (`PlanToolbar`
 * below) and the selected day's board filling the rest of the window.
 *
 * Inputs:
 * - `plan`: the imported show, e.g. a two-day show with four rings each.
 * - `onPlanChange`: called with the whole updated show after a show-wide
 *   change (new timing settings). Edits made on a day's board go through
 *   PlanContext's `editDay` instead, so they are recorded in that day's
 *   history.
 * - `savedPlanId`: the plan's id in the organiser's account, or null if it has
 *   never been saved.
 * - `onSaved`: called after every successful save with the plan's id and the
 *   exact plan object that was saved, so the app can tell whether anything
 *   has changed since (see `markSaved` in PlanContext.tsx).
 *
 * It owns saving and exporting (both need a real account) and the show
 * settings drawer; each day board owns its own moves and clash navigation.
 */
export default function PlanPage({ plan, onPlanChange, savedPlanId, onSaved }: Props) {
  const { requireAccount, showProGate } = useAuth()
  const [exporting, setExporting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The toolbar's empty slot element, once it has been drawn (null before).
  // Kept in state, not a plain ref, so that the day board re-renders and fills
  // the slot as soon as it exists (see ToolbarSlot.tsx).
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null)

  // Board edits and their undo history (see PlanContext.tsx). Each day board
  // gets its own day's history and the means to record in it and move
  // through it.
  // `hasUnsavedChanges` is true once anything has changed since the plan was
  // imported, opened or last saved; the Save button shows it.
  const { editDay, historyFor, goToHistory, hasUnsavedChanges } = useCurrentPlan()

  const updateTiming = (timing: TimingConfig) => {
    onPlanChange({
      ...plan,
      timing,
      dayPlans: plan.dayPlans.map(d => recalculateDayPlan(d, timing)),
    })
  }


  // Saves the plan (POST first time, PATCH thereafter) and returns the saved
  // plan id, or null when the save was rejected — a free-tier quota rejection
  // opens the pro-gate dialog instead of a toast. Any other failure throws an
  // Error whose message is written for the organiser, for the caller's toast.
  const persistPlan = async (type: 'save' | 'export'): Promise<string | null> => {
    const body = JSON.stringify({
      showName: displayShowName(plan.showName),
      agilityPlazaId: plan.identifier,
      plan,
    })

    // One request: PATCH the saved plan `id`, or POST a new one when `id` is
    // null. Returns the server's JSON answer, e.g. {"success": true, "id": "…"}.
    const send = async (id: string | null) => {
      let res: Response
      try {
        res = await authFetch(id ? `/api/plans/${id}` : '/api/plans', {
          method: id ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        })
      } catch {
        // fetch() throws only when no answer arrived at all, e.g. the laptop
        // lost its Wi-Fi; its own message ("Failed to fetch") means nothing
        // to an organiser.
        throw new Error(`Couldn't reach Agility Ring Planner, so the plan wasn't saved. Check your internet connection and try again.`)
      }
      // .catch(() => null): a body that isn't JSON (an HTML error page while
      // the server restarts) becomes null instead of a parse error.
      const json = await res.json().catch(() => null)
      if (!json) throw new Error(`The plan wasn't saved: the planner had a problem just now. Please try again in a minute.`)
      return json
    }

    let id = savedPlanId
    let json = await send(id)
    // The saved copy has gone, e.g. it was deleted under Saved Plans in
    // another tab. Save the plan on the board as a new one rather than
    // losing it (handleUpdatePlan in plans.go sends this code).
    if (id && json.code === 'plan_not_found') {
      id = null
      json = await send(null)
    }

    if (json.code === 'upgrade_required') {
      // Free accounts can export, but only their one saved plan, and export
      // saves this plan first. So the rejection means a different plan is
      // already saved; say that and how to get past it, rather than implying
      // that free accounts cannot export at all.
      if (type === 'export') {
        showProGate(
          'Exporting saves this plan first, and a free account holds one saved plan. ' +
          'Delete your other plan under Saved Plans in the Menu, then export again.',
        )
        return null
      }
      showProGate(json.error)
      return null
    }
    if (!json.success) {
      // The server's own text can be technical (e.g. "supabase error: …"), so
      // it goes to the browser console for debugging, not to the organiser.
      console.error('Save failed', json.error)
      throw new Error(`The plan wasn't saved: the planner had a problem just now. Please try again in a minute.`)
    }
    // A first save (POST) returns the new id; later saves (PATCH) keep the one
    // we already have. `plan` here is the object captured when the save began.
    const savedId: string = id ?? json.id
    onSaved(savedId, plan)
    return savedId
  }

  // Export goes through the saved plan: save first, then download the XLSX
  // from /api/plans/{id}/export.
  const doExport = async () => {
    setExporting(true)
    try {
      const id = await persistPlan('export')
      if (!id) return
      let res: Response
      try {
        res = await authFetch(`/api/plans/${id}/export`, { method: 'POST' })
      } catch {
        // No answer at all, e.g. offline. The plan itself was saved just now.
        throw new Error(`Couldn't download the file: Agility Ring Planner can't be reached. Your plan is saved; check your internet connection and press Export again.`)
      }
      if (!res.ok) {
        const json = await res.json().catch(() => null)
        console.error('Export failed', res.status, json)
        if (json?.code === 'upgrade_required') {
          showProGate(json.error)
          return
        }
        throw new Error(`Couldn't make the Agility Plaza file just now. Your plan is saved; please press Export again in a minute.`)
      }
      const fileName = exportFileName(plan.showName)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      URL.revokeObjectURL(url)
      // The end of the job: say what was downloaded, what state the plan is in,
      // and the one step left. Longer than a routine toast so it can be read.
      // With a shared walk in the file there is also a duty to pass on, so the
      // message says so and stays longer still.
      const marked = hasSharedWalk(plan)
      toast.success(`“${fileName}” downloaded`, {
        description: (
          <>
            <p>{clashSummary(plan)} Next, import the file back into Agility Plaza.</p>
            {marked && (
              <p className="mt-2">
                Classes marked * share a course walk. Royal Kennel Club rules say competitors must
                be told before the day of the show.
              </p>
            )}
          </>
        ),
        duration: marked ? 25000 : 12000,
      })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed. Please try again.')
    } finally {
      setTimeout(() => setExporting(false), 500) // keep button disabled briefly to prevent double-clicks
    }
  }

  const doSave = async () => {
    setSaving(true)
    try {
      const id = await persistPlan('save')
      if (id) toast.success('Plan saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  // Both save and export require a real (non-anonymous) account.
  // requireAccount opens the upgrade modal for anonymous users and fires the
  // action automatically once the identity is linked.
  // The second argument tells the dialog which action it is interrupting, so
  // it can explain that action (see UpgradeModal's COPY).
  const exportPlan = () => requireAccount(doExport, 'export')
  const savePlan = () => requireAccount(doSave, 'save')

  const hasDays = plan.dayPlans.length > 0

  return (
    // h-full (fill the area AppShell gives us) rather than min-h-full: the board
    // below scrolls internally, so the page itself must not. That bounded height
    // is what gives the ring headers and time gutter something to stick to.
    //
    // The day tabs (`Tabs`) wrap the whole page, toolbar included, because the
    // tab buttons (`TabsList`) live in the toolbar while the day boards
    // (`TabsContent`) sit below it, and both must be inside the same `Tabs` to
    // know which day is selected. `defaultValue` is the day shown first, e.g.
    // "Saturday 12 September 2026"; it is only read when there are days.
    <Tabs
      defaultValue={hasDays ? plan.dayPlans[0].date : undefined}
      className="h-full gap-0 overflow-hidden bg-background"
    >
      {/* The provider shares the toolbar's empty slot (see ToolbarSlot.tsx)
          with the day board below, which draws its clash controls into it. */}
      <ToolbarSlotProvider slot={toolbarSlot}>
        <PlanToolbar
          plan={plan}
          onSlotRef={setToolbarSlot}
          onOpenSettings={() => setSettingsOpen(true)}
          onSave={savePlan}
          saving={saving}
          saveState={!savedPlanId ? 'never' : hasUnsavedChanges ? 'changed' : 'saved'}
          onExport={exportPlan}
          exporting={exporting}
        />

        {/* The board area. No overflow-x-hidden here: CSS promotes the other
            axis from visible to auto, which would silently make this the
            vertical scroller and strand every sticky element inside the
            board. */}
        <main className="flex min-h-0 w-full flex-1 flex-col px-4 pt-2 pb-3">
          {!hasDays ? (
            <div className="py-24 text-center text-muted-foreground">No day plans found in this file.</div>
          ) : (
            plan.dayPlans.map((day, i) => (
              // Only the selected day's panel is mounted at a time (Base UI
              // removes hidden panels from the page), so only one day board
              // fills the toolbar slot at once.
              <TabsContent key={day.date} value={day.date} className="flex min-h-0 min-w-0 flex-col">
                <DayPlanView
                  day={day}
                  timing={plan.timing}
                  onDayChange={(updated, description) => editDay(i, updated, description)}
                  history={historyFor(day.date)}
                  onGoToHistory={(position) => goToHistory(i, position)}
                />
              </TabsContent>
            ))
          )}
        </main>
      </ToolbarSlotProvider>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        timing={plan.timing}
        onChange={updateTiming}
      />
    </Tabs>
  )
}

/**
 * The name the exported spreadsheet is saved under: the show's name plus
 * "ring plan", e.g. "Kelluki September Show ring plan.xlsx", so it is easy to
 * find in Downloads and to tell apart from the file that was imported. Without
 * a show name it is "ring-plan.xlsx".
 *
 * Characters that Windows or macOS refuse in file names (\ / : * ? " < > |)
 * become spaces, and runs of spaces collapse to one.
 */
function exportFileName(showName: string | undefined): string {
  const safe = (showName ?? '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
  return safe ? `${safe} ring plan.xlsx` : 'ring-plan.xlsx'
}

/**
 * One sentence on the clashes left in the plan, for the export message.
 *
 * Examples:
 * - "No clashes left in the plan." (it never says the show will be clash-free:
 *   withdrawals and changes on the day can still cause clashes)
 * - "3 clashes left, on Thu 10 Sep."
 * - "14 clashes left, on Thu 10 Sep and Sun 13 Sep."
 */
function clashSummary(plan: ShowPlan): string {
  const days = plan.dayPlans.filter(d => (d.clashes?.length ?? 0) > 0)
  const total = days.reduce((n, d) => n + d.clashes.length, 0)
  if (total === 0) return 'No clashes left in the plan.'
  const labels = days.map(d => shortDayLabel(d.date))
  // "a, b and c": every label but the last joined by commas, then "and".
  const list = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0]
  return `${total} clash${total === 1 ? '' : 'es'} left, on ${list}.`
}

/**
 * The Save button's words for each save state (see `saveState` below): `text`
 * on screen, `aria` for screen readers, which also hear it when the words are
 * collapsed to the icon on a narrow window.
 */
const SAVE_LABEL = {
  never: { text: 'Save plan', aria: 'Save plan (not saved yet)' },
  changed: { text: 'Save changes', aria: 'Save changes (unsaved changes)' },
  saved: { text: 'Saved', aria: 'Saved (no unsaved changes)' },
} as const

/**
 * Props for `PlanToolbar`. Everything it shows or does comes from `PlanPage`;
 * the toolbar holds no state of its own.
 */
interface PlanToolbarProps {
  /** The open show, for its name, its Agility Plaza ID and its days. */
  plan: ShowPlan
  /** Receives the toolbar's empty slot element so the page can share it (see ToolbarSlot.tsx). */
  onSlotRef: (el: HTMLElement | null) => void
  /** Opens the show settings drawer (class timings, walk times and so on). */
  onOpenSettings: () => void
  /** Saves the plan to the organiser's account. */
  onSave: () => void
  /** True while a save is in flight; the button then reads "Saving…" and is disabled. */
  saving: boolean
  /**
   * Where the plan stands against its saved copy, which sets the Save
   * button's words:
   * - 'never': not saved to the account yet ("Save plan").
   * - 'changed': saved before, changed since ("Save changes", with a dot).
   * - 'saved': the saved copy matches the board ("Saved", with a tick).
   * `'never' | 'changed' | 'saved'` is a TypeScript union of string literals:
   * the value must be exactly one of those three strings.
   */
  saveState: 'never' | 'changed' | 'saved'
  /** Downloads the plan as the Agility Plaza XLSX. */
  onExport: () => void
  /** True while an export is in flight. */
  exporting: boolean
}

/**
 * The plan board's toolbar, which replaces the app's navigation bar on this
 * page: two compact rows, so the board below gets as much of the window's
 * height as possible.
 *
 * Row 1, about the plan as a whole:
 * - Left: the wordmark (the drawn jump wing and the app's name, a link back to
 *   the home page), the Beta
 *   badge, then the show's name and its Agility Plaza ID. The name truncates
 *   with "…" on a narrow window and shows in full in a tooltip.
 * - Right: Show settings, Save, Export (Export last because it is where the
 *   work ends), then Menu (`AppMenu`, the site navigation and account).
 *   Below 1280px (`xl:`) "Show settings" and below 1024px (`lg:`) the Save
 *   label collapse to their icons; each keeps an `aria-label` so a screen
 *   reader still hears the full name.
 *
 * Row 2, the working controls for the board:
 * - One tab per show day, each with its own clash count.
 * - The slot that the selected day fills with its clash count, "Next clash",
 *   "Auto-order" and day figures (drawn by `DayPlanView`).
 */
function PlanToolbar({
  plan,
  onSlotRef,
  onOpenSettings,
  onSave,
  saving,
  saveState,
  onExport,
  exporting,
}: PlanToolbarProps) {
  // `plan: accountPlan` renames the context's `plan` (the account tier, e.g.
  // 'beta') so it doesn't collide with this component's `plan` prop (the
  // show). `user.is_anonymous` is true before the visitor has an account.
  const { plan: accountPlan, user } = useAuth()

  return (
    // The title strip of the plan sheet: a panel closed by a 3px ink rule, as
    // on the landing page and the other pages' navigation bar.
    <header className="z-30 flex shrink-0 flex-col border-b-[3px] border-foreground bg-card">
      {/* Row 1: what this is (app, show) on the left; what you do with the
          whole plan (settings, save, export, menu) on the right. */}
      <div className="flex items-center gap-3 px-4 pt-2.5">
        {/* The wordmark gives way to the jump-wing mark alone below 1024px. */}
        <Wordmark collapse />
        {accountPlan === 'beta' && (
          <Badge variant="outline" className="shrink-0 uppercase tracking-wider">Beta</Badge>
        )}

        <Separator orientation="vertical" className="h-5" />

        {/* `min-w-0` lets the name shrink and truncate with "…" instead of
            pushing the buttons off the row; the tooltip then shows it whole. */}
        <div className="flex min-w-0 items-baseline gap-3">
          <Tooltip>
            <TooltipTrigger
              render={
                <h1 className="truncate font-display text-lg leading-tight font-extrabold" tabIndex={-1}>
                  {displayShowName(plan.showName)}
                </h1>
              }
            />
            <TooltipContent side="bottom">{displayShowName(plan.showName)}</TooltipContent>
          </Tooltip>
          {plan.identifier && (
            <span className="hidden whitespace-nowrap text-xs text-muted-foreground md:inline">
              Agility Plaza Show ID: {plan.identifier}
            </span>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button variant="ghost" onClick={onOpenSettings} aria-label="Show settings">
            <Settings aria-hidden="true" />
            <span className="hidden xl:inline">Show settings</span>
          </Button>
          {/* Save says in words whether the board matches the saved copy,
              so an organiser can tell at a glance whether closing the tab
              would lose anything. While there are unsaved changes a small ink
              dot sits on the icon, so the cue survives below 1024px where the
              words collapse; the aria-label carries the full state for screen
              readers. The button stays enabled when saved: pressing it then
              simply saves again, which is harmless. */}
          <Button
            variant="ghost"
            onClick={onSave}
            disabled={saving}
            aria-label={saving ? 'Saving…' : SAVE_LABEL[saveState].aria}
          >
            <span className="relative inline-flex" aria-hidden="true">
              {saveState === 'saved' ? <Check /> : <Save />}
              {saveState === 'changed' && (
                <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground ring-2 ring-card" />
              )}
            </span>
            <span className="hidden lg:inline">{saving ? 'Saving…' : SAVE_LABEL[saveState].text}</span>
          </Button>
          {/* `min-w` stops the button changing width when its label swaps to
              "Exporting…", which would shift the Menu button under the pointer. */}
          {/* The tooltip says, before the click, what Export produces and,
              for a visitor without an account, that it will ask for a free
              one, so the sign-up dialog is not a surprise. It renders the
              Button as its trigger (`render`), so there is one focusable
              element, not a wrapper around the button. */}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button variant="outline" onClick={onExport} disabled={exporting} className="ml-1 min-w-[7.5rem]">
                  <Download aria-hidden="true" />
                  {exporting ? 'Exporting…' : 'Export'}
                </Button>
              }
            />
            <TooltipContent side="bottom">
              {user?.is_anonymous
                ? 'Download the XLSX for Agility Plaza. Needs a free account; you’ll be asked to create one.'
                : 'Download the XLSX to upload back to Agility Plaza.'}
            </TooltipContent>
          </Tooltip>
          <Separator orientation="vertical" className="mx-1 h-6" />
          <AppMenu />
        </div>
      </div>

      {/* Row 2: the working controls for the board: which day, and that
          day's clashes and Auto-order. Wraps on a narrow window. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
      {plan.dayPlans.length > 0 && (
        <TabsList className="shrink-0">
          {plan.dayPlans.map((day) => (
            <TabsTrigger key={day.date} value={day.date} className="px-2.5" title={day.date}>
              {/* "Sat 23 Aug" on screen, the full date for screen readers and
                  in the hover title. */}
              <span aria-hidden="true">{shortDayLabel(day.date)}</span>
              <span className="sr-only">{day.date}</span>
              {(day.clashes?.length ?? 0) > 0 && (
                // The tab shows the number and the warning triangle; the word
                // is kept for screen readers only, so a three-day show's tabs
                // still fit on one row. The triangle is the non-colour cue.
                <ClashTag solid className="text-xs">
                  {day.clashes.length}
                  <span className="sr-only"> {day.clashes.length === 1 ? 'clash' : 'clashes'}</span>
                </ClashTag>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      )}

      {/* The selected day's controls are drawn in here (see ToolbarSlot.tsx).
          `ref={onSlotRef}` hands this element to the page once it exists.
          `empty:hidden` removes it, and the gap around it, if no day fills it. */}
      <div ref={onSlotRef} className="flex flex-1 flex-wrap items-center gap-2 empty:hidden" />
      </div>
    </header>
  )
}
