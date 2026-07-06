import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/lib/AuthContext'
import { Button } from '@/components/ui/button'
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, navigationMenuTriggerStyle } from '@/components/ui/navigation-menu'
import { cn } from '@/lib/utils'
import { useQueryClient } from '@tanstack/react-query'

export default function NavBar() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { user, signOut, requireAccount } = useAuth()
  const queryClient = useQueryClient()
  const isAnon = user?.is_anonymous ?? true

  return (
    <header className="border-b bg-background/95 backdrop-blur sticky top-0 z-20">
      <div className="max-w-screen-2xl mx-auto px-6 flex items-center gap-4 py-2">
        <Link to="/" className="text-sm font-semibold tracking-tight hover:text-foreground/80 transition-colors mr-2">
          Agility Ring Planner
        </Link>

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
          </NavigationMenuList>
        </NavigationMenu>

        <div className="ml-auto flex items-center gap-2">
          {isAnon ? (
            <>
              <Button variant="outline" onClick={() => navigate('/login')}>
                Log in
              </Button>
              <Button onClick={() => requireAccount(() => {})}>
                Create account
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => { queryClient.removeQueries({ queryKey: ['plans'] }); signOut(); navigate('/'); }}>
              Log out
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
