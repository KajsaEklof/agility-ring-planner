# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

UK dog agility show managers and organisers. They plan the rings for a show at a desk, on a laptop or desktop, in the days and weeks before the show. They start from the ring plan spreadsheet that Agility Plaza exports. Use on the show day itself is rare and not a design target.

Many organisers are volunteers rather than technical users. Affordances that power users take for granted, such as drag-and-drop, are not obvious to them.

## Product Purpose

Agility Ring Planner turns a pre-assigned Agility Plaza ring plan into one with fewer clashes. The organiser uploads the XLSX, sees estimated timings and clashes across every ring, reorders or moves classes, and exports the same XLSX format back to Agility Plaza. A clash is the same height and grade combination running in more than one ring at the same time (see `GLOSSARY.md`).

Success: a manager who used to spend hours juggling the plan in their head finishes it in minutes, with clashes visible and resolved where they can be, and uploads a file Agility Plaza accepts unchanged.

## Positioning

The value is in three things together, none of which leads:

1. **Clash visibility.** Timings are calculated from entries, so the organiser can see which heights and grades overlap across all rings. Nobody can hold that in their head across four to six rings.
2. **Round-trip fidelity.** The app works on the real Agility Plaza file and exports it back with every identifier and the Overview tab intact, so nothing is retyped (`docs/adr/0001-xlsx-round-trip-as-sole-format.md`).
3. **Auto-ordering.** It suggests a class order within each ring that reduces clashes, using only the levers experienced managers already use: block order and height direction. It never moves a class to another ring (`docs/adr/0006-reorder-only-auto-ordering.md`).

## Operating Context

- Input is the Agility Plaza ring plan XLSX: an Overview tab plus one Day Plan tab per show day. Output is the same file, edited.
- Each ring runs classes one after another. Timing depends on entries, per-show run, walk and course-change times, and an optional lunch break of 30 minutes or more per ring. The lunch break affects timing only and is never exported.
- Up to three neighbouring classes on the same course, with fewer than 40 entries in total, can share one course walk and run with no gap between them. The app suggests these shared walks and the organiser decides. Export marks each of these classes with `*` after its name, and import reads the marks back. It is free for every account (`docs/adr/0008-shared-walks.md`).
- Domain vocabulary (Show Plan, Day Plan, Ring, Class, Height, Grade range, Shared Walk, Unassigned Column, Combined, Graded, Anysize) is defined in `GLOSSARY.md`. UI copy uses these terms.
- Rings may be numbered or named. Heights run Lge → Int → Med → Sml → Mic in descending jump height.

## Capabilities and Constraints

- Import, clash validation, drag-and-drop editing within and between rings, per-ring judge and break settings, timing settings, auto-ordering, and XLSX export.
- Accounts via Supabase. Free users get unlimited import and validation and one saved plan, which they can export. Pro gives unlimited saved plans and sharing. Pro is enforced in both the Go API and the database (`docs/adr/0004-plan-gating-via-app-metadata.md`).
- Pro features are visible to free users. The gate dialog invites them to join the beta.
- **Undecided:** pricing and the paid-launch offer. Payments via Paddle are planned but not live.

## Brand Commitments

- Name: **Agility Ring Planner**.
- Voice: personal and founder-led. A fellow agility person who answers you personally ("message me"), not a faceless SaaS company.
- **Never promise a clash-free show.** The app minimises clashes; withdrawals, long courses and other on-the-day events can still cause them. Copy says this honestly, as the help page does.
- **Free during beta.** While in beta, every Pro feature is free, with no card required.

## Evidence on Hand

- Real published ring plans from three organisers: `testdata/real life ring plans/`.
- Real Agility Plaza exports used as fixtures in `testdata/`.
- Agility Plaza mark: `frontend/src/assets/agility_plaza.svg`. This is a third-party mark, used only to name the file format the app works with.
- No testimonials, customer logos, usage numbers or press exist. Future work must not invent them.

## Product Principles

1. **The organiser's file is sacred.** Whatever goes in comes back out intact and accepted by Agility Plaza.
2. **Show the consequence, then let the human decide.** Timing and clashes update as the organiser edits. Automation suggests, and every result can be undone.
3. **Use the managers' own levers and words.** Features and copy mirror how experienced organisers already plan, in the vocabulary they already use.
4. **Obvious beats clever, and nobody is locked out.** Every interaction must be discoverable by a non-technical volunteer without being told, and must work without a mouse or perfect eyesight (WCAG 2.2 AA; see below).
5. **Honest about limits.** No guarantees the domain can't keep.

## Accessibility & Inclusion

**Standard: WCAG 2.2 Level AA**, across the app, the landing page and the help pages. This is a hard floor, not an aspiration. A design that cannot meet it is not finished.

Many users are non-technical volunteers. The AA criteria that matter most for this product:

- **2.5.7 Dragging Movements.** Every drag-and-drop action, whether moving a class between rings, reordering within a ring, or placing from the Unassigned Column, also works with a single pointer and no dragging, such as move buttons or a "Move to ring" menu.
- **2.1.1 Keyboard** (Level A). Every edit can be done from the keyboard alone, and **2.4.7 / 2.4.11** require focus to stay visible and unobscured on the dense ring board.
- **2.5.8 Target Size (Minimum).** Interactive targets are at least 24×24 CSS px, including the small controls on class cards.
- **1.4.3 / 1.4.11 Contrast.** Text is at least 4.5:1 (3:1 for large text). Card borders, clash markers and focus rings are at least 3:1.
- **1.4.4 Resize Text / 1.4.10 Reflow.** The board stays usable at 200% text zoom.
- **4.1.3 Status Messages.** Timing recalculations, new or resolved clashes, and auto-order results are announced to screen readers.

**Binding beyond the letter of the standard:** clashes and warnings are never shown by colour alone. Every clash carries text or an icon that names it, because colour-blindness is common among the older organisers who use the app. (WCAG 1.4.1 sets the minimum. This commitment makes it explicit for the board, where colour is the tempting shortcut.)

Text must be easy to read, controls must be visible and plainly labelled, and every drag interaction needs an obvious visual cue.
