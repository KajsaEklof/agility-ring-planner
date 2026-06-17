# Ring Planner v2 — Task Order

## Phase 1 — Parser + Export (highest value, build first)

1. Add `excelize` as the Go XLSX parsing/writing library
2. Redesign the data model: `ShowPlan` → `[]DayPlan` → `[]Ring` → `[]Class`
   - `Class` gains: Agility Plaza ID, Heights annotation (for Anysize)
   - `DayPlan` gains: date label, unassigned class list
   - `ShowPlan` gains: show identifier (from Overview tab), raw Overview tab bytes (pass-through)
3. `/api/import` endpoint — parse uploaded XLSX → return `ShowPlan` as JSON
4. `/api/export` endpoint — accept edited `ShowPlan` JSON → write XLSX
   - Auto-recalculate `Runs` count per ring from sum of entries
   - Preserve Overview tab unchanged
   - Preserve Heights annotation rows in position relative to Anysize classes
   - Lunch Break does not appear in export

## Phase 2 — UI rewrite

5. Scaffold React + Vite frontend with shadcn/ui; configure Vite proxy to Go API; add `go:embed` for production
6. React Router setup (including placeholder protected route structure for future auth)
7. Day tabs — one tab per `DayPlan`, named by date
8. Drag-and-drop ring plan editor with real-time timing recalculation (@dnd-kit)
9. Clash highlighting — real-time, warnings not hard blocks
10. Unassigned holding area — passive drag-out column, no auto-placement

## Phase 3 — Features

11. Lunch break — configurable parameter (30 or 60 min) set at show setup; inserted at the class boundary closest to 13:00 per ring; recalculates on drag
12. Add ring / edit judge — UI action to add a new empty ring or edit an existing ring's judge and start time

## Phase 4 — Future (not v2)

- Go middleware scaffolding for auth (structure `/app/*` routes for future gating)
- Supabase integration (user accounts, saved show plans)
- Stripe subscription gating

---

## Key decisions made

- **Optimizer removed** — the v1 scheduling optimizer is retained in `schedule/scheduler.go` but not wired to any endpoint. v2 does not auto-assign classes to rings.
- **XLSX round-trip is the sole import/export format** — PDF export removed entirely.
- **Unassigned is passive** — the app never auto-places unassigned classes; the manager drags them manually.
- **Lunch break is timing-only** — not written to the exported XLSX.
- **Stack: React + Vite + shadcn/ui frontend, Go pure API backend** — Go `embed` bundles the Vite build into a single binary for Fly.io deployment; React Router in place for future auth-protected routes.
