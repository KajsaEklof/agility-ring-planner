import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import NavBar from './NavBar'

/**
 * The frame around every page: the navigation bar on top, the page in the
 * middle, and a footer line at the bottom.
 *
 * The frame is exactly as tall as the browser window (`h-screen`, i.e. 100% of
 * the viewport height) and never scrolls itself; only the middle area may.
 *
 * Two pages need different things from it:
 * - Most pages (upload, saved plans, help) are documents. Their middle area
 *   scrolls (`overflow-y-auto`) and the copyright footer stays below it.
 * - The plan board (`/plan`) is a workspace. It runs a full working day on a
 *   time axis and already scrolls inside itself, in both directions, so that its
 *   ring headers and time gutter can stay put. A scrolling middle area around it
 *   would add a second scrollbar and let the page slide away from under the
 *   board. So on `/plan` the middle area does not scroll, and the footer is
 *   dropped, because every pixel of height there is a pixel of the working day.
 *   For the same reason the navigation bar is dropped too: the plan page draws
 *   one toolbar of its own that carries the navigation in a menu (see
 *   `PlanToolbar` in PlanPage.tsx and `AppMenu`).
 *
 * `children` is the routed page, e.g. `<App />`. `useLocation().pathname` is the
 * current address with the "/app" prefix already removed by the router, so the
 * plan board's address reads as "/plan".
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const isBoard = pathname === '/plan'

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {!isBoard && <NavBar />}
      {/* `min-h-0` lets this flexible area shrink below its content's height.
          Without it a flex child refuses to get smaller than what is inside it,
          which is what pushed the old layout past the bottom of the window. */}
      <main className={['min-h-0 flex-1', isBoard ? 'overflow-hidden' : 'overflow-y-auto'].join(' ')}>
        {children}
      </main>
      {!isBoard && (
        <footer className="border-t-[3px] border-foreground bg-card px-6 py-3 text-center text-[0.85rem] text-muted-foreground">
          &copy; 2026 All rights reserved. Built for agility show organisers.
        </footer>
      )}
    </div>
  )
}
