import { applyLevelChoices } from "@/rules/features/levelUpChoices";
import type { StoredClassResources } from "@/rules/features/characterFeatures";
import type { AbilityKey } from "@/rules/characterCreation";
import type { FeatureGrants } from "@/rules/features/mechanics.types";
import { applyMasteryChanges, applySkillChanges, type ResolvedPicks } from "@/levelup/levelPicks";
import { applyFeatureGrants, featureSpellRows, mergeSkillChanges, type FeatureSpellInput } from "@/levelup/featureGrants";
import type { SpellRow } from "@/levelup/buildLevelUpPayload";
import type { Json } from "@/types/database.generated";
import type { SkillProficiencies } from "@/types/party.types";

/**
 * What a new character takes from its background's origin feat. The origin feat comes with the character, not with a
 * class level, so creation writes it with the classless save and no level's record (`level_choices`) ever holds it:
 * undoing levels never takes it back.
 */
export interface OriginFeatInput {
  classChoices: Record<string, Json | undefined>;
  skills: SkillProficiencies;
  masteries: readonly string[];
  tools: readonly string[];
  languages: readonly string[];
  scores: Record<AbilityKey, number>;
  /** The feat's own answers, resolved by the same machinery a level-up uses. */
  picks: ResolvedPicks;
  /** Fixed grants of the origin feat. */
  featureGrants: readonly (FeatureGrants | undefined)[];
  featureSpells: Omit<FeatureSpellInput, "existingSpellIds">;
  classResources: StoredClassResources;
}

export interface OriginFeatWrites {
  class_choices: Record<string, Json | undefined>;
  skill_proficiencies: SkillProficiencies;
  tool_proficiencies: string[];
  languages: string[];
  weapon_masteries: string[];
  class_resources: StoredClassResources;
  scores: Record<AbilityKey, number>;
  /** `character_spells` rows (feat source), written after the character row exists. */
  spellRows: SpellRow[];
}

const ABILITIES: readonly AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

function isEmptyRecord(record: ResolvedPicks["record"]): boolean {
  return Object.keys(record.choices).length === 0 && record.feats.length === 0 && Object.keys(record.swaps).length === 0;
}

export function originFeatWrites(input: OriginFeatInput): OriginFeatWrites {
  const { picks } = input;
  const skillsAfterPicks = applySkillChanges(input.skills, picks.skills, "apply");
  const grants = applyFeatureGrants({ skills: skillsAfterPicks, tools: input.tools, languages: input.languages }, input.featureGrants);
  const skillChanges = mergeSkillChanges(picks.skills, grants.skills);
  const scores = { ...input.scores };
  for (const key of ABILITIES) scores[key] = Math.min(20, scores[key] + (picks.record.abilityIncreases[key] ?? 0));
  return {
    class_choices: isEmptyRecord(picks.record) ? input.classChoices : applyLevelChoices(input.classChoices, picks.record),
    skill_proficiencies: Object.keys(skillChanges).length > 0 ? applySkillChanges(input.skills, skillChanges, "apply") : input.skills,
    tool_proficiencies: grants.tools,
    languages: grants.languages,
    weapon_masteries: applyMasteryChanges(input.masteries, picks.masteries, "apply"),
    class_resources: input.classResources,
    scores,
    spellRows: featureSpellRows({ ...input.featureSpells, existingSpellIds: new Set() }).rows,
  };
}

/** The origin feat's spells as `character_spells` inserts. Each stands alone (feat source): none belongs to a class row. */
export function originFeatSpellInserts(partyMemberId: string, rows: readonly SpellRow[]) {
  return rows.map((row) => {
    if (row.source_type === undefined) throw new Error("An origin feat's spell has no source.");
    return { ...row, party_member_id: partyMemberId };
  });
}
