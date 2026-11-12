# ADR 0006 — Reorder-only auto-ordering

## Status
Accepted. Supersedes the decision in ADR 0002; its research finding still holds.

## Context

ADR 0002 unwired the v1 optimiser because show managers arrive with a ring plan from Agility Plaza and do not want one generated from scratch. That finding is still true. What it left behind is an app that parses, displays and flags clashes, but cannot do anything about them — the manager fixes each clash by dragging cards and re-checking by eye.

Real published plans (see `docs/CONTEXT.md`) show the ring *membership* organisers choose — which judge takes which classes, entry balance across rings — is deliberate and should not be touched. The *order* within a ring is much less deliberate, and order alone decides when classes run and therefore which cross-ring classes overlap.

Measured on a real four-day Agility Plaza show (`testdata/ring-plan (13).xlsx`, 6–8 rings and ~1800 entries a day) that imports with 94 clashes: reordering alone takes it to between 9 and 47 depending on how much competitor waiting time it may trade, with one day reaching zero. Each day solves in 80–250 ms.

## Decision

### Reorder only — membership is frozen

The optimiser permutes **course blocks** within a ring, and chooses whether each block runs its heights in canonical order or reversed. Ring membership, judges, ring start times and entry totals never change.

Because blocks are atomic, a ring with *b* blocks always has *b − 1* course changes whatever the order, so ring duration, finish time and entry balance are invariant. The one exception is an imported ring whose course was split across non-adjacent positions: grouping it removes a rebuild, the finish time moves earlier, and the panel says so.

Pinned classes are hard anchors that split a ring into independently permutable segments. A manual lunch break travels with the class it follows.

### Objective: clashes against competitor day-span

`cost = ClashCountWeight × clashes + clashMinutes + DaySpanWeight × daySpan`

Clashes are priced by **count**, not minutes: shaving an overlap from 12 minutes to 8 helps no competitor. The two goals genuinely conflict — classes a dog could enter are exactly the ones that must not overlap, so removing clashes spreads a competitor's runs further across the day. Pure clash minimisation costs roughly 20% more competitor day-span.

Each ring is solved exhaustively (up to a candidate cap) inside a coordinate descent across rings, from the manager's order plus 8 randomised restarts with a fixed seed, so a plan always solves the same way. Everything is measured against the board exactly as the client sent it, unsaved drags included: that order is one of every ring's candidates and the descent's starting point, so the "before" figures describe the plan on screen and leaving a ring alone is always an option. The board is not always expressible as a block permutation — organisers do run a course's heights in a non-canonical order — so it is never normalised first. Clashes that survive are *proved* unavoidable per ring and shown with the reason: only moving a class to another ring can fix them.

### Runs in Go, gated by plan

`POST /api/optimise` is stateless: the client sends the board as it stands, including unsaved drags. Free accounts receive the real headline numbers and the unavoidable-clash diagnosis; Pro accounts also receive the orderings. A TypeScript optimiser would be ungatable and would give away the only feature that makes the app more than a spreadsheet.

### The manager chooses between real plans, then applies one whole

The panel solves the day under each of the five `ORDERING_PRESETS` weightings in parallel, merges results that are the same plan (every ring in the same order — numbers that merely round the same are not enough), drops any result beaten on both clashes and day-span (including by leaving the plan alone), and lists what remains with its actual numbers. The default is whichever option the `balanced` weighting produced.

The chosen plan is applied to every changed ring at once, with an Undo for the whole day while the panel is open. Before applying, the manager sees a read-only list of each ring's new running order. No per-ring clash counts are shown: a clash belongs to a pair of rings, so a per-ring figure would depend on what the other rings do.

## Alternatives rejected

**Revive v1's full generation.** It reassigns membership and ignores the manager's structure — the very thing ADR 0002 found managers do not want.

**Accept or reject ring by ring.** This was built first. Clashes are pairwise, so one ring's new order only pays off once its partner ring has also moved. On Saturday of the test show, accepting ring by ring went 31 → 31 → 24 → 25 → 25 → 24 → 14 → 12 clashes: five of seven clicks did nothing or made things worse. Re-solving after each accept also descended from the current order rather than the previous proposal, so the promised target drifted (9 → 11 → 10 → 12) and rings disappeared from the list.

**A slider over the five weightings.** Also built first. A fixed weighting lands differently on every day: adjacent stops often produced an identical plan, and on one day moving towards "shorter days" gave fewer clashes *and* longer days. Named stops promised trade-offs the day did not deliver.

## Consequences

**Gains:**
- Clash removal without disturbing anything the organiser deliberately chose
- Every number shown describes a plan the manager can actually apply
- A gated, server-side feature that differentiates Pro

**Trade-offs:**
- Clashes caused by ring membership remain; the panel can only name them
- Opening the panel costs five solves, roughly 0.5–1 s per day
- The `ORDERING_PRESETS` weights were measured on one show. Weighting day-span too hard collapses the clash gain entirely (one candidate gave back 86 of the 94), so changing them needs re-measuring
- Go now holds a port of the frontend timing engine; the two must agree, enforced by `npm run check:timing-parity`
- The presets were tuned on an all-Graded show. `testdata/kelluki-sept-2026.xlsx` now provides a mixed Graded/Combined/ABC plan, but no test yet asserts the Graded/Combined course-sharing rule against it
- `ReorderOptions.FrozenRings` is still supported but unused by the UI. Bringing back a "keep this ring" control requires the re-solve to start from the previous proposal, or the drift above returns
- The v1 `Schedule` generator remains in `schedule/scheduler.go`, still unwired
