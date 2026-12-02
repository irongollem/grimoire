import { characterRolls, type CharacterRolls } from "@/composables/party/characterRolls";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";
import type { FightEffectOnCombatant } from "@/types/encounter.types";
import type { PartyMember } from "@/types/party.types";
import type { RulesetKey } from "@/types/ruleset.types";

const FLAT = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

/**
 * A character's d20 answers (`useCharacterD20`'s `rolls`) over plain values, so a component test gets the real engine's
 * answers for a member's conditions and features without any query. `settled` resolves at once unless `settled` is given.
 */
export function testRolls(
  member: Partial<PartyMember> | null,
  opts: { features?: readonly EngineFeature[]; ruleset?: RulesetKey; level?: number; settled?: () => Promise<void>; fightEffects?: readonly FightEffectOnCombatant[] } = {},
): CharacterRolls {
  const full = member === null ? null : ({ ...FLAT, proficiency_bonus: 2, conditions: [], class_choices: {}, skill_proficiencies: {}, ...member } as PartyMember);
  return characterRolls({
    member: () => full,
    features: () => opts.features ?? [],
    level: () => opts.level,
    scores: () => (full === null ? FLAT : full),
    ruleset: () => opts.ruleset ?? "2014",
    ...(opts.fightEffects === undefined ? {} : { fightEffects: () => opts.fightEffects ?? [] }),
    settled: opts.settled ?? (() => Promise.resolve()),
  });
}
