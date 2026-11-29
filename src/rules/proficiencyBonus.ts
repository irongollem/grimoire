// The proficiency bonus. Pure and edge-importable (relative `.ts` imports only).

/**
 * A member's proficiency bonus: the stored one, else the one for the levels the character has spent on classes
 * (PHB "Proficiency Bonus" table). Levels spent, never the character's level: a level not yet given to a class earns nothing.
 * A caller that holds no class rows passes the stored bonus, which a played character always has; with neither, 1 level.
 */
export function proficiencyBonusOf(member: { proficiency_bonus: number; levels_spent?: number }): number {
  if (member.proficiency_bonus) return member.proficiency_bonus;
  const l = Math.max(1, member.levels_spent ?? 1);
  if (l >= 17) return 6;
  if (l >= 13) return 5;
  if (l >= 9) return 4;
  if (l >= 5) return 3;
  return 2;
}
