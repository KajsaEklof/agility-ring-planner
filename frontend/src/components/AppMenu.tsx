import { Link, useNavigate } from 'react-router-dom'
import { Menu } from '@base-ui/react/menu'
import { useQueryClient } from '@tanstack/react-query'
import { FileUp, FolderOpen, LogIn, LogOut, Menu as MenuIcon, MessageCircleQuestionMark, UserPlus } from 'lucide-react'
import { useAuth } from '@/lib/AuthContext'
import { buttonVariants } from '@/components/ui/button'

/**
 * Shared look for each row in the menu. `data-highlighted` is the attribute
 * Base UI (the headless component library behind our UI kit) puts on the row
 * under the pointer or keyboard focus, so one rule styles both. The `svg`
 * rules size and colour the leading icon on every row.
 */
const itemClass =
  'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none ' +
  'data-highlighted:bg-muted data-highlighted:text-foreground ' +
  '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground'

/**
 * The app's site navigation and account actions folded into one "Menu" button,
 * for the plan page's single toolbar.
 *
 * Why: on the plan board every pixel of height is a pixel of the show day, so
 * the board does not get the full navigation bar the other pages show. These
 * links are used once or twice per session (open a saved plan, import another
 * file, read the help), so a menu is the right weight for them, while the
 * actions used constantly (Save, Export, Auto-order) stay visible.
 *
 * It holds the same entries as `NavBar`, minus "Current Plan" (you are on it):
 * - Saved Plans (`/plans`) and Import New (`/`, the upload page).
 * - Help (`/help`).
 * - Log in and Create account for an anonymous visitor (someone using the app
 *   without an account yet), or Log out for a signed-in one.
 *
 * Base UI's `Menu` handles the keyboard (arrow keys move between rows, Escape
 * closes it and returns focus to the button) and tells screen readers it is a
 * menu, so none of that is hand-written here.
 */
export default function AppMenu() {
  const navigate = useNavigate()
  const { user, signOut, requireAccount, showLogin } = useAuth()
  // The React Query cache (data fetched from the server and kept in memory).
  // Signing out clears the cached list of saved plans so the next person on
  // this browser cannot see them.
  const queryClient = useQueryClient()
  // `?.` reads `is_anonymous` only if `user` exists; `?? true` treats "no user
  // yet" as anonymous.
  const isAnon = user?.is_anonymous ?? true

  return (
    <Menu.Root>
      <Menu.Trigger className={buttonVariants({ variant: 'ghost' })}>
        <MenuIcon aria-hidden="true" />
        Menu
      </Menu.Trigger>
      {/* Portal: draws the open menu at the end of the page so the toolbar's
          own layout and overflow cannot clip it. Positioner: places it under
          the button, right edges aligned, flipping if there is no room. */}
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={6} className="z-50 outline-none">
          <Menu.Popup className="min-w-52 rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none">
            {/* `LinkItem` is a menu row that is a real link; `render` swaps its
                plain `<a>` for React Router's `Link`, which changes page
                without reloading the app (and so keeps the open plan). */}
            <Menu.LinkItem closeOnClick className={itemClass} render={<Link to="/plans" />}>
              <FolderOpen aria-hidden="true" />
              Saved Plans
            </Menu.LinkItem>
            <Menu.LinkItem closeOnClick className={itemClass} render={<Link to="/" />}>
              <FileUp aria-hidden="true" />
              Import New
            </Menu.LinkItem>
            <Menu.LinkItem closeOnClick className={itemClass} render={<Link to="/help" />}>
              <MessageCircleQuestionMark aria-hidden="true" />
              Help
            </Menu.LinkItem>

            <Menu.Separator className="-mx-1 my-1 h-px bg-border" />

            {isAnon ? (
              <>
                <Menu.Item className={itemClass} onClick={showLogin}>
                  <LogIn aria-hidden="true" />
                  Log in
                </Menu.Item>
                {/* `requireAccount` opens the create-account dialog; the empty
                    function is the action to run afterwards (none here). */}
                <Menu.Item className={itemClass} onClick={() => requireAccount(() => {})}>
                  <UserPlus aria-hidden="true" />
                  Create account
                </Menu.Item>
              </>
            ) : (
              <Menu.Item
                className={itemClass}
                onClick={() => {
                  queryClient.removeQueries({ queryKey: ['plans'] })
                  signOut()
                  navigate('/')
                }}
              >
                <LogOut aria-hidden="true" />
                Log out
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
