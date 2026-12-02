import type { PartyMember } from "@/types/party.types";

export function sorceryPointMaximum(level: number): number {
  return level >= 2 ? Math.min(Math.max(Math.floor(level), 0), 20) : 0;
}

/** Innate Sorcery's uses per Long Rest (2024 PHB). */
export const INNATE_SORCERY_USES = 2;

function spentOf(member: Pick<PartyMember, "resources_used">, key: string): number {
  return Object.hasOwn(member.resources_used, key) ? member.resources_used[key].used : 0;
}

/**
 * What is left of Innate Sorcery's uses and of the Sorcery Points, from what the character has spent. The maxima are the
 * rules' own (2 uses; the Sorcerer level in points), never read from the row, so a lowered level cannot leave a stale one.
 */
export function sorceryUses(member: Pick<PartyMember, "resources_used">, level: number) {
  const max = sorceryPointMaximum(level);
  return {
    innate: { current: Math.max(0, INNATE_SORCERY_USES - spentOf(member, "innate_sorcery")), max: INNATE_SORCERY_USES },
    points: { current: Math.max(0, max - spentOf(member, "sorcery_points")), max },
  };
}

/**
 * Whether a spell is one Innate Sorcery boosts (its +1 save DC and its advantage on spell attacks): a spell of the class row
 * that grants the sorcery pool (#911 wave 9), by the row's id and never by what the class is called, so a multiclass
 * character's other spells are not boosted and a custom class that grants the pool is. `spellClassId` is the class row the
 * spell is cast from, null when the character has no per-class casting to say (a single-class character).
 */
export function innateSorceryBoosts(spellClassId: string | null, sorceryClassId: string | null): boolean {
  return sorceryClassId !== null && (spellClassId === null || spellClassId === sorceryClassId);
}

export function sorcerousRestorationAmount(level: number, current: number, maximum: number): number {
  if (level < 5) return 0;
  return Math.min(Math.floor(level / 2), Math.max(maximum - current, 0));
}

export function isInnateSorceryActive(member: Pick<PartyMember, "class_choices">, now = Date.now()): boolean {
  if (member.class_choices?.innate_sorcery_active !== true) return false;
  const expiresAt = member.class_choices?.innate_sorcery_expires_at;
  return typeof expiresAt === "string" && Date.parse(expiresAt) > now;
}

export function metamagicLimit(ruleset: "2014" | "2024", sorcererLevel: number, innateActive: boolean): 1 | 2 {
  return ruleset === "2024" && sorcererLevel >= 7 && innateActive ? 2 : 1;
}

