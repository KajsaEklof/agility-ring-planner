import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { authCallbackUrl } from '@/lib/authRedirect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface Props {
  open: boolean
  onClose: () => void
  onShowLogin?: () => void
}

// UpgradeModal converts an anonymous Supabase session into a permanent account
// by calling supabase.auth.updateUser(), which links an email+password identity
// to the existing anonymous user_id — preserving all saved data in place.
//
// After a successful updateUser(), AuthProvider's onAuthStateChange listener
// detects the USER_UPDATED event and automatically fires any pending callback
// (export, save) that triggered the upgrade prompt.
//
// If the project requires email confirmation, the session is not immediately
// upgraded; AuthProvider will fire the callback once the user confirms via email
// (tab sync via localStorage events).
export default function UpgradeModal({ open, onClose, onShowLogin }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
      toast.success('Check your email to confirm your account. Once confirmed, return here and your action will complete automatically.', {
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
          <DialogTitle>Create your account</DialogTitle>
          <DialogDescription>
            Save your progress and unlock all features. Your current plan is preserved.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="upgrade-email">Email</Label>
            <Input
              id="upgrade-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="upgrade-password">Password</Label>
            <Input
              id="upgrade-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              minLength={6}
              required
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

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
