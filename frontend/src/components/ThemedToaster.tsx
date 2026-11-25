import { Toaster } from 'sonner'
import { useNight } from '@/lib/theme'

/**
 * The pop-up notices ("Plan saved", "Export failed") from Sonner, the toast
 * library, drawn in the same theme as the rest of the app. Sonner cannot read
 * our `data-theme` attribute itself, so it is told "light" or "dark" here and
 * re-renders when the visitor flips the switch or the operating system
 * changes mode.
 */
export default function ThemedToaster() {
  const night = useNight()
  return <Toaster position="bottom-right" richColors theme={night ? 'dark' : 'light'} />
}
