# Ring Planner v2 — Task Order

## Phase 1 — Parser + Export ✅

1. ✅ Add `excelize` as the Go XLSX parsing/writing library
2. ✅ Redesign the data model: `ShowPlan` → `[]DayPlan` → `[]Ring` → `[]ClassSlot`
   - `Class` gains: Agility Plaza ID, Heights annotation (for Anysize)
   - `DayPlan` gains: date label, unassigned class list
   - `ShowPlan` gains: show identifier (from Overview tab), raw Overview tab cells (pass-through)
3. ✅ `/api/import` endpoint — parse uploaded XLSX → return `ShowPlan` as JSON
4. ✅ `/api/export` endpoint — accept edited `ShowPlan` JSON → write XLSX
   - Auto-recalculate `Runs` count per ring from sum of entries
   - Preserve Overview tab unchanged
   - Preserve Heights annotation rows in position relative to Anysize classes
   - Lunch Break does not appear in export

## Phase 2 — UI rewrite ✅

5. ✅ Scaffold React + Vite frontend with shadcn/ui (Base UI variant); configure Vite proxy to Go API; add `go:embed` for production
6. ✅ React Router setup (including placeholder protected route structure for future auth)
7. ✅ Day tabs — one tab per `DayPlan`, named by date
8. ✅ Drag-and-drop ring plan editor with real-time timing recalculation (@dnd-kit)
   - Reorder within a ring
   - Move between rings
   - Move to/from Unassigned holding area
   - DragOverlay follows cursor
9. ✅ Clash highlighting — real-time after every drop, warnings not hard blocks
10. ✅ Unassigned holding area — passive drag-in/drag-out column, no auto-placement

## Phase 3 — Features ✅

11. ✅ Lunch break — configurable duration (min 30 min) set at show setup and adjustable in the settings drawer; inserted per ring at the class boundary closest to 13:00 (only if a boundary falls between 11:00–13:00, otherwise skipped); walk time for first class after lunch is waived; recalculates on drag; not written to XLSX export. Per-ring override: dismiss via × on the lunch break card (undo toast, 5 s) or toggle "Include lunch break" in the ring edit dialog.
12. ✅ Add ring / edit judge — "Add ring" button appends a new empty ring and opens the edit dialog; pencil icon on each ring card opens the dialog to edit name, judge, start time, and lunch break toggle.

## Phase 4 — Future (not v2)

- Go middleware scaffolding for auth (structure `/app/*` routes for future gating)
- Supabase integration (user accounts, saved show plans, show history)
- Stripe subscription gating
- TanStack Query for data fetching once Supabase is in place

---

## Key decisions made

- **Optimizer removed** — the v1 scheduling optimizer is retained in `schedule/scheduler.go` but not wired to any endpoint. v2 does not auto-assign classes to rings.
- **XLSX round-trip is the sole import/export format** — PDF export removed entirely.
- **Unassigned is passive** — the app never auto-places unassigned classes; the manager drags them manually.
- **Lunch break is timing-only** — not written to the exported XLSX.
- **Type-specific run times** — Agility defaults to 90 s/dog; Jumping and Steeplechase default to 60 s/dog. All values are configurable via the Timing settings drawer.
- **Client-side timing** — timing recalculation and clash detection run in TypeScript (`src/lib/timing.ts`) after every drag so the UI feels instant. Go calculates times on initial import; the client takes over from there.
- **Stack: React + Vite + shadcn/ui (Base UI) frontend, Go pure API backend** — Go `embed` bundles the Vite build into a single binary for Fly.io deployment; React Router in place for future auth-protected routes.
- **shadcn Base UI variant** — this project uses the newer Base UI-backed shadcn components, not the classic Radix UI variant. New components must be installed with `nvm use 20 && npx shadcn add <name>` then moved from `frontend/@/` to `frontend/src/`.
