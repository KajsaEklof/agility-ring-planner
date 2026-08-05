import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '@/lib/AuthContext'
import { useCurrentPlan } from '@/lib/PlanContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, navigationMenuTriggerStyle } from '@/components/ui/navigation-menu'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut, MessageCircleQuestionMark } from 'lucide-react'

export default function NavBar() {
  const navigate = useNavigate()
  const { user, plan, signOut, requireAccount, showLogin } = useAuth()
  const { plan: currentPlan } = useCurrentPlan()
  const queryClient = useQueryClient()
  const isAnon = user?.is_anonymous ?? true

  return (
    <header className="border-b bg-background/95 backdrop-blur sticky top-0 z-20">
      <div className="max-w-screen-2xl mx-auto px-6 flex items-center gap-4 py-2">
        <a href="/" className="text-sm font-semibold tracking-tight hover:text-foreground/80 transition-colors mr-2">
          Agility Ring Planner
        </a>
        {plan === 'beta' && (
          <Badge variant="secondary" className="uppercase tracking-wide -ml-2">Beta</Badge>
        )}

        <NavigationMenu>
          <NavigationMenuList>
            <NavigationMenuItem>
              <NavigationMenuLink
                className={navigationMenuTriggerStyle()}
                render={<Link to="/plans">Saved Plans</Link>}
              />
            </NavigationMenuItem>
            <NavigationMenuItem>
              <NavigationMenuLink
                className={navigationMenuTriggerStyle()}
                render={<Link to="/">Import New</Link>}
              />
            </NavigationMenuItem>
            {currentPlan && (
              <NavigationMenuItem>
                <NavigationMenuLink
                  className={navigationMenuTriggerStyle()}
                  render={<Link to="/plan">Current Plan</Link>}
                />
              </NavigationMenuItem>
            )}
            <NavigationMenuItem>
              <NavigationMenuLink
                className={navigationMenuTriggerStyle()}
                render={<Link to="/help">
                  <MessageCircleQuestionMark className="w-4 h-4" />
                  Help</Link>}
              />
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <div className="ml-auto flex items-center gap-2">
          {isAnon ? (
            <>
              <Button variant="outline" onClick={showLogin}>
                Log in
              </Button>
              <Button onClick={() => requireAccount(() => {})}>
                Create account
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => { queryClient.removeQueries({ queryKey: ['plans'] }); signOut(); navigate('/'); }}>
              <LogOut className="w-4 h-4 mr-2" />
              Log out
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
