import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/AuthContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// The shortest password accepted, matching the sign-up and log-in forms and
// Supabase's default minimum.
const MIN_PASSWORD_LENGTH = 6

/**
 * Turns a Supabase error from changing the password into a sentence for the
 * organiser. `code` is Supabase's machine-readable error name, e.g.
 * "same_password"; `message` is its own English text, used when the code is
 * not one we have wording for.
 */
function passwordErrorCopy(code: string | undefined, message: string): string {
  switch (code) {
    case 'same_password':
      return 'Your new password must be different from your current one.'
    case 'weak_password':
      return `That password is too weak. ${message}`
    case 'reauthentication_needed':
    case 'current_password_required':
    case 'current_password_mismatch':
      return 'Your current password is incorrect.'
    default:
      return message
  }
}

/**
 * The account page (/account-settings), for signed-in organisers only:
 * App.tsx wraps it in `ProtectedRoute requireRealAccount`, which sends
 * anonymous visitors back to the upload page.
 *
 * It shows the account's email and plan, lets the organiser change their
 * password, and sign out.
 *
 * Changing the password normally asks for the current one, so someone who
 * finds the app open on a shared computer cannot lock the owner out. The
 * exceptions are users signed in by an email link who have no usable
 * password: a "reset your password" link, or an invitation (invited accounts
 * start with no password). Both land here with `passwordSetup` (from
 * AuthContext) set, and the form asks only for the new password.
 */
export default function AccountSettings() {
  const navigate = useNavigate()
  // The React Query cache (data fetched from the server and kept in memory),
  // cleared on sign-out so the next person on this browser cannot see the
  // saved-plans list.
  const queryClient = useQueryClient()
  const { user, plan, signOut, passwordSetup, finishPasswordSetup } = useAuth()
  // True when the user signed in by a reset or invite link and has no usable
  // password to give, so the current-password field is left out.
  const settingUpPassword = passwordSetup !== null

  // Title, explanation and button wording for the password card, e.g. an
  // invited organiser sees "Set a password".
  const passwordCopy =
    passwordSetup === 'invite'
      ? {
          title: 'Set a password',
          description: 'Your account was created from an invitation and has no password yet. Choose one so you can log in again later.',
          button: 'Set password',
        }
      : passwordSetup === 'recovery'
        ? {
            title: 'Choose a new password',
            description: "You opened a reset link from your email. Choose a new password; you won't need the old one.",
            button: 'Save new password',
          }
        : {
            title: 'Change password',
            description: 'Enter your current password, then the new one twice.',
            button: 'Change password',
          }

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Plan names as organisers see them. `plan` is from the account's
  // app_metadata (see ADR 0004): 'beta', 'pro', or null for the free tier.
  const planLabel = plan === 'pro' ? 'Pro' : plan === 'beta' ? 'Beta' : 'Free'

  /**
   * Saves the new password.
   *
   * 1. Checks the two new-password fields match.
   * 2. Outside a reset, checks the current password by signing in with it.
   *    Supabase has no "check this password" call, so a sign-in is the way
   *    to test it; on success it just refreshes the same account's session.
   * 3. Sends the new password with `updateUser`. The current password goes
   *    along as `current_password`, which Supabase checks itself when the
   *    project's "require current password" setting is on.
   */
  const handleSubmit = async (e: FormEvent) => {
    // Stops the browser's default form submit, which would reload the page.
    e.preventDefault()
    setError(null)

    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.')
      return
    }
    if (!user?.email) {
      setError('Your account has no email address, so its password cannot be changed here.')
      return
    }

    setSaving(true)

    if (!settingUpPassword) {
      const { error: checkError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      })
      if (checkError) {
        setSaving(false)
        setError('Your current password is incorrect.')
        return
      }
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
      // `undefined` leaves the field out of the request after a reset or
      // invite link.
      current_password: settingUpPassword ? undefined : currentPassword,
    })

    setSaving(false)

    if (updateError) {
      setError(passwordErrorCopy(updateError.code, updateError.message))
      return
    }

    finishPasswordSetup()
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    toast.success('Password changed.')
  }

  /** Signs out, clears cached plans, and returns to the upload page. */
  const handleSignOut = async () => {
    queryClient.removeQueries({ queryKey: ['plans'] })
    await signOut()
    navigate('/')
  }

  return (
    <div className="max-w-screen-sm mx-auto px-6 py-3 flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold tracking-[-0.02em]">Account settings</h1>

      <Card>
        <CardHeader>
          <CardTitle>Account</CardTitle>
        </CardHeader>
        <CardContent>
          {/* A description list: each <dt> is a label and the <dd> after it
              its value, which screen readers read as pairs. */}
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3">
            <dt className="text-muted-foreground">Email</dt>
            <dd className="font-bold break-all">{user?.email}</dd>
            <dt className="text-muted-foreground">Plan</dt>
            <dd>
              <Badge variant="outline" className="uppercase tracking-wider">{planLabel}</Badge>
            </dd>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{passwordCopy.title}</CardTitle>
          <CardDescription>{passwordCopy.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {/* Password managers fill and save passwords by the form's email
                field; a hidden, read-only one tells them which account this
                password belongs to. */}
            <input type="email" autoComplete="username" value={user?.email ?? ''} readOnly hidden />

            {!settingUpPassword && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-password">New password</Label>
              {/* "new-password" lets password managers suggest a strong one. */}
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={MIN_PASSWORD_LENGTH}
                aria-describedby="new-password-hint"
                required
              />
              <p id="new-password-hint" className="text-xs text-muted-foreground">
                At least {MIN_PASSWORD_LENGTH} characters.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={MIN_PASSWORD_LENGTH}
                required
              />
            </div>

            {/* role="alert" makes screen readers announce the error as soon
                as it appears. */}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

            <Button type="submit" disabled={saving} className="self-start">
              {saving ? 'Saving…' : passwordCopy.button}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Log out</CardTitle>
          <CardDescription>Log out of this browser. Your saved plans stay in your account.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={handleSignOut}>
            <LogOut aria-hidden="true" />
            Log out
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
