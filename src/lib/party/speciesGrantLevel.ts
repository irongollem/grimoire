import { levelsSpent, type ClassLabelRow } from "./classLabel";

/**
 * The level species spell grants are given at: the levels spent on classes, at least 1 so a classless character still gets
 * its level-1 grants. Never the character's level, which also counts levels not yet given to a class.
 */
export function speciesGrantLevel(rows: readonly Pick<ClassLabelRow, "levels">[]): number {
  return Math.max(1, levelsSpent(rows));
}
