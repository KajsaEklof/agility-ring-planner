import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { authCallbackUrl } from '@/lib/authRedirect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import ErrorMessage from './ErrorMessage'

/**
 * Which form the dialog shows:
 * - 'login': email and password, to sign in.
 * - 'forgot': email only, to be sent a "reset your password" link.
 * - 'sent': the confirmation shown after a reset link has been requested.
 */
export type LoginMode = 'login' | 'forgot' | 'sent'

/**
 * What the dialog's owner (AuthProvider) passes in.
 * - `open`: whether the dialog is showing.
 * - `initialMode`: which form to show each time it opens, e.g. 'forgot' when
 *   opened from an expired reset link. Defaults to 'login'.
 * - `onClose`: called when the dialog should close (Escape, outside click,
 *   or after a successful sign-in).
 * - `onShowSignUp`: if given, shows a "Create account" link that calls it.
 */
interface Props {
  open: boolean
  initialMode?: LoginMode
  onClose: () => void
  onShowSignUp?: () => void
}

/**
 * The log-in dialog, which also holds the "Forgot password?" flow.
 *
 * Forgot password asks Supabase (our hosted login and database service) to
 * email a one-time reset link. The link opens /auth/callback, which signs the
 * user in on that tab and sends them to the account page to choose a new
 * password (see AuthCallback.tsx and AccountSettings.tsx).
 */
export default function LoginModal({ open, initialMode = 'login', onClose, onShowSignUp }: Props) {
  const [mode, setMode] = useState<LoginMode>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Each time the dialog opens, start on the form the caller asked for, with
  // no error left over from last time. The email is kept, so switching
  // between the forms does not make the user type it twice.
  //
  // This is React's "adjust state when a prop changes" pattern: remember the
  // last `open` value seen, and when it differs, update state during render.
  // React then re-renders straight away, before drawing anything, which avoids
  // the extra flash an effect (useEffect) would cause.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setMode(initialMode)
      setError(null)
    }
  }

  /** Signs in with email and password; closes the dialog on success. */
  const handleLogin = async (e: FormEvent) => {
    // Stops the browser's default form submit, which would reload the page.
    e.preventDefault()
    setError(null)
    setLoading(true)

    const { error } = await supabase.auth.signInWithPassword({ email, password })

    setLoading(false)

    if (error) {
      setError(error.message)
      return
    }

    toast.success('Signed in!')
    onClose()
  }

  /**
   * Requests a password reset email for the typed address.
   *
   * `redirectTo` is where the link in the email lands: /app/auth/callback,
   * with ?next=/account-settings so the user goes on to choose a new password.
   * It must be listed in Supabase's allowed redirect URLs.
   *
   * Supabase reports success whether or not an account exists for the
   * address, and the dialog shows the same message either way, so the form
   * cannot be used to find out who has an account. The errors it does report
   * are things like rate limits ("email rate limit exceeded").
   */
  const handleForgot = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authCallbackUrl('/account-settings'),
    })

    setLoading(false)

    if (error) {
      setError(error.message)
      return
    }
    setMode('sent')
  }

  /** Switches form and clears any error that belonged to the old one. */
  const switchMode = (next: LoginMode) => {
    setError(null)
    setMode(next)
  }

  // The title and line under it for each form.
  const heading: Record<LoginMode, { title: string; description: string }> = {
    login: { title: 'Log in', description: 'Log in to access your saved ring plans.' },
    forgot: {
      title: 'Reset your password',
      description: "Enter your account's email address and we'll send you a link to choose a new password.",
    },
    sent: {
      title: 'Check your email',
      description: `If an account exists for ${email}, we've sent it a link to reset your password. The link works once.`,
    },
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{heading[mode].title}</DialogTitle>
          <DialogDescription>{heading[mode].description}</DialogDescription>
        </DialogHeader>

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="flex flex-col gap-4 mt-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-email">Email</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="login-password">Password</Label>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs text-muted-foreground underline underline-offset-2"
                >
                  Forgot password?
                </button>
              </div>
              <Input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                // No placeholder: a row of dots looks like a password is
                // already filled in. "current-password" lets password managers
                // fill the saved one.
                autoComplete="current-password"
                minLength={6}
                required
              />
            </div>

            {error && <ErrorMessage>{error}</ErrorMessage>}

            <Button type="submit" disabled={loading}>
              {loading ? 'Logging in…' : 'Log in'}
            </Button>

            {onShowSignUp && (
              <p className="text-xs text-center text-muted-foreground">
                Don't have an account?{' '}
                <button type="button" onClick={onShowSignUp} className="underline underline-offset-2">
                  Create account
                </button>
              </p>
            )}
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgot} className="flex flex-col gap-4 mt-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="forgot-email">Email</Label>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>

            {error && <ErrorMessage>{error}</ErrorMessage>}

            <Button type="submit" disabled={loading}>
              {loading ? 'Sending…' : 'Send reset link'}
            </Button>

            <p className="text-xs text-center text-muted-foreground">
              <button type="button" onClick={() => switchMode('login')} className="underline underline-offset-2">
                Back to log in
              </button>
            </p>
          </form>
        )}

        {mode === 'sent' && (
          <div className="flex flex-col gap-4 mt-2">
            <Button onClick={onClose}>Done</Button>
            <p className="text-xs text-center text-muted-foreground">
              No email after a few minutes? Check your spam folder, or{' '}
              <button type="button" onClick={() => switchMode('forgot')} className="underline underline-offset-2">
                send another link
              </button>
              .
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
