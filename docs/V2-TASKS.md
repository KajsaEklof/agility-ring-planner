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

## Phase 4 — Auth + Saved Plans ✅

### 4a — Supabase client + auth context (frontend)

13. ✅ Install `@supabase/supabase-js`; `src/lib/supabase.ts` initialises the client from `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`
14. ✅ `AuthProvider` (`src/lib/AuthContext.tsx`) — React context wrapping the app; exposes `session`, `user`, `signIn`, `signUp`, `signOut`; subscribes to `onAuthStateChange`
15. ✅ Auth page (`/login`) — sign-in / sign-up tabs with email + password; redirects to `/` on success

### 4b — Protected routes (frontend)

16. ✅ `ProtectedRoute` reads from `AuthProvider`; unauthenticated users are redirected to `/login`; gates `/`, `/plan`, and `/plans`

### 4c — Go middleware (backend)

17. ✅ `auth.go` — JWT validation middleware reads `Authorization: Bearer <token>`, verifies against `SUPABASE_JWT_SECRET`, injects user ID + raw token into request context
18. ✅ Middleware applied to the `/api/plans` route group; `/api/import` and `/api/export` remain public

### 4d — Plan persistence endpoints (backend)

19. ✅ `POST /api/plans` — save a `ShowPlan` to `show_plans` via Supabase PostgREST (forwarding the user's JWT so RLS applies); returns the new plan `id`
20. ✅ `GET /api/plans` — list plans visible to the authenticated user (RLS-scoped)
21. ✅ `GET /api/plans/{id}` — load a single plan
22. ✅ `PATCH /api/plans/{id}` — update an existing saved plan (added beyond original spec so "Save" works on a plan already saved)
23. ✅ `DELETE /api/plans/{id}` — delete a plan (owner only; RLS enforces this)

### 4e — Save / load UI (frontend)

24. ✅ TanStack Query installed; `QueryClientProvider` wraps the app in `main.tsx`
25. ✅ "Save plan" button in the `PlanPage` toolbar — `POST` on first save, `PATCH` thereafter; success/error toast
26. ✅ Plan library page (`/plans`) — lists saved plans via `GET /api/plans`; open and delete actions (rename deferred — not yet implemented)
27. ✅ Opening a plan from the library replaces the in-memory `ShowPlan` and navigates to `/plan`

**Note:** plan data flows through Go → Supabase PostgREST (using the user's JWT) rather than a direct Postgres connection, so the existing RLS policies are the actual access-control layer — Go does not duplicate ownership checks.

## Phase 5 — Beta access + plan gating (ADR 0004)

Free tier: unlimited import + clash validation, **one** concurrent saved plan, export of that plan only. Pro/beta: unlimited plans + sharing. Entitlement lives in Supabase `app_metadata.plan` (`beta` / `pro`; absent = free), granted manually during the beta, written by Paddle webhooks later.

### 5a — Export by plan ID (load-bearing refactor — do first)

28. ✅ Replace stateless `POST /api/export` with `POST /api/plans/{id}/export` — reads `plan_data` from `show_plans` via PostgREST (RLS-scoped) and exports that; stateless `handleExport` removed
29. ✅ `PlanPage.tsx` — Export button saves first via shared `persistPlan` (POST/PATCH), then calls the new endpoint; anonymous funnel unchanged (`blockAnonymous` still stops export)

### 5b — Go enforcement

30. ✅ Extend `supabaseClaims` in `auth.go` with `app_metadata.plan`; `userPlan` / `hasProPlan` helpers plus `requireProPlan(reason)` middleware alongside `blockAnonymous`, returning the structured `upgrade_required` error
31. ✅ Saved-plan count check in `handleCreatePlan` — free user with ≥ 1 existing plan → `upgrade_required` (`checkFreeQuota` in `plans.go`; counts owned plans only, shared-with plans don't consume quota)
32. ✅ Over-quota rule on gated handlers: free users over quota can GET and DELETE always; PATCH / export blocked until ≤ 1 plan (limit 2 in `checkFreeQuota`)
33. Apply `requireProPlan` to the share endpoints (middleware ready; blocked on share endpoints being built — see Future)

### 5c — Database enforcement (closes the direct-PostgREST bypass)

34. ✅ Migration `20260707100000_plan_gating.sql`: `BEFORE INSERT` trigger on `show_plans` — reject when `auth.jwt() -> 'app_metadata' ->> 'plan'` is not `beta`/`pro` and the user already owns a row; admin/service-role requests exempt
35. ✅ Same migration: `BEFORE INSERT` trigger on `plan_shares` — reject when the claim is not `beta`/`pro`

### 5d — Frontend gate UX

36. ✅ Read `session.user.app_metadata.plan` in `AuthContext`; exposes `plan` and `isPro` plus a `showProGate(message?)` helper
37. ✅ Gate dialog (`ProGateModal.tsx`) on `upgrade_required` responses — "Pro launches soon, free while in beta" copy with "Join the beta" CTA (becomes "Upgrade" at Paddle launch); wired into save/export in `PlanPage.tsx`
38. ✅ BETA badge in the nav for beta users

### 5e — Beta operations (no code)

39. ✅ SQL snippet ready for granting access: `update auth.users set raw_app_meta_data = raw_app_meta_data || '{"plan":"beta"}' where email = '…'` — tester must sign out/in afterwards for the claim to land
40. Decide the "message me" contact channel before the Facebook group post — `ProGateModal.tsx` currently uses a `mailto:` placeholder (see `BETA_CONTACT_URL` TODO)

## Phase 6 — Future

- Persist the current plan across page reloads — `PlanProvider` (`src/lib/PlanContext.tsx`) holds the in-progress plan in React state only, so a full refresh loses unsaved work; persist `plan` + `savedPlanId` to `sessionStorage` inside the provider (navigation within the app is already safe — the "Current Plan" nav link covers that)
- Plan sharing UI (invite by email → `plan_shares` table; pro-gated per ADR 0004)
- Paddle subscription gating — webhook writes the same `app_metadata.plan` claim; gate dialog CTA switches to checkout; founder offer for beta users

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
- **Plan gating is permanent infrastructure, beta is just the first plan value** — entitlement in `app_metadata.plan` (never `user_metadata`, which is user-editable), enforced in Go for UX and in Postgres triggers for real; export goes through saved plans so the quota binds. See ADR 0004.
