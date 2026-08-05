# ADR 0005 — Anonymous account conversion via in-tab email OTP

## Status
Accepted

## Context

Every visitor gets an anonymous Supabase session on first page load (`signInAnonymously`), so the editor is usable before anyone signs up. Anonymous users can import and edit freely; `blockAnonymous` stops them saving or exporting (ADR 0004). Conversion happens through `UpgradeModal`, which calls `supabase.auth.updateUser({ email, password })` — this links an email identity to the *existing* `user_id`, so nothing the user has done is orphaned.

That link step is where the design falls down.

**The magic-link deadlock.** With Supabase "Confirm email" enabled, `updateUser()` leaves the user anonymous until the emailed link is clicked. The link opens a *different* tab — or a different device entirely. That tab fires `SIGNED_IN`, toasts, and navigates home. Meanwhile the original tab holds the modal, the `pendingCallback` that was waiting on the upgrade, and the only copy of the in-progress plan, which lives in React state with no persistence anywhere. Cross-tab session sync does not deliver `USER_UPDATED`, so the pending export never fires; and if the user opens the mail on their phone, the plan is simply gone.

Working around this with a magic link means adding draft persistence, cross-tab resumption, and a broader auth-event trigger — a lot of machinery to survive a tab switch that need not happen at all.

**Bugs found while designing this**, all pre-existing:

- `match_pending_shares` is `AFTER INSERT ON auth.users`. Anonymous users are inserted with `email = NULL`; conversion is an *UPDATE*. So every converted user silently fails to receive plans shared to their address — the trigger only ever worked for cold `signUp()` callers.
- The "Log in" link inside `UpgradeModal` reaches `signInWithPassword`, which fires `SIGNED_IN`, not `USER_UPDATED`. The pending action is silently dropped *and* `pendingCallback.current` is never cleared, leaving a stale closure that fires on some later unrelated event.
- The `cancelled` flag in `AuthProvider`'s effect is checked only *after* the await, so it suppresses the `setState` but not the network call. Under `StrictMode` this creates two anonymous users per page load.
- `AuthContext` exports a `signUp` that calls `supabase.auth.signUp`. It has zero consumers. Anyone wiring a future signup form to it would mint a new `user_id` and orphan the anonymous user's work.

**Constraints discovered during design:**

- The Supabase JWT carries `email`, `is_anonymous`, `app_metadata` and `user_metadata` — but **not** `email_confirmed_at`. Verification status is available on the client `User` object and in Postgres, but not to the Go middleware or to `auth.jwt()` in a trigger. Any rule of the form "verified users may X" must be enforced somewhere other than a JWT claim, or must inject a custom claim.
- `updateUser()` is the only auth method that accepts **no `captchaToken`** — every other one does, including `signInAnonymously` and `resend`. It is also the method that sends confirmation email. So the step that spends email quota is the one step that cannot be CAPTCHA-protected.
- Supabase's email rate limit is **project-wide**. Under mandatory verification, exhausting it is a total signup outage, not a degraded one.

## Decision

### Verification is mandatory, and it is the anonymity boundary

A user stops being `is_anonymous` only once they have proven ownership of an email address. This is deliberately *stricter* than the alternative of flipping immediately and verifying later.

It costs nothing server-side. `blockAnonymous` already gates on `is_anonymous`, so a user mid-verification is automatically still blocked from saving and exporting — **the Go layer requires no changes at all**. It also closes a share-theft hole outright: because pending share invites are claimed by email match, an unverified email would have let any visitor type `judge@club.org` and receive that person's plans with read *and* edit access via the existing RLS policies.

### Conversion uses an in-tab OTP, not a magic link

The **Change Email Address** template emits `{{ .Token }}` rather than `{{ .ConfirmationURL }}`. The user types the six-digit code into the still-open modal. `verifyOtp({ email, token, type: 'email_change' })` returns the upgraded session inline.

This is the load-bearing decision. Because the user never leaves the tab, there is no cross-tab sync, no draft-persistence layer, no phone-hop data loss — and no `pendingCallback` machinery, because the pending action can simply be awaited after `verifyOtp` returns. The `setTimeout(cb, 50)` race in `AuthProvider` goes away with it.

Note this uses the *email_change* template, which is independent of *Confirm signup*, so it does not disturb any future cold-signup flow.

### Email first, password after verification

Conversion is two writes, not one:

1. `updateUser({ email })` — sends the code, writes nothing usable to the account.
2. `verifyOtp(...)`, then `updateUser({ password })` on the now-permanent session.

Setting the password only after verification means abandoning the flow leaves a *clean* anonymous user rather than one carrying a password it cannot use. And a user who verifies but abandons before setting a password has a verified email with no password — recoverable by password reset, so not a dead end either.

Login stays password-based. Passwordless (OTP for sign-in too) was considered and rejected: email delivery is already the fragile shared dependency, and making login depend on it means an email outage locks out every existing user, not just new signups.

### Abandonment recovers from the session itself

`user.new_email` and `user.email_change_sent_at` are on the client `User` object, so a pending conversion needs **no storage of its own**. An anonymous session with `new_email` set renders a persistent "verify your email" banner; `email_change_sent_at` decides whether to offer code entry or a resend.

