import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { authCallbackUrl } from '@/lib/authRedirect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import ErrorMessage from './ErrorMessage'

// The action that sent the visitor to this dialog, e.g. 'export' when they
// pressed Export on the board without an account. `undefined` means they asked
// for an account themselves (the "Create account" buttons). A TypeScript union
// of string literals like this one only allows exactly these values.
export type AccountReason = 'save' | 'export'

// The words the dialog uses for each reason, kept together so the title, the
// explanation and the "check your email" note always describe the same action.
// `Record<K, V>` is a TypeScript object type whose keys are K and values are V.
const COPY: Record<AccountReason | 'none', { title: string; description: string; afterConfirm: string }> = {
  export: {
    title: 'Create a free account to export',
    description:
      'Export downloads your plan in the same XLSX format Agility Plaza gave you, ready to upload back. ' +
      'Your board stays exactly as it is, and the download starts once your account is set up.',
    afterConfirm: 'Once confirmed, come back to this tab and your export will start.',
  },
  save: {
    title: 'Create a free account to save',
    description:
      'Saving keeps this plan in your account so you can come back to it and export it later. ' +
      'A free account holds one saved plan. Your board stays exactly as it is.',
    afterConfirm: 'Once confirmed, come back to this tab and your plan will be saved.',
  },
  none: {
    title: 'Create a free account',
    description:
      'A free account keeps one saved plan and lets you export it back to Agility Plaza. ' +
      "Whatever you're working on stays as it is.",
    afterConfirm: "Once confirmed, come back to this tab and you'll be signed in.",
  },
}

interface Props {
  open: boolean
  onClose: () => void
  onShowLogin?: () => void
  // Why the dialog opened, e.g. 'export'; picks the copy from COPY above.
  reason?: AccountReason
}

// UpgradeModal converts an anonymous Supabase session into a permanent account
// by calling supabase.auth.updateUser(), which links an email+password identity
// to the existing anonymous user_id — preserving all saved data in place.
//
// The dialog leads with the action the visitor was trying to take (export or
// save) and says the account is free, because it interrupts that action: the
// visitor needs to know why they are being asked, what it costs, and that their
// board is safe, before they will hand over an email address.
//
// After a successful updateUser(), AuthProvider's onAuthStateChange listener
// detects the USER_UPDATED event and automatically fires any pending callback
// (export, save) that triggered the upgrade prompt.
//
// If the project requires email confirmation, the session is not immediately
// upgraded; AuthProvider will fire the callback once the user confirms via email
// (tab sync via localStorage events).
export default function UpgradeModal({ open, onClose, onShowLogin, reason }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // `??` ("nullish coalescing") falls back to the right-hand value when the
  // left is null or undefined: no reason means the general 'none' copy.
  const copy = COPY[reason ?? 'none']

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    // emailRedirectTo sends the confirmation link to /app/auth/callback instead
    // of the project Site URL, so the link lands somewhere that knows how to
    // finish the exchange. It must also be in the Supabase redirect allow-list.
    const { data, error } = await supabase.auth.updateUser(
      { email, password },
      { emailRedirectTo: authCallbackUrl() },
    )

    setLoading(false)

    if (error) {
      setError(error.message)
      return
    }

    // Check if the account is immediately confirmed (email confirmation disabled)
    // or pending confirmation. Either way, onAuthStateChange in AuthProvider will
    // fire the pending callback at the right moment.
    if (data.user?.email_confirmed_at) {
      // Immediate upgrade — AuthProvider fires the callback via USER_UPDATED event.
      // Modal stays open briefly; AuthProvider closes it via setUpgradeModalOpen(false).
    } else {
      // Email confirmation required — close the modal and let the user know.
      // The toast persists (duration: Infinity) because it describes a state the
      // user is still waiting on; AuthProvider dismisses it by id once the
      // confirmation redirect lands. The stable id also means a second submit
      // updates this toast rather than stacking another permanent one.
      onClose()
      toast.success(`Check your email and click the link to confirm your account. ${copy.afterConfirm}`, {
        id: 'confirm-email',
        duration: Infinity,
        closeButton: true,
      })
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="upgrade-email">Email</Label>
            {/* autoComplete tells the browser and password managers what this
                field is, so they can offer the visitor's saved email. */}
            <Input
              id="upgrade-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="upgrade-password">Choose a password</Label>
            {/* No placeholder: a row of dots looks like a password is already
                filled in. The rule (at least 6 characters, matching minLength)
                sits under the field instead, before the visitor submits.
                aria-describedby makes screen readers read that rule with the
                field. "new-password" lets password managers suggest one. */}
            <Input
              id="upgrade-password"
              type="password"
              autoComplete="new-password"
              aria-describedby="upgrade-password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
            <p id="upgrade-password-hint" className="text-xs text-muted-foreground">
              At least 6 characters.
            </p>
          </div>

          {error && <ErrorMessage>{error}</ErrorMessage>}

          <Button type="submit" disabled={loading}>
            {loading ? 'Creating account…' : 'Create account'}
          </Button>

          {onShowLogin && (
            <p className="text-xs text-center text-muted-foreground">
              Already have an account?{' '}
              <button type="button" onClick={onShowLogin} className="underline underline-offset-2">
                Log in
              </button>
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}
