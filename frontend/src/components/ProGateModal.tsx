import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// Where beta testers get in touch to be granted access. A "mailto:" link opens
// the visitor's email app with the address filled in; the "?subject=" part
// pre-fills the subject line ("%20" is an encoded space, so this reads
// "Join the beta"). It matches the landing page's join links, so every beta
// request arrives with the same subject.
const BETA_CONTACT_URL = 'mailto:info@agilityringplanner.com?subject=Join%20the%20beta'

interface Props {
  open: boolean
  onClose: () => void
  // The upgrade_required reason from the API, shown above the beta pitch.
  message?: string | null
}

// ProGateModal is shown when a free-tier user hits a pro-gated action
// (second saved plan, over-quota edit/export, applying an auto-order). The
// `message` says what was blocked and how to get past it; the dialog's own
// copy offers the beta. Pre-launch it doubles
// as beta recruitment; when Paddle ships, the CTA becomes an upgrade button.
export default function ProGateModal({ open, onClose, message }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-sm">
        {/* The title names the way past the limit, not a paid tier: during
            the beta nothing is paid for, and the landing page never says
            "Pro". No icon: yellow belongs to the one primary action (the
            Join button below), so a yellow sparkle here would compete. */}
        <DialogHeader>
          <DialogTitle>Free for beta members</DialogTitle>
          <DialogDescription>{message ?? 'This is part of the beta.'}</DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          Auto-order and unlimited saved plans are free for beta members, with no card needed.
          Email me to join and I’ll switch them on for your account.
        </p>

        <div className="flex flex-col gap-2 mt-2">
          <Button nativeButton={false} render={<a href={BETA_CONTACT_URL}>Email me to join the beta</a>} />
          <Button variant="ghost" onClick={onClose}>
            Maybe later
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
