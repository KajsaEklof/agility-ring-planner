# ADR 0003 — React + Vite frontend, Go API backend

## Status
Accepted (supersedes initial Basecoat + vanilla JS decision)

## Context

The v2 UI requires managing a `ShowPlan` with multiple `DayPlan`s, each containing rings and an unassigned class list. Drag events must trigger timing recalculation and clash detection simultaneously across all rings. This reactive, multi-layer state is genuinely complex — vanilla JS would require rebuilding React's state model by hand and become hard to maintain as the UI grows.

Auth, user accounts, and subscription gating are planned for a future release, which requires a routing layer that supports protected routes.

The developer is experienced with Vue and is deliberately practising React in preparation for a work migration — so React is both the better technical fit and a deliberate learning goal.

## Decision

Use React + Vite for the frontend, with Go as a pure JSON API backend. In development, Vite's dev server handles the frontend and proxies API calls to Go. In production, `go:embed` compiles the Vite `dist/` folder into the Go binary — single binary, same Fly.io deployment, no extra infrastructure.

**Frontend stack:**
- React + Vite
- shadcn/ui for components
- @dnd-kit for drag-and-drop (React-native, better than SortableJS in a React tree)
- React Router (in place now so protected routes slot in cleanly when auth arrives)
- TanStack Query deferred to Phase 4 — the v2 import/export flow is client-local state after import, so plain fetch is sufficient; TanStack Query earns its keep when saved ring plans and show history (server state that must stay in sync) are added alongside Supabase
- TanStack Router not adopted — React Router covers current needs; revisit if routing complexity grows significantly

**Backend stack:**
- Go HTTP API (`/api/*` routes only)
- `excelize` for XLSX parsing and export
- `go:embed` to serve the built frontend in production

## Consequences

**Gains:**
- React's state model (useState/useReducer) is the right tool for the ShowPlan editing state
- shadcn/ui gives full component quality without the Basecoat translation layer
- React Router makes future auth-protected routes straightforward
- Deployment stays a single binary via `go:embed`
- Deliberate skill-building for the developer

**Trade-offs:**
- Build step required (`npm run build` before producing the production binary)
- Two processes in development (Vite dev server + Go API)
- React learning curve for someone coming from Vue (small — component model is directly transferable)