Recovery is same-browser only. Cross-device recovery is impossible for an anonymous user by definition, and that is accepted as the cost of an anonymous-first product.

### Logging in is a conversion path too

An anonymous user with unsaved work who signs into an existing account keeps their draft (it lives in `App.tsx` state and survives the auth change) and their pending action runs against the newly signed-in account. The pending action fires on any transition to a non-anonymous session — `SIGNED_IN` or `USER_UPDATED` — and is *always* cleared, which removes the stale-closure landmine.

This matters most on the `email_exists` branch: a returning user who forgot they had an account is told so and handed to a prefilled login, which now lands them exactly where they were going. The trade-off is that this leaks account existence to an unauthenticated visitor. Accepted: for a niche show-planning tool the enumeration value is negligible against the cost of a generic error on the most common failure path.

Note that login abandons the anonymous identity rather than merging it — only the in-memory draft moves across. This is acceptable precisely because anonymous users own no rows: `blockAnonymous` prevents them creating plans in the first place.

### Pending shares are claimed at the moment of verification

`match_pending_shares` becomes:

```sql
AFTER UPDATE ON auth.users
WHEN (NEW.email IS NOT NULL
      AND NEW.email_confirmed_at IS NOT NULL
      AND (OLD.email_confirmed_at IS NULL OR OLD.email IS DISTINCT FROM NEW.email))
```

This fixes the conversion bug, covers a later email change, and drops the INSERT variant — which has no legitimate case left, since under mandatory verification even a cold signup inserts with `email_confirmed_at` NULL. Keeping enforcement in the trigger preserves ADR 0004's position that the database, not the API layer, is the actual boundary.

### Anonymous rows have a lifecycle

`auth.users` currently only grows: every visitor, every sign-out, every dev reload, and every bot that loads `/app` mints a permanent row, since `signInAnonymously` is unauthenticated and the publishable key ships in the bundle.

A scheduled job deletes anonymous users older than ~30 days that own no rows **and** have `new_email IS NULL` — the second condition is what stops the reaper deleting someone mid-conversion. Separately, the in-flight `signInAnonymously` call is guarded (not just its `setState`), so `StrictMode` stops double-creating.

### Rate limiting is bought, not built

Custom SMTP (Resend/Postmark) is now a launch dependency, not a nice-to-have: Supabase's built-in sender is capped at a handful of emails per hour and is explicitly not for production, and mandatory verification puts it on the critical path of every signup. Supabase's email rate limit is set deliberately rather than left at its default, and `signInAnonymously` gets a CAPTCHA so sessions are not free to mint.

This does not fully close the loop — one anonymous session can still loop `updateUser` to spend quota and mail arbitrary addresses, and no CAPTCHA is available on that call. Proxying conversion through the Go API (which already validates JWTs and could rate-limit per `user_id`) is the escalation if it is ever actually abused; it is not worth the service-role key and the reimplemented email-change orchestration for a hand-picked beta cohort.

### The modal is a three-step flow

`email → code → password`, with every dead end given an exit: the code step shows the address with a "wrong address?" back link, a resend on a 60s cooldown, and inline handling of `otp_expired`, `over_email_send_rate_limit`, and an incorrect code.

Errors are keyed on `error.code`, not `error.message`. The current modal renders the raw Supabase string, which is both leaky and unhelpful; `email_exists`, `otp_expired`, `over_email_send_rate_limit` and `weak_password` are all codes this flow will hit routinely.

The dead `signUp` on `AuthContext` is deleted.

## Consequences

**Gains:**

- The user never leaves the tab, so unsaved work cannot be lost to the conversion flow — the problem that motivated the whole design simply does not arise.
- Verification as the anonymity boundary means the Go middleware and every existing gate stay correct with zero changes.
- Share theft via unverified email addresses is closed, and the long-standing bug where converted users never received shared plans is fixed.
- `pendingCallback`, the `setTimeout` race, and the cross-tab resumption problem are all deleted rather than worked around.
- Pending-conversion state is read from the session, so there is no new persistence layer and nothing to keep in sync.

**Trade-offs:**

- Email delivery becomes a hard dependency for signup. Custom SMTP is now required before launch, and an email outage blocks all new conversions.
- The conversion step cannot be CAPTCHA-protected, so a determined attacker can spend project email quota. Mitigated, not eliminated.
- The `email_exists` message discloses account existence to unauthenticated visitors.
- Conversion is two round trips and three screens rather than one form — more state to manage, and more places for a user to stall.
- Anonymous-user cleanup is a scheduled job that must stay aware of the conversion flow: any future state a half-converted user can hold must be added to the reaper's exclusion.

## To verify before implementing

Four assumptions this ADR rests on that were not confirmed against a live project:

1. `updateUser({ email })` **alone**, with no password, issues an `email_change` OTP for an anonymous user. The two-step sequencing depends on it.
2. `new_email` is populated on the client `User` object for an anonymous user mid-change. The recovery banner depends on it.
3. "Secure email change" does not demand two confirmations when there is no previous address to confirm from.
4. `verifyOtp({ type: 'email_change' })` returns a session with the same `sub` and `is_anonymous: false`. This is the assumption the entire design rests on — if the `user_id` is not preserved, nothing else here holds.
