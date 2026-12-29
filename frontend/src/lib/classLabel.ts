import type { Class } from '../types'

/**
 * Short forms of the five height names, as agility organisers write them on their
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
  Micro: 'Mic',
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
 * A class in words: number, height, grades and type, e.g. "#12 Lge G3–5
 * Agility". Used wherever a class is named in a sentence rather than drawn as
 * a card (the clash list, clash notes, the Move menu, History, toasts and
 * screen-reader text). The order matches the class card's top row, so the two
 * read alike, and keeps height and grade together, because they are read as
 * one label: together they say which dogs run.
 *
 * Input: class number 12, height "Large", grades [3, 4, 5], type "Agility".
 * Output: "#12 Lge G3–5 Agility". A class with no grades (Anysize) leaves the
 * grade out: "#55 Any Jumping".
 */
export function classLabel(cls: Class): string {
  const height = HEIGHT_ABBREV[cls.height] ?? cls.height
  const grade = gradeLabel(cls)
  // `numberLabel` is set when the class number carries a letter, e.g. "57a".
  // `filter(Boolean)` drops the grade when there is none (null).
  return [`#${cls.numberLabel ?? cls.number}`, height, grade, cls.type].filter(Boolean).join(' ')
}
