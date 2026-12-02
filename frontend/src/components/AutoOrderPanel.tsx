import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useMutation } from '@tanstack/react-query'
import { Check, Clock, Lock, Undo2, WandSparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import type { Clash, Class, DayPlan, FinishReason, ReorderResult, RingReorder, TimingConfig } from '../types'
import { optimiseDay, applyRingOrder, type OrderingPreset } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import { recalculateDayPlan } from '../lib/timing'
import { classLabel } from '../lib/classLabel'

/**
 * Every weighting the panel offers, solved together so the manager chooses
 * between real plans for this day rather than abstract settings. Ordered from
 * clash-heavy to span-heavy weighting.
 *
 * The same weighting lands differently on every day — on one test day the two
 * clash-heavy stops gave an identical plan, on another moving towards "shorter
 * days" gave fewer clashes AND longer days — so the options are deduplicated
 * and pruned per day rather than shown as fixed stops.
 */
const PRESETS: OrderingPreset[] = ['fewestClashes', 'leanClashes', 'balanced', 'shorterDays', 'shortestDays']

/** The tuned default. If it is dropped as a duplicate or beaten, whatever replaced it is selected. */
const DEFAULT_PRESET: OrderingPreset = 'balanced'

// What the beta dialog says when a visitor without beta access tries to apply
// an auto-order. It leads with "free for beta members", the same words as the
// landing page, rather than naming a paid tier: during the beta nothing is
// paid for. The dialog's own title and text say it is free and how to join,
// so this line only names what was blocked.
const AUTO_ORDER_GATE_MESSAGE = 'Applying an auto-order needs beta access.'

// Shown when the options couldn't be worked out: no answer from the server, or
// an error from it. The server's own text (e.g. "Optimise failed (500)") goes
// to the browser console, not to the organiser.
const SOLVE_FAILED_MESSAGE =
  "Couldn't work out a new order just now. Check your internet connection, then close Auto-order and open it again."
// A fixed toast id, so a second failure replaces the toast already showing
// instead of stacking an identical one (the panel can solve twice in a row,
// e.g. under React's development mode, which runs effects twice on purpose).
const SOLVE_FAILED_TOAST = 'auto-order-failed'

interface PlanOption {
  /** The weighting that produced this plan; other weightings that produced the same plan are folded in. */
  presets: OrderingPreset[]
  result: ReorderResult
}

/**
 * - `onClose`: closes the panel.
 * - `day`: the day as it stands on the board, solved against.
 * - `timing`: the show's timing settings.
 * - `onApply(day)`: puts the reordered day on the board, recorded as one edit
 *   in the day's history (docs/adr/0007-board-edit-history.md).
 * - `onUndo`: steps the day's history back one edit. While the panel is open
 *   that edit is always the apply: the panel is modal, so nothing else can
 *   edit the day in between.
 */
interface Props {
  onClose: () => void
  day: DayPlan
  timing: TimingConfig
  onApply: (day: DayPlan) => void
  onUndo: () => void
}

/**
 * Mounted only while open (see DayPlanView), so every opening starts from a
 * clean proposal. That matters: the manager may have dragged cards since last
 * time, and a stale proposal describes a plan that no longer exists.
 *
 * The proposal is applied whole or not at all. Clashes are pairs across rings,
 * so one ring's new order only pays off once its partner ring has moved too —
 * accepting ring by ring walked the board through half-applied states that
 * could have more clashes than the plan it started from.
 */
export default function AutoOrderPanel({ onClose, day, timing, onApply, onUndo }: Props) {
  const { isPro, showProGate } = useAuth()

  // The weighting behind the option the manager clicked. Options are rebuilt
  // from the solve, so they are matched by weighting rather than identity.
  const [picked, setPicked] = useState<OrderingPreset>(DEFAULT_PRESET)

  // Whether the proposal is on the board. Its Undo goes through the day's
  // shared history (see `onUndo` in Props).
  const [applied, setApplied] = useState(false)

  // One solve per weighting, in parallel — each takes ~0.1–0.25 s server-side.
  const solve = useMutation({
    mutationFn: (against: DayPlan) =>
      Promise.all(PRESETS.map((preset) => optimiseDay(against, timing, { preset }))),
    onError: (err) => {
      console.error('Auto-order failed', err)
      toast.error(SOLVE_FAILED_MESSAGE, { id: SOLVE_FAILED_TOAST })
    },
    onSuccess: (responses) => {
      const failed = responses.find((r) => !r.success)
      if (failed) {
        console.error('Auto-order failed', failed.error)
        toast.error(SOLVE_FAILED_MESSAGE, { id: SOLVE_FAILED_TOAST })
      }
    },
  })

  const { mutate: runSolve } = solve
  const responses = solve.data?.every((r) => r.success) ? solve.data : null
  const options = useMemo(
    () => (responses ? planOptions(responses.map((r, i) => ({ preset: PRESETS[i], result: r.result }))) : []),
    [responses],
  )
  const selected = options.find((o) => o.presets.includes(picked)) ?? options[0] ?? null
  const result: ReorderResult | null = selected?.result ?? null
  const locked = responses?.some((r) => r.locked) ?? false
  const loading = solve.isPending

  // Solve once, as the panel appears, against the board as it stood. Not keyed
  // on `day`, which changes when the proposal is applied — the options on screen
  // must keep describing the plan they were solved from, which Undo restores.
  useEffect(() => {
    runSolve(day)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runSolve])

  const changedRings = (result?.rings ?? []).filter((r) => r.changed)
  const unchangedRings = (result?.rings ?? []).filter((r) => !r.changed)

  function applyAll() {
    if (changedRings.some((r) => !r.after)) {
      showProGate(AUTO_ORDER_GATE_MESSAGE)
      return
    }
    let rings = day.rings
    for (const r of changedRings) rings = applyRingOrder(rings, r.ringNumber, r.after!)
    setApplied(true)
    onApply(recalculateDayPlan({ ...day, rings }, timing))
  }

  function undo() {
    if (!applied) return
    onUndo()
    setApplied(false)
  }

  // Classes by number, for naming the read-only diff. Membership never changes,
  // so the current day serves whether or not the proposal is applied.
  const classByNumber = new Map<number, Class>(
    day.rings.flatMap((ring) => (ring.slots ?? []).map((s) => [s.class.number, s.class] as const)),
  )

  const removed = result ? result.clashesBefore - result.clashesAfter : 0

  // The organiser's own ring names, e.g. "Ring: 1" or "Main ring", looked up
  // by ring number; the server's results carry only the number.
  const ringNames = new Map(day.rings.map((ring) => [ring.number, ring.name] as const))
  const ringName = (n: number) => ringNames.get(n) || `Ring ${n}`

  // A class as the board names it in its clash notes, e.g. "#14 Lge Jumping
  // G3–4", so a clash listed here can be found on the board by the same words.
  const classText = (n: number) => {
    const cls = classByNumber.get(n)
    return cls ? classLabel(cls) : `#${n}`
  }

  // Which clashes the chosen plan clears and adds (`?? []`: the server sends
  // null for an empty list).
  const cleared = result?.cleared ?? []
  const added = result?.added ?? []

  // Without beta access the server keeps one changed ring's new order as a
  // sample (the ring with the most clashes cleared) and removes the rest, so
  // the sample is the changed ring that still has `after`.
  const sample = locked ? changedRings.find((r) => r.after) : undefined
  const hiddenRings = locked ? changedRings.filter((r) => r !== sample) : []

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {/* A wand: the panel works out the new order for you. Same icon
                as the toolbar's Auto-order button. */}
            <WandSparkles size={16} aria-hidden="true" />
            Auto-order rings
          </SheetTitle>
          {/* Finish times are kept by the reorder (docs/adr/0006), with two
              exceptions the panel lists under the numbers: a course split
              across the ring is run together, or the lunch break no longer
              fits (or now fits) where it was. */}
          <SheetDescription>
            Changes only the order of classes within each ring. Every class stays in its ring,
            with the same judge and entries. Each ring finishes at the same time unless noted below.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 flex flex-col gap-5">
          {loading && (
            <p className="text-sm text-muted-foreground">Working out the options…</p>
          )}

          {responses && options.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nothing to change: no other order for this day has fewer clashes or shorter
              competitor days than the current plan.
            </p>
          )}

          {/* The trade-off, as the real plans on offer for this day. Locked
              while a plan is applied: switching then would mean undoing first. */}
          {options.length > 1 && (
            <fieldset className="flex flex-col gap-1.5" disabled={applied}>
              <legend className="text-sm font-medium mb-1">Choose a plan</legend>
              <p className="text-xs text-muted-foreground mb-1">
                A competitor&apos;s day runs from the first class for their dog&apos;s height and grade
                to the last. Fewer clashes spread those classes further apart, so days get longer.
                {applied && ' Undo to choose a different plan.'}
              </p>
              {options.map((option, i) => {
                const isSelected = option === selected
                return (
                  <label
                    key={option.presets[0]}
                    className={`flex items-center gap-3 rounded-md border px-3 py-2 text-sm cursor-pointer transition-colors has-[:disabled]:cursor-default has-[:disabled]:opacity-60 ${
                      isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="plan-option"
                      checked={isSelected}
                      onChange={() => setPicked(option.presets[0])}
                      className="accent-primary"
                    />
                    {/* The three pieces wrap as whole phrases (`flex-wrap`,
                        each `whitespace-nowrap`): on a phone the end label
                        drops to its own line, right-aligned (`ml-auto`),
                        instead of "days 9% shorter" breaking over three. */}
                    <span className="flex flex-1 min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <span className="tabular-nums font-medium w-20 shrink-0 whitespace-nowrap">
                        {option.result.clashesAfter} clash{option.result.clashesAfter !== 1 ? 'es' : ''}
                      </span>
                      <span className="tabular-nums text-muted-foreground whitespace-nowrap">
                        {waitingLabel(option.result)}
                      </span>
                      {i === 0 && (
                        <span className="ml-auto text-xs text-muted-foreground whitespace-nowrap">Fewest clashes</span>
                      )}
                      {i === options.length - 1 && (
                        <span className="ml-auto text-xs text-muted-foreground whitespace-nowrap">Shortest days</span>
                      )}
                    </span>
                  </label>
                )
              })}
            </fieldset>
          )}

          {result && (
            <>
              {/* Headline — shown to everyone, including free accounts, so the
                  number quoted is honest rather than a tease. */}
              {/* Square-edged, like every box in the panel you can't click:
                  in this app a rounded corner means "you can click this"
                  (DESIGN.md, Shapes); the plan options above are rounded
                  because they are buttons. */}
              <div className="border p-3 flex flex-col gap-3">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums">
                    {result.clashesBefore} → {result.clashesAfter}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    clash{result.clashesAfter !== 1 ? 'es' : ''}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {/* Said about the chosen plan only: another option in the
                      list may remove more, and one trading clashes for
                      shorter days may add some. */}
                  {/* When the plan both clears and adds clashes, say both, so the
                      sentence matches the two lists below it (clears 11, makes
                      3) as well as the net figure above (11 → 3). */}
                  {cleared.length > 0 && added.length > 0
                    ? `Clears ${cleared.length} clash${cleared.length !== 1 ? 'es' : ''} and makes ${added.length} new ${added.length !== 1 ? 'ones' : 'one'}.`
                    : removed > 0
                    ? `Removes ${removed} clash${removed !== 1 ? 'es' : ''}.`
                    : removed < 0
                      ? `Adds ${-removed} clash${removed !== -1 ? 'es' : ''}.`
                      : 'Same number of clashes.'}
                  {daySpanPct(result) !== 0 &&
                    ` Competitor days ${Math.abs(daySpanPct(result))}% ${daySpanPct(result) < 0 ? 'shorter' : 'longer'}.`}
                </p>
                {/* Per ring: the day's overall finish would hide a ring that
                    isn't the last to finish. */}
                {result.rings
                  .filter((r) => r.finishBefore !== r.finishAfter)
                  .map((r) => (
                    <p
                      key={r.ringNumber}
                      className="text-xs text-foreground flex items-start gap-1.5"
                    >
                      {/* A clock, not the warning triangle: the triangle
                          means a clash everywhere else in the app. */}
                      <Clock size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>
                        {ringName(r.ringNumber)} would finish at {r.finishAfter} instead of {r.finishBefore}
                        {finishReasonText(r.finishReasons)}
                      </span>
                    </p>
                  ))}

                {changedRings.length > 0 && !locked && (
                  applied ? (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm flex items-center gap-1.5 font-medium">
                        <Check size={14} className="text-primary" /> Applied to the plan
                      </span>
                      <Button size="sm" variant="outline" onClick={undo}>
                        <Undo2 size={14} /> Undo
                      </Button>
                    </div>
                  ) : (
                    <Button disabled={loading || !isPro} onClick={applyAll}>
                      <Check size={14} /> Apply to {changedRings.length} ring
                      {changedRings.length !== 1 ? 's' : ''}
                    </Button>
                  )
                )}
              </div>

              {/* Which clashes go, by name, for everyone. The organiser can
                  find each one on the board, where it is marked Clash right
                  now, so the headline can be checked without taking it on
                  trust; this is also what makes the free view believable. */}
              {cleared.length > 0 && (
                <ClashPairList
                  title={`Clashes this clears (${cleared.length})`}
                  intro="Each one is marked Clash on your board now."
                  clashes={cleared}
                  classText={classText}
                  ringName={ringName}
                />
              )}

              {/* An option that trades clashes for shorter days says which
                  clashes it would add, so the trade is visible too. */}
              {added.length > 0 && (
                <ClashPairList
                  title={`New clashes this makes (${added.length})`}
                  intro="Not on your board now. This plan accepts them for shorter competitor days."
                  clashes={added}
                  classText={classText}
                  ringName={ringName}
                />
              )}

              {/* What moves, read-only. Deliberately no per-ring clash counts:
                  a clash belongs to a pair of rings, so a per-ring figure would
                  depend on what the other rings do. */}
              {changedRings.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">
                    What {applied ? 'changed' : 'changes'} ({changedRings.length} ring
                    {changedRings.length !== 1 ? 's' : ''})
                  </h3>
                  {locked ? (
                    <>
                      {/* One ring in full, as a sample of the real thing; the
                          other rings are named in one line instead of a box
                          each with nothing in it. */}
                      {sample && (
                        <>
                          <p className="text-xs text-muted-foreground">
                            A sample: the new order for {ringName(sample.ringNumber)}, the ring with the most
                            clashes cleared.
                          </p>
                          <RingDiff ring={sample} name={ringName(sample.ringNumber)} classByNumber={classByNumber} />
                        </>
                      )}
                      {hiddenRings.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                          New order for {nameList(hiddenRings.map((r) => ringName(r.ringNumber)))}: shown to beta
                          members.
                        </p>
                      )}
                    </>
                  ) : (
                    changedRings.map((ring) => (
                      <RingDiff
                        key={ring.ringNumber}
                        ring={ring}
                        name={ringName(ring.ringNumber)}
                        classByNumber={classByNumber}
                      />
                    ))
                  )}
                  {unchangedRings.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Unchanged: {unchangedRings.map((r) => ringName(r.ringNumber)).join(', ')}
                    </p>
                  )}
                </div>
              )}

              {/* The gate, after the evidence: what the beta adds is every
                  ring's order and applying it all at once, not the proof. */}
              {locked && changedRings.length > 0 && (
                <div className="border border-dashed p-3 flex flex-col gap-2">
                  {/* items-start + mt-0.5: the lock stays beside the first
                      line when the title wraps on a phone. */}
                  <p className="text-sm flex items-start gap-2 font-medium">
                    <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> Apply it to every ring with the beta
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Beta members see every ring&apos;s new order and apply them all in one click. Undo puts
                    the board back as it was.
                  </p>
                  <Button size="sm" onClick={() => showProGate(AUTO_ORDER_GATE_MESSAGE)}>
                    Join the beta
                  </Button>
                </div>
              )}

              {result.clashesAfter > 0 && result.unavoidable?.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">
                    Can&apos;t be fixed by reordering ({result.unavoidable.length})
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    No order of either ring separates these. To fix one, move one of its classes to
                    another ring.
                  </p>
                  <ClashPairs clashes={result.unavoidable} classText={classText} ringName={ringName} dashed />
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** How many clashes a list shows before "Show all". */
const CLASH_LIST_PREVIEW = 5

/**
 * Props for `ClashPairList` and `ClashPairs`.
 *
 * - `clashes`: the clashes to list, each a pair of classes in two rings.
 * - `classText`: names a class by its number, e.g. 14 → "#14 Lge G3–4 Jumping".
 * - `ringName`: names a ring by its number, e.g. 1 → "Ring: 1".
 * - `dashed` (optional): draws each row with a dashed edge, used for clashes
 *   that can't be fixed by reordering.
 */
interface ClashPairsProps {
  clashes: Clash[]
  classText: (n: number) => string
  ringName: (n: number) => string
  dashed?: boolean
}

/**
 * Clashes as rows of two classes, each with its ring, e.g.
 * "#12 Lge G3 Agility in Ring: 1 / with #14 Lge G3–4 Jumping in Ring: 4".
 * In ink, not red: these describe a plan, and red on screen means a clash on
 * the board (DESIGN.md, the Red Pen Rule).
 */
function ClashPairs({ clashes, classText, ringName, dashed = false }: ClashPairsProps) {
  return (
    // One square-edged box with a hairline between rows (`divide-y`), rather
    // than a box per clash: a list of eleven boxes reads heavier than the
    // clashes it lists.
    <ul className={`border divide-y ${dashed ? 'border-dashed divide-dashed' : ''}`}>
      {clashes.map((c) => (
        <li
          key={`${c.ringA}-${c.classA}-${c.ringB}-${c.classB}`}
          className="px-2.5 py-2 text-xs flex flex-col gap-0.5"
        >
          <span>
            <span className="font-medium">{classText(c.classA)}</span>
            <span className="text-muted-foreground"> in {ringName(c.ringA)}</span>
          </span>
          <span>
            <span className="text-muted-foreground">with </span>
            <span className="font-medium">{classText(c.classB)}</span>
            <span className="text-muted-foreground"> in {ringName(c.ringB)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A titled list of clashes, showing the first few and a "Show all" button for
 * the rest, so a day with 20 cleared clashes doesn't push everything else out
 * of the panel.
 *
 * Inputs: `title`, e.g. "Clashes this clears (14)"; `intro`, one line saying
 * what the list is; and the `ClashPairsProps` for the rows.
 */
function ClashPairList({ title, intro, ...rows }: ClashPairsProps & { title: string; intro: string }) {
  const [showAll, setShowAll] = useState(false)
  const hidden = rows.clashes.length - CLASH_LIST_PREVIEW
  const shown = showAll || hidden <= 0 ? rows.clashes : rows.clashes.slice(0, CLASH_LIST_PREVIEW)
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-xs text-muted-foreground">{intro}</p>
      <ClashPairs {...rows} clashes={shown} />
      {hidden > 0 && (
        // `-ml-2.5` pulls the button left by its own padding, so its words
        // line up with the list's left edge instead of sitting indented.
        <Button size="sm" variant="ghost" className="self-start -ml-2.5" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${rows.clashes.length}`}
        </Button>
      )}
    </div>
  )
}

/**
 * Names a few rings in a sentence, e.g. "Ring 1, Ring 2 and Ring 4", and
 * shortens a long list to the first two plus a count, e.g. "Ring 1, Ring 2
 * and 3 more", so the line stays short on a show with many rings.
 *
 * Input: the ring names in display order. Output: one string.
 */
function nameList(names: string[]): string {
  if (names.length <= 1) return names.join('')
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

/**
 * One ring's new running order, with where each moved class used to sit.
 * Drawn for every changed ring for beta members, and for the one sample ring
 * of a locked result; a locked result names its other rings in one line
 * instead (see `nameList`).
 *
 * Inputs: `ring`, the server's proposal for one ring; `name`, the organiser's
 * name for that ring, e.g. "Ring: 2"; `classByNumber`, every class on the day
 * looked up by its number, for naming the classes in the list.
 */
function RingDiff({ ring, name, classByNumber }: { ring: RingReorder; name: string; classByNumber: Map<number, Class> }) {
  const { after, before } = ring
  return (
    <div className="border p-2.5 flex flex-col gap-1.5">
      <p className="text-sm font-medium">
        {name}
        {/* `exact` is false when the ring had too many classes for every
            possible order to be tried, so this is the best one found. */}
        {!ring.exact && (
          <span className="text-xs text-muted-foreground font-normal"> · best order found; too many classes to try them all</span>
        )}
      </p>
      {after && (
        <ol className="flex flex-col gap-0.5 text-xs">
          {after.map((n, i) => {
            const cls = classByNumber.get(n)
            const was = before.indexOf(n)
            const moved = was !== i
            return (
              <li key={n} className={`flex gap-2 ${moved ? '' : 'text-muted-foreground'}`}>
                <span className="tabular-nums w-4 shrink-0 text-right">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate">
                  {/* Named as the board and the clash lists name it, e.g.
                      "#43 Lge C1–2 Agility". */}
                  {cls ? classLabel(cls) : `#${n}`}
                </span>
                {moved && was >= 0 && (
                  <span className="shrink-0 text-muted-foreground">was {ordinal(was + 1)}</span>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/** Change in competitor day-span, as a whole percentage of the current plan's. */
function daySpanPct(r: ReorderResult): number {
  if (r.daySpanBefore <= 0) return 0
  return Math.round(((r.daySpanAfter - r.daySpanBefore) / r.daySpanBefore) * 100)
}

/**
 * Whether two results are the same plan: every ring in the same order. Free-tier
 * results carry no orders, so for them equal exact numbers stand in — two plans
 * the manager cannot tell apart are shown once.
 */
function samePlan(a: ReorderResult, b: ReorderResult): boolean {
  if (
    a.clashesAfter !== b.clashesAfter ||
    a.clashMinutesAfter !== b.clashMinutesAfter ||
    a.daySpanAfter !== b.daySpanAfter
  ) {
    return false
  }
  return a.rings.every((ring, i) => {
    const other = b.rings[i]?.after
    if (!ring.after || !other) return true
    return ring.after.length === other.length && ring.after.every((n, k) => n === other[k])
  })
}

/**
 * The competitor-day change for one option row, e.g. "days 4% longer",
 * "days 31% shorter" or "days unchanged" (see the Competitor day-span entry in
 * GLOSSARY.md).
 */
function waitingLabel(r: ReorderResult): string {
  const pct = daySpanPct(r)
  if (pct === 0) return 'days unchanged'
  return `days ${Math.abs(pct)}% ${pct > 0 ? 'longer' : 'shorter'}`
}

/**
 * Turns one result per weighting into the choices worth showing: identical
 * plans are merged, and any plan that another plan — or the current one, left
 * alone — beats on both counts is dropped. What remains runs from fewest
 * clashes to shortest days.
 *
 * Only identical plans merge. Two different plans whose numbers merely round
 * the same stay separate, so neither is hidden behind the other's label and the
 * comparison below decides between them on exact numbers.
 */
function planOptions(solved: { preset: OrderingPreset; result: ReorderResult }[]): PlanOption[] {
  const merged: PlanOption[] = []
  for (const { preset, result } of solved) {
    const same = merged.find((o) => samePlan(o.result, result))
    if (same) same.presets.push(preset)
    else merged.push({ presets: [preset], result })
  }

  const current = solved[0]?.result
  const beats = (a: { clashes: number; span: number }, b: { clashes: number; span: number }) =>
    a.clashes <= b.clashes && a.span <= b.span && (a.clashes < b.clashes || a.span < b.span)
  const point = (r: ReorderResult) => ({ clashes: r.clashesAfter, span: r.daySpanAfter })

  const kept = merged.filter(
    (o) =>
      o.result.rings.some((r) => r.changed) &&
      !merged.some((other) => other !== o && beats(point(other.result), point(o.result))) &&
      !(current && beats({ clashes: current.clashesBefore, span: current.daySpanBefore }, point(o.result))),
  )

  // A dropped option hands its weightings to the option that beat it, so the
  // default still resolves to something when 'balanced' itself is dropped.
  for (const o of merged) {
    if (kept.includes(o)) continue
    const winner = kept
      .filter((k) => beats(point(k.result), point(o.result)))
      .sort((a, b) => a.result.clashesAfter - b.result.clashesAfter)[0]
    winner?.presets.push(...o.presets)
  }

  return kept.sort(
    (a, b) => a.result.clashesAfter - b.result.clashesAfter || a.result.daySpanAfter - b.result.daySpanAfter,
  )
}

const FINISH_REASONS: Record<FinishReason, string> = {
  courseGrouped: 'a course split across the ring now runs together, saving a rebuild',
  lunchDropped: 'no class now ends between 11:00 and 13:00, so the lunch break no longer fits',
  lunchAdded: 'a class now ends between 11:00 and 13:00, so the lunch break fits',
}

/** " — reason; reason." for a moved finish, or "." when the solver gave no reason. */
function finishReasonText(reasons: FinishReason[] | undefined): string {
  if (!reasons?.length) return '.'
  return ` — ${reasons.map((r) => FINISH_REASONS[r]).join('; ')}.`
}
