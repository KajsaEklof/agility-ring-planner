import { useSyncExternalStore } from 'react'

/**
 * The localStorage key that holds the visitor's theme choice, "light" or
 * "dark". It is the same key the landing page uses, and the two share a site,
 * so a choice made on either page carries over to the other. index.html reads
 * it before the first paint.
 */
const STORAGE_KEY = 'themeMode'

/** The name of the event `toggleTheme` fires on `window` after a change. */
const CHANGE_EVENT = 'themechange'

/**
 * A media query list: a live object from the browser whose `.matches` is true
 * while the operating system is set to dark mode, and which fires a "change"
 * event when that setting changes.
 */
const osDark = () => window.matchMedia('(prefers-color-scheme: dark)')

/**
 * True when the app is currently showing the night print: the visitor's saved
 * choice if they made one (`<html data-theme="dark">` or `"light"`), otherwise
 * the operating system's setting.
 */
function isNightNow(): boolean {
  const chosen = document.documentElement.dataset.theme
  return chosen ? chosen === 'dark' : osDark().matches
}

/**
 * Tells React when the theme may have changed. `useSyncExternalStore` (React's
 * hook for reading a value that lives outside React, here the page's
 * `data-theme` attribute and the OS setting) calls this once per component and
 * re-reads `isNightNow` whenever `onChange` fires. It returns the function that
 * stops listening.
 */
function subscribe(onChange: () => void): () => void {
  const mq = osDark()
  mq.addEventListener('change', onChange)
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => {
    mq.removeEventListener('change', onChange)
    window.removeEventListener(CHANGE_EVENT, onChange)
  }
}

/**
 * Flips to the other theme and saves the choice, so it survives a reload and
 * applies on the landing page too. Every component using `useTheme` updates.
 */
export function toggleTheme(): void {
  const next = isNightNow() ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  // Saving can throw in some private windows; the switch still works for this
  // visit, it just is not remembered.
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* not remembered, see above */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

/**
 * Whether the app is showing the night print right now, e.g. `false` on a
 * laptop in light mode with no saved choice. Until the visitor presses the
 * switch the app follows the operating system, and this updates live if the
 * system setting changes (for example when a Mac turns dark at sunset).
 */
export function useNight(): boolean {
  return useSyncExternalStore(subscribe, isNightNow)
}
