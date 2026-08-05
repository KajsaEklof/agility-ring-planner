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
