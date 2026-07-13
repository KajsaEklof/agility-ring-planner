# ADR 0004 — Plan gating via Supabase app_metadata, dual-layer enforcement

## Status
Accepted

## Context

Beta users need controlled access to the app before the Paddle payment integration exists, without giving every signup unrestricted access to features intended for a future paywall. Wiring up Paddle just to onboard a hand-picked beta cohort is not worth the effort, but an ad-hoc beta mechanism that gets thrown away when payments arrive is wasted work.

The gating system therefore has to be the *permanent* one: beta is simply the first plan value that passes it. When Paddle ships, only the writer of the entitlement changes — the gates themselves do not.

Constraints discovered during design:

- The existing `/api/export` endpoint is stateless (accepts `ShowPlan` JSON in the request body). Any saved-plan quota would gate nothing, because a free user could import → edit → export indefinitely without ever saving.
- The Go API is not the only door to the database. The Supabase anon key ships in the frontend bundle, and RLS grants authenticated users unrestricted INSERT on `show_plans` and `plan_shares`, so quota checks that live only in Go can be bypassed via direct PostgREST requests.

## Decision

### Entitlement source

The user's plan is stored in Supabase **`app_metadata`** as `{ "plan": "beta" }` (later also `"pro"`). Absence of the claim means free tier.

- `app_metadata` is only writable server-side (admin API / SQL), unlike `user_metadata`, which users can edit themselves — a plan flag in `user_metadata` would be self-service pro access.
- The claim is embedded in every JWT, so the Go middleware reads it the same way it already reads `is_anonymous`; the frontend gets it for free in the session object; Postgres reads it via `auth.jwt() -> 'app_metadata' ->> 'plan'`.
- Known trade-off: claims are stale until token refresh (≤ 1 hour). A freshly-flagged beta user must sign out/in before beta features light up; revoking access takes up to an hour to bite. Acceptable for a hand-picked cohort.

Beta grants are manual (SQL in the Supabase SQL editor or admin API call) after a tester contacts the developer personally. No invite-code machinery, no cohort cap — the contact friction is the filter, and every gate in the product doubles as a recruitment prompt.

### Free / Pro split

| Capability | Free | Pro / Beta |
|---|---|---|
| Import + clash validation | Unlimited | Unlimited |
| Saved plans | **1 concurrent** (delete-and-replace allowed) | Unlimited |
| Export | The one saved plan only | Any saved plan |
| Sharing | — | ✓ |

The saved-plan limit is **concurrent, not lifetime** — a free user can delete last season's plan and save a new one. Ring plans are per-show and time-bound, so this rarely bites; "keep everything forever" is the pro feature.

**Over-quota state** (e.g. a beta user with 8 plans who doesn't subscribe when the paywall arrives): view and delete always work; save, edit, export, and share are blocked until the user is back within quota or upgrades. Data is never held hostage. No per-row grandfathering state.

### Export must go through a saved plan

`POST /api/export` (stateless, JSON body) is replaced by `POST /api/plans/{id}/export`, which reads `plan_data` from `show_plans`. Without this the quota is decorative. Side benefit: the exported file and the saved plan can never drift apart. The frontend Export button saves first, then exports. The anonymous funnel is unchanged: import and editor play are free, `blockAnonymous` stops export.

### Dual-layer enforcement

Every gated boundary is enforced twice:

1. **Go** — a `requirePlan(...)` middleware alongside `blockAnonymous`, plus a saved-plan count check in the create-plan handler, both returning the existing structured `upgrade_required` error. This layer exists for friendly UX.
2. **Postgres** — `BEFORE INSERT` triggers: on `show_plans`, reject when the JWT carries no `beta`/`pro` claim and the user already owns a row; on `plan_shares`, reject whenever there is no `beta`/`pro` claim. This layer is the actual enforcement and closes the direct-PostgREST bypass.

### Pre-Paddle gate UX

Pro features stay visible to free users. Hitting a gate opens a dialog: "This is a Pro feature. Pro launches soon — but it's free during the beta. Message me to join." Beta users see a BETA badge in the nav. At Paddle launch the dialog CTA becomes "Upgrade" and beta users receive a founder offer.

## Consequences

**Gains:**
- No throwaway beta machinery — Paddle later writes the same claim via webhook; gates, triggers, and UX are already in place.
- The paywall boundary is enforced where the data lives, not just in the API layer.
- Every gate free users hit is a beta recruitment funnel during the beta, and a checkout funnel after.
- Manual granting builds direct relationships with the first cohort of show managers.

**Trade-offs:**
- Claim staleness: entitlement changes take effect on next token refresh, not instantly.
- Export requires saving first — a small flow change in `PlanPage.tsx` ("Save & Export" semantics).
- Plan-quota logic lives in two places (Go + trigger) that must agree; the trigger is the source of truth if they ever diverge.
