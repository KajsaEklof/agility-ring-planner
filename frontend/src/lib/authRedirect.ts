// Everything about the URL that Supabase confirmation emails land on.
//
// The app is mounted under a basename (`/app`), so there are two spellings of
// the same location: the router path (`/auth/callback`) and the absolute URL
// handed to Supabase (`https://host/app/auth/callback`). Keep both here so the
// email link, the route, and the anonymous-bootstrap guard cannot drift apart.

// Router path — relative to the BrowserRouter basename.
export const AUTH_CALLBACK_PATH = '/auth/callback'

// Absolute URL for `emailRedirectTo` / `redirect_to`. This exact origin+path
// must be listed in Supabase → Authentication → URL Configuration → Redirect
// URLs, or Supabase silently falls back to the project's Site URL.
export function authCallbackUrl(next?: string): string {
  // BASE_URL is Vite's `base` ('/app/'), so this stays correct in dev and prod.
  const url = new URL(`${import.meta.env.BASE_URL}auth/callback`, window.location.origin)
  if (next) url.searchParams.set('next', next)
  return url.toString()
}

export function isAuthCallbackPath(): boolean {
  return window.location.pathname.replace(/\/+$/, '').endsWith(AUTH_CALLBACK_PATH)
}

// True when the current URL carries auth material from Supabase — a token hash
// to verify, a PKCE code being exchanged, tokens in the fragment, or an error
// from the verify endpoint. Used to keep the anonymous-session bootstrap out of
// the way while a confirmation is being processed.
export function hasAuthRedirectParams(): boolean {
  const query = new URLSearchParams(window.location.search)
  if (query.has('token_hash') || query.has('code') || query.has('error') || query.has('error_code')) {
    return true
  }
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return fragment.has('access_token') || fragment.has('error') || fragment.has('error_description')
}

// Only in-app paths are accepted as `next`, so a crafted confirmation link
// cannot bounce the user off-site after a successful sign-in.
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/'
  return next
}

// What the address bar said when the app first loaded, captured once.
//
// Why: Supabase's default email links use the "implicit flow" and land as
// /app/#access_token=…&type=invite (the part after "#" is the fragment). The
// Supabase client reads those tokens, wipes the fragment (leaving a bare "#"),
// and only then announces the sign-in. Anything that checks the address bar
// at that point finds nothing. Module code like these lines runs
// synchronously while the app's code is first loaded, before the client gets
// that far, so these copies still hold the original values.
const initialQuery = new URLSearchParams(window.location.search)
const initialFragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))

/**
 * The type of the email link this page was opened from, e.g. 'invite' or
 * 'recovery', or null for a page not opened from such a link. Checks the
 * query string first (the ?token_hash=…&type=… shape), then the fragment
 * captured at load (the #access_token=…&type=… shape).
 */
export function emailLinkType(searchParams: URLSearchParams): string | null {
  return searchParams.get('type') ?? initialFragment.get('type')
}

/**
 * True if the app was loaded from an email link carrying a session: tokens in
 * the fragment (implicit flow) or a ?code= (PKCE flow). Used to tell a
 * sign-in that came from an email link apart from a normal password sign-in.
 */
export function landedWithSession(): boolean {
  return initialFragment.has('access_token') || initialQuery.has('code')
}

/**
 * The error Supabase sent back when an email link failed, or null if there
 * was none. Example for a link clicked twice:
 * { code: 'otp_expired', description: 'Email link is invalid or has expired' }.
 */
export function landingLinkError(): { code: string; description: string } | null {
  const code =
    initialQuery.get('error_code') ?? initialFragment.get('error_code') ??
    initialQuery.get('error') ?? initialFragment.get('error')
  if (!code) return null
  const description =
    initialQuery.get('error_description') ?? initialFragment.get('error_description') ?? 'That link did not work.'
  return { code, description }
}
