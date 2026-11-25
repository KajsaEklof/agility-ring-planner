/**
 * The name used for a show the organiser did not name. The Show name field on
 * the upload page is optional, so a plan can arrive with an empty name; this
 * keeps the board's heading and the saved-plans list from showing a blank.
 */
export const UNTITLED_SHOW_NAME = 'Untitled plan'

/**
 * Returns the show's name ready to display, or `UNTITLED_SHOW_NAME` when it is
 * empty or only spaces. `name` is the plan's `showName`, e.g.
 * "Ashford Summer Show" (returned as is) or "  " (gives "Untitled plan").
 */
export function displayShowName(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? ''
  return trimmed === '' ? UNTITLED_SHOW_NAME : trimmed
}
