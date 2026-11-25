import type { Class } from '../types'

/**
 * Short forms of the four height names, as agility organisers write them on their
 * own sheets ("Sml Jumping C1-2"). Combined heights such as "Int/Lge" arrive
 * already abbreviated from the source file, so they are not in this table and
 * pass through untouched.
 *
 * `Record<string, string>` is TypeScript for "an object whose keys and values
 * are both strings", like Go's `map[string]string`.
 * Example: HEIGHT_ABBREV['Large'] is 'Lge'.
 *
 * Matches heightAbbreviation in the Go exporter.
 */
export const HEIGHT_ABBREV: Record<string, string> = {
  Large: 'Lge',
  Medium: 'Med',
  Small: 'Sml',
  Intermediate: 'Int',
}

/**
 * The grade range of a class, e.g. "G1–2" or "C3". Returns null (TypeScript's
 * "no value", like a nil Go pointer) for classes with no grades, such as
 * Anysize.
 *
 * A clash turns on height plus overlapping grades, so the grade is half of
 * what an organiser needs to judge whether a class can move.
 *
 * Input: a class with grades [1, 2] and gradePrefix "G". Output: "G1–2".
 */
export function gradeLabel(cls: Class): string | null {
  const grades = cls.grades ?? []
  if (grades.length === 0) return null
  const lo = grades[0]
  const hi = grades[grades.length - 1]
  return `${cls.gradePrefix ?? cls.format}${lo}${hi !== lo ? `–${hi}` : ''}`
}

/**
 * A class in the words organisers use for it: number, height, type and grades,
 * e.g. "#12 Lge Agility G3–5". Used wherever a class is named in a sentence
 * rather than drawn as a card (the clash list, tooltips, screen-reader text).
 *
 * Input: class number 12, height "Large", type "Agility", grades [3, 4, 5].
 * Output: "#12 Lge Agility G3–5".
 */
export function classLabel(cls: Class): string {
  const height = HEIGHT_ABBREV[cls.height] ?? cls.height
  const grade = gradeLabel(cls)
  // `numberLabel` is set when the class number carries a letter, e.g. "57a".
  const base = `#${cls.numberLabel ?? cls.number} ${height} ${cls.type}`
  return grade ? `${base} ${grade}` : base
}
