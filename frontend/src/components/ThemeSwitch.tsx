import { Moon, Sun } from 'lucide-react'
import { toggleTheme, useNight } from '@/lib/theme'

/**
 * The drawn part of the theme switch, shared by the navigation bar's switch
 * and the "Dark mode" row in the plan page's menu: a sun, a pill-shaped track
 * with a sliding thumb, and a moon, as on the landing page's title strip.
 *
 * `night` is true while the dark print shows; the thumb then sits at the right,
 * the track fills with ink, and the moon is at full strength while the sun
 * fades back, so the lit icon says where you are before you look at the thumb.
 * Everything here is decorative (`aria-hidden`); the element that wraps it
 * carries the name and the on/off state for screen readers.
 */
export function ThemeSwitchArt({ night }: { night: boolean }) {
  return (
    <span aria-hidden="true" className="inline-flex items-center gap-1.5">
      <Sun className={['size-4 transition-opacity duration-150 motion-reduce:transition-none', night ? 'opacity-45' : ''].join(' ')} strokeWidth={2.4} />
      {/* The track: 2px ink outline, filled with ink when on. */}
      <span
        className={[
          'relative h-5 w-9 shrink-0 rounded-full border-2 border-foreground transition-colors duration-150 motion-reduce:transition-none',
          night ? 'bg-foreground' : 'bg-card',
        ].join(' ')}
      >
        {/* The thumb: an ink dot that slides right and turns sheet-coloured
            when on. `translate-x-4` moves it 1rem along the track. */}
        <span
          className={[
            'absolute top-0.5 left-0.5 size-3 rounded-full transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none',
            night ? 'translate-x-4 bg-background' : 'bg-foreground',
          ].join(' ')}
        />
      </span>
      <Moon className={['size-4 transition-opacity duration-150 motion-reduce:transition-none', night ? '' : 'opacity-45'].join(' ')} strokeWidth={2.4} />
    </span>
  )
}

/**
 * A standalone dark mode switch, for the navigation bar.
 *
 * `role="switch"` with `aria-checked` tells screen readers it is an on/off
 * control, so it reads as "Dark mode, switch, off". Pressing it flips the theme
 * and saves the choice (see `toggleTheme` in lib/theme.ts).
 */
export default function ThemeSwitch() {
  const night = useNight()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={night}
      aria-label="Dark mode"
      onClick={toggleTheme}
      className="inline-flex min-h-9 cursor-pointer items-center rounded-md px-1 text-foreground"
    >
      <ThemeSwitchArt night={night} />
    </button>
  )
}
