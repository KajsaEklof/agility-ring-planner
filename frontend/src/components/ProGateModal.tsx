import { Sparkles } from 'lucide-react'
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
// (second saved plan, over-quota edit/export, sharing). Pre-launch it doubles
// as beta recruitment; when Paddle ships, the CTA becomes an upgrade button.
export default function ProGateModal({ open, onClose, message }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles size={16} className="text-primary" />
            This is a Pro feature
          </DialogTitle>
          <DialogDescription>{message ?? 'This feature is part of Agility Ring Planner Pro.'}</DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          Agility Ring Planner Pro launches soon — and it's <span className="font-medium text-foreground">free while we're in beta</span>.
          Get in touch to join the beta and unlock unlimited saved plans, exports and sharing.
        </p>

        <div className="flex flex-col gap-2 mt-2">
          <Button nativeButton={false} render={<a href={BETA_CONTACT_URL}>Join the beta</a>} />
          <Button variant="ghost" onClick={onClose}>
            Maybe later
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
