import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { EmailOtpType } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { safeNextPath } from '@/lib/authRedirect'
import { Button } from '@/components/ui/button'

// The landing page for links in Supabase auth emails (confirm signup, email
// change, magic link, recovery). It handles the three shapes a confirmation can
// arrive in:
//
//   1. ?token_hash=...&type=...  — the template emits the raw token; we call
//      verifyOtp here. This is the only shape that survives being opened in a
//      different browser or on a different device, because it needs nothing
//      from local storage. Prefer it in every template.
//   2. ?code=...                 — PKCE. The supabase-js client exchanges it
//      automatically (detectSessionInUrl), so we only wait for the session to
//      appear. Requires the code verifier written by the tab that started the
//      flow, so it fails if the mail is opened elsewhere.
//   3. #access_token=...         — implicit flow, also handled by the client.
//
// Errors from Supabase's /auth/v1/verify endpoint come back on this URL too,
// in either the query string or the fragment.
//
// Note this route deliberately does NOT replace the in-tab OTP conversion flow
// (ADR 0005) — it exists for links that are clicked out of band.
//
// On success it does NOT navigate into the app for conversion links. The tab
// the user came from holds their in-progress plan in React state, and it picks
// the upgraded session up on its own, so the useful thing to do here is send
// them back rather than strand them in a second, empty copy of the editor.
// Magic-link and recovery links are the exception: there the user's intent was
// to sign in *here*, so those still navigate.

const VALID_OTP_TYPES: EmailOtpType[] = [
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]

// Link types where signing in on *this* tab was the point. Everything else —
// signup/email/email_change/invite, and the PKCE and fragment shapes, which can
// only be opened in the browser that started the flow — is a confirmation of
// work happening somewhere else, so it lands on the "go back" screen.
const SIGN_IN_HERE_TYPES: EmailOtpType[] = ['magiclink', 'recovery']

const ERROR_COPY: Record<string, string> = {
  otp_expired: 'That link has expired. Request a new one and try again.',
  access_denied: 'That link is no longer valid. It may have already been used.',
  invalid_request: 'That link is incomplete. Try opening it again from your email.',
  flow_state_not_found:
    'This link has to be opened in the browser that started the sign-up. Open it there, or request a new code from the app.',
  validation_failed: 'That link is missing information we need to confirm it.',
}

function readParams(): { code: string | null; description: string | null } {
  const query = new URLSearchParams(window.location.search)
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return {
    code: query.get('error_code') ?? fragment.get('error_code') ?? query.get('error') ?? fragment.get('error'),
    description: query.get('error_description') ?? fragment.get('error_description'),
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// The client exchanges ?code / #access_token on its own during initialisation,
// so for those shapes there is nothing to call — only a session to wait for.
async function waitForSession(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const { data } = await supabase.auth.getSession()
    if (data.session && !data.session.user.is_anonymous) return data.session
    await sleep(200)
  }
  return null
}

export default function AuthCallback() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  // A token hash is single-use, so StrictMode's double effect would fail the
  // second call and show an error on an otherwise successful confirmation.
  const started = useRef(false)

  const next = safeNextPath(searchParams.get('next'))

  useEffect(() => {
    if (started.current) return
    started.current = true

    const run = async () => {
      const returned = readParams()
      if (returned.code) {
        setError(ERROR_COPY[returned.code] ?? returned.description ?? 'We could not confirm that link.')
        return
      }

      const tokenHash = searchParams.get('token_hash')
      const type = searchParams.get('type') as EmailOtpType | null

      if (tokenHash) {
        if (!type || !VALID_OTP_TYPES.includes(type)) {
          setError('That link is missing information we need to confirm it.')
          return
        }
        const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
        if (verifyError) {
          setError(ERROR_COPY[verifyError.code ?? ''] ?? 'We could not confirm that link. Request a new one and try again.')
          return
        }
      } else if (!(await waitForSession())) {
        setError(
          searchParams.has('code')
            ? ERROR_COPY.flow_state_not_found
            : 'That link is incomplete. Try opening it again from your email.',
        )
        return
      }

      // Clears the persistent "check your email" toast from the conversion flow
      // in this tab. No-op if it was never shown.
      toast.dismiss('confirm-email')

      if (type && SIGN_IN_HERE_TYPES.includes(type)) {
        toast.success('Email confirmed — you are signed in.')
        navigate(next, { replace: true })
        return
      }
      setConfirmed(true)
    }

    void run()
  }, [navigate, next, searchParams])

  return (
    <div className="max-w-screen-sm mx-auto px-6 py-16 text-center">
      {error ? (
        <>
          <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Confirmation failed</h1>
          <p className="mt-2 text-sm text-muted-foreground">{error}</p>
          {/* Full page load rather than a client navigation: it leaves the spent
              token behind in the URL and lets AuthProvider start a fresh
              anonymous session, which it skipped while this link was landing. */}
          <Button className="mt-6" onClick={() => window.location.assign(import.meta.env.BASE_URL)}>
            Back to the ring planner
          </Button>
        </>
      ) : confirmed ? (
        <>
          <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Email confirmed</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You can close this window and go back to where you were working — your work is still
            open there, and it will pick up your new account automatically.
          </p>
          {/* The original window may have been closed, or the link may have been
              opened on a different device. Either way, carrying on here has to
              stay possible — it is just not the path we push. */}
          <Button variant="outline" className="mt-6" onClick={() => navigate(next, { replace: true })}>
            Continue here instead
          </Button>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Confirming your email…</h1>
          <p className="mt-2 text-sm text-muted-foreground">This only takes a moment.</p>
        </>
      )}
    </div>
  )
}
