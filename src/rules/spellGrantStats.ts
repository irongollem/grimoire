import { abilityMod } from "./abilityScore.ts";

/** The subset of a character_spells row this module needs (innate casting ability). */
export interface SpellGrantStats {
  casting_ability?: "int" | "wis" | "cha" | null;
}

export interface GrantCastingMember {
  proficiency_bonus: number;
  int: number;
  wis: number;
  cha: number;
}

export interface GrantClassStats {
  attack: number;
  dc: number;
}

/**
 * Spell attack bonus for a character_spells grant. Precedence:
 * 1. The grant's own `casting_ability` (innate spells cast off a fixed ability,
 *    independent of any class — e.g. a racial cantrip cast with CHA).
 * 2. The source class's computed spellcasting stats (multiclass-aware).
 * 3. `fallback` — the character's single-class spell attack bonus.
 */
export function grantAttackBonus(
  grant: SpellGrantStats,
  member: GrantCastingMember | null,
  classStats: GrantClassStats | null,
  fallback: number | null,
): number | null {
  if (grant.casting_ability && member) {
    return member.proficiency_bonus + abilityMod(member[grant.casting_ability]);
  }
  return classStats?.attack ?? fallback;
}

/**
 * Save DC for a character_spells grant. Precedence mirrors `grantAttackBonus`:
 * 1. 8 + proficiency + the grant's own `casting_ability` modifier.
 * 2. The source class's computed spellcasting stats (multiclass-aware).
 * 3. `fallback` — the character's single-class spell save DC.
 */
export function grantSaveDc(
  grant: SpellGrantStats,
  member: GrantCastingMember | null,
  classStats: GrantClassStats | null,
  fallback: number | null,
): number | null {
  if (grant.casting_ability && member) {
    return 8 + member.proficiency_bonus + abilityMod(member[grant.casting_ability]);
  }
  return classStats?.dc ?? fallback;
}

/**
 * A row a feature gives outright: no limited use, so it already does all a class pick of the same spell would (a cantrip
 * at will, a spell always prepared). The server refuses such a pick (`private.refuse_granted_class_pick`); a grant that
 * is only a limited free cast is not one, since a pick of that spell casts with slots.
 */
export function grantedOutright(row: { granted_by_feature: string | null; uses_per_day: number | null }): boolean {
  return row.granted_by_feature !== null && row.uses_per_day === null;
}
