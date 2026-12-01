import { useState } from 'react'
import { toast } from 'sonner'
import { Download, Settings, Save } from 'lucide-react'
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
  const { editDay, historyFor, goToHistory } = useCurrentPlan()

  const updateTiming = (timing: TimingConfig) => {
    onPlanChange({
      ...plan,
      timing,
      dayPlans: plan.dayPlans.map(d => recalculateDayPlan(d, timing)),
    })
  }


  // Saves the plan (POST first time, PATCH thereafter) and returns the saved
  // plan id, or null when the save was rejected — a free-tier quota rejection
  // opens the pro-gate dialog instead of a toast.
  const persistPlan = async (type: 'save' | 'export'): Promise<string | null> => {
    const body = JSON.stringify({
      showName: displayShowName(plan.showName),
      agilityPlazaId: plan.identifier,
      plan,
    })

    const res = savedPlanId
      ? await authFetch(`/api/plans/${savedPlanId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
        })
      : await authFetch('/api/plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        })

    const json = await res.json()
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
    if (!json.success) throw new Error(json.error)
    // A first save (POST) returns the new id; later saves (PATCH) keep the one
    // we already have. `plan` here is the object captured when the save began.
    const id: string = savedPlanId ?? json.id
    onSaved(id, plan)
    return id
  }

  // Export goes through the saved plan: save first, then download the XLSX
  // from /api/plans/{id}/export.
  const doExport = async () => {
    setExporting(true)
    try {
      const id = await persistPlan('export')
      if (!id) return
      const res = await authFetch(`/api/plans/${id}/export`, { method: 'POST' })
      if (!res.ok) {
        const json = await res.json().catch(() => null)
        console.error('Export failed', res.status, json)
        if (json?.code === 'upgrade_required') {
          showProGate(json.error)
          return
        }
        throw new Error(json?.error ?? 'Export failed')
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'ring-plan.xlsx'
      a.click()
      URL.revokeObjectURL(url)
      toast.success('ring-plan.xlsx downloaded')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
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
          saveLabel={savedPlanId ? 'Save' : 'Save plan'}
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
  /** "Save plan" before the first save, "Save" once the plan has been saved. */
  saveLabel: string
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
  saveLabel,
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
          <Button variant="ghost" onClick={onSave} disabled={saving} aria-label={saving ? 'Saving…' : saveLabel}>
            <Save aria-hidden="true" />
            <span className="hidden lg:inline">{saving ? 'Saving…' : saveLabel}</span>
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
