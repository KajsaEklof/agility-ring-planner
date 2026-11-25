import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '@/lib/AuthContext'
import { useCurrentPlan } from '@/lib/PlanContext'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useQueryClient } from '@tanstack/react-query'
import { CircleUserRound, LogOut, MessageCircleQuestionMark } from 'lucide-react'
import ThemeSwitch from './ThemeSwitch'
import Wordmark from './Wordmark'

/**
 * Classes for one link in the title strip, as on the landing page: Atkinson
 * 700 in ink, underlined in red pen on hover, and underlined in ink while it
 * is the page you are on.
 *
 * `isActive` comes from React Router's `NavLink`, which is true when the
 * link's address matches the current page, e.g. true for "Saved Plans" while
 * on /plans.
 */
const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'inline-flex items-center gap-1.5 rounded-sm py-1.5 text-[0.95rem] font-bold text-foreground',
    'decoration-[3px] underline-offset-[0.4em]',
    isActive ? 'underline decoration-foreground' : 'no-underline hover:underline hover:decoration-clash',
  )

/**
 * The navigation bar on every page except the plan board (which draws its own
 * toolbar, see `PlanToolbar` in PlanPage.tsx). It is the landing page's title
 * strip: a panel across the top of the sheet, closed by a 3px ink rule, with
 * the wordmark on the left, the app's pages beside it, and the account
 * actions and the dark mode switch on the right. A signed-in organiser also
 * gets an "Account" link to /account-settings (email, plan, change password).
 *
 * The account actions keep the One Zone Rule: no yellow up here, because the
 * page below always has its own primary action. "Create account" is the
 * ink-outlined button and "Log in" a quiet ghost button beside it.
 */
export default function NavBar() {
  const navigate = useNavigate()
  const { user, plan, signOut, requireAccount, showLogin } = useAuth()
  const { plan: currentPlan } = useCurrentPlan()
  const queryClient = useQueryClient()
  // `?.` reads `is_anonymous` only if `user` exists; `?? true` treats "no user
  // yet" as anonymous.
  const isAnon = user?.is_anonymous ?? true

  return (
    <header className="sticky top-0 z-20 border-b-[3px] border-foreground bg-card">
      <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <div className="flex items-center gap-2">
          <Wordmark />
          {plan === 'beta' && (
            <Badge variant="outline" className="uppercase tracking-wider">Beta</Badge>
          )}
        </div>

        <nav aria-label="Main">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <li>
              <NavLink to="/plans" className={linkClass}>Saved Plans</NavLink>
            </li>
            <li>
              {/* `end` makes this match only the exact address "/", not every
                  page under it. */}
              <NavLink to="/" end className={linkClass}>Import New</NavLink>
            </li>
            {currentPlan && (
              <li>
                <Link to="/plan" className={linkClass({ isActive: false })}>Current Plan</Link>
              </li>
            )}
            <li>
              <NavLink to="/help" className={linkClass}>
                <MessageCircleQuestionMark aria-hidden="true" className="size-4" strokeWidth={2.4} />
                Help
              </NavLink>
            </li>
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {isAnon ? (
            <>
              <Button variant="ghost" onClick={() => showLogin()}>
                Log in
              </Button>
              {/* `requireAccount` opens the create-account dialog; the empty
                  function is the action to run afterwards (none here). */}
              <Button variant="outline" onClick={() => requireAccount(() => {})}>
                Create account
              </Button>
            </>
          ) : (
            <>
              {/* Only signed-in organisers have an account page; anonymous
                  visitors would be sent straight back from it. */}
              <NavLink to="/account-settings" className={(s) => cn(linkClass(s), 'mr-2')}>
                <CircleUserRound aria-hidden="true" className="size-4" strokeWidth={2.4} />
                Account
              </NavLink>
              <Button
                variant="outline"
                onClick={() => {
                  // Clear the cached list of saved plans so the next person on
                  // this browser cannot see them.
                  queryClient.removeQueries({ queryKey: ['plans'] })
                  signOut()
                  navigate('/')
                }}
              >
                <LogOut aria-hidden="true" />
                Log out
              </Button>
            </>
          )}
          <ThemeSwitch />
        </div>
      </div>
    </header>
  )
}
