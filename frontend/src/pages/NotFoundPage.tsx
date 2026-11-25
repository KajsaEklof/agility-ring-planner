import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useCurrentPlan } from '@/lib/PlanContext'

/**
 * Shown for any address inside the app that no page answers to, e.g. a
 * mistyped `/app/acount` or an old bookmark. Without it the router would
 * render nothing and leave a blank page with no way on.
 *
 * It names the address that was asked for, so the visitor can spot a typo,
 * and offers the one obvious way back: to the board if a plan is open in this
 * tab (see PlanContext.tsx), otherwise to the import page. That button is the
 * page's single primary (yellow) action; Help is a plain link beside it.
 */
export default function NotFoundPage() {
  // `pathname` is the address after the app's "/app" prefix, e.g. "/acount".
  const { pathname } = useLocation()
  const { plan } = useCurrentPlan()

  return (
    <div className="mx-auto max-w-screen-sm px-6 py-8">
      <h1 className="text-3xl font-extrabold tracking-[-0.02em]">There's no page here</h1>
      <p className="mt-3 text-muted-foreground">
        Nothing in Agility Ring Planner lives at{' '}
        {/* break-all lets a long mistyped address wrap instead of widening
            the page on a phone. */}
        <code className="font-mono text-sm break-all text-foreground">/app{pathname}</code>. The link may be
        mistyped or out of date.
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        {/* `render` swaps the Button's own <button> for a router <Link>, so it
            looks like a button but navigates like a link. */}
        <Button
          nativeButton={false}
          render={<Link to={plan ? '/plan' : '/'}>{plan ? 'Back to your plan' : 'Import a ring plan'}</Link>}
        />
        <Link to="/help" className="text-sm font-medium underline underline-offset-4">
          Help and contact
        </Link>
      </div>
    </div>
  )
}
