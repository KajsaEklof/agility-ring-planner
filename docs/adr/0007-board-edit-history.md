# ADR 0007 — Board edit history: ordered undo over day snapshots

## Status
Accepted.

## Context

Organisers rearrange a day by moving many classes, and often change their mind a few moves later. Before this decision only some actions could be undone, each in its own way: a toast after a Move-menu move, ring delete or lunch-break removal, and Auto-order's own button while its panel was open. Drag moves, the most common edit, could not be undone at all, and nothing showed what had changed.

Every board edit already produces a new `DayPlan` (React state is never changed in place), and clock times and clashes are derived from slot order by `recalculateDayPlan`. A day also holds state that a move touches indirectly: pinned start times are released or moved, and a ring's lunch break is stored as a slot index, so inserting a class above it changes where lunch falls.

## Decision

### Ordered undo only

History is a list of entries with a cursor. Undo and redo move the cursor one step; choosing an earlier line in the history list moves it there directly, undoing every later edit (which redo can bring back). A single earlier edit is never reverted on its own.

### Entries hold whole-day snapshots

Each entry holds the day before and after the edit, plus a readable description. Undo restores the "before" day exactly, so pins, lunch-break positions and ring settings come back without per-action inverse code. Snapshots share unchanged rings and classes with neighbouring entries, so 50 of them cost little memory.

If the show's timing settings have changed since an entry was recorded, the restored day is passed through `recalculateDayPlan` with the current timing, so an undo never brings back clock times from old settings. Timing changes themselves are not in the history: they change every day of the show at once.

### One history per day, covering every board edit

Each show day has its own history, keyed by its date, so undo on one day's tab never changes a day that is not on screen. Every edit made on the board joins it: class moves (drag or Move menu), lunch-break moves and removal, pins, ring add/edit/delete, and Auto-order apply. Toasts that offer Undo call the shared undo, and only while their edit is still the latest one.

### Lifetime

History lives in memory in `PlanContext`, next to the plan, because the board for a day is unmounted when its tab is not selected. It is capped at 50 entries per day, oldest dropped first. A new edit after an undo discards the redo entries. Importing a file or opening a saved plan starts with empty history; saving keeps it. It is not written to `sessionStorage`, so a reload restores the plan without its history.

## Alternatives rejected

**Revert any single earlier move.** A later edit may have moved the same class, filled its old position, or shifted a lunch-break index, so the "old position" no longer means what it did. Picking the nearest valid position is a guess the organiser cannot predict, and it can create clashes they did not expect.

**Store each move's inverse instead of snapshots.** Smaller entries, but every kind of edit then needs its own exact reverse, including pin release and lunch-index shifts. Snapshots are correct for any edit by construction.

**Separate undo per action type.** Cmd+Z straight after deleting a ring would undo the previous class move instead, and the organiser would have to know which edits each Undo covers.

**Persist history with the plan in `sessionStorage`.** Fifty snapshots for each of several days would use a large share of the browser's roughly 5 MB allowance that the plan itself needs, and the snapshots would no longer share memory once serialised.

## Consequences

**Gains:**
- Every board edit can be undone and redone, by button, keyboard or the history list
- One undo model to explain, with no special cases per action
- Restores are exact, including pins and lunch breaks

**Trade-offs:**
- History is lost on reload, while the plan survives it
- An organiser who wants to undo only an early move must undo back to it and redo nothing after, then repeat the later moves by hand
- Undoing after a save marks the plan unsaved, even if the result matches what was saved
