/**
 * Shortens a show day's date for a day tab, so a four-day show's tabs fit
 * on one row beside the clash controls.
 *
 * Input: the date exactly as the Agility Plaza file gives it, e.g.
 * "Saturday, 23 August 2025".
 * Output: weekday and month cut to three letters and the year dropped, e.g.
 * "Sat 23 Aug". The year is the same for every day of a show, so it tells the
 * organiser nothing when choosing between tabs.
 *
 * If the date is in any other shape (a file that writes "2025-08-23", say),
 * it is returned unchanged rather than guessed at.
 */
export function shortDayLabel(date: string): string {
  // A regular expression (a text pattern). It reads: a word (the weekday),
  // an optional comma, spaces, one or two digits (the day of the month),
  // spaces, a word (the month). Each pair of brackets "captures" its part so
  // it can be read back out of `match`.
  const match = /^([A-Za-z]+),?\s+(\d{1,2})\s+([A-Za-z]+)/.exec(date.trim())
  if (!match) return date
  const [, weekday, day, month] = match
  return `${weekday.slice(0, 3)} ${day} ${month.slice(0, 3)}`
}
