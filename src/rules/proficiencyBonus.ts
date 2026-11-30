// The proficiency bonus. Pure and edge-importable (relative `.ts` imports only).

/**
 * The proficiency bonus for a count of levels spent on classes (PHB "Proficiency Bonus" table), 2 + (levels - 1) / 4.
 * Levels spent, never the character's level: a level not yet given to a class earns nothing. The database holds the
 * same rule in `public.proficiency_bonus(party_members)`; below one spent level it is 2, as here.
 */
export function proficiencyBonusAt(levelsSpent: number): number {
  return 2 + Math.floor((Math.max(1, levelsSpent) - 1) / 4);
}

/**
 * A member's proficiency bonus. The bonus is derived, never stored: the database serves it as the computed field
 * `proficiency_bonus`, which a `party_members` query must name in its select (`select("*, level, proficiency_bonus")`).
 * A caller that holds only class rows passes `levels_spent` instead. A member carrying neither read its row without the
 * field, and guessing 2 would be silently wrong from level 5 on, so that throws.
 */
export function proficiencyBonusOf(member: { proficiency_bonus?: number | null; levels_spent?: number }): number {
  if (typeof member.proficiency_bonus === "number") return member.proficiency_bonus;
  if (member.levels_spent !== undefined) return proficiencyBonusAt(member.levels_spent);
  throw new Error("proficiencyBonusOf: the member row has no proficiency_bonus; select it by name (select(\"*, level, proficiency_bonus\")).");
}
