// The browser half of the one derivation of skill, passive and saving throw numbers (`skillCheckBonus`, `passiveScore`, `savesShown`, #1439): what a character brings to it, read the same way
// for one member and for a roster, so no screen can show a number that leaves out a feature, a worn item or a custom rule.

import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { createSharedComposable } from "@vueuse/core";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { useCampaignGrants, useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import type { D20Extras } from "@/rules/d20";
import { characterScores } from "@/rules/armorClass";
import { savesShown, type SaveEntry } from "@/rules/characterChecks";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import { passiveScore, skillCheckBonus, type SkillCheckSource } from "@/rules/skillCheck";
import type { PartyMember, SaveKey, SkillProficiencies } from "@/types/party.types";

type Gear = ReturnType<typeof useWornGear>;

/** A character as the skill derivation reads it. A Wild Shape form wears nothing, so its gear is left out. */
function skillCreature(member: PartyMember, granted: readonly GrantedFeature[] | undefined, gear: Gear): D20Extras {
  const form = member.wildshape_state;
  return memberD20Extras(member, granted, form ? { str: member.str, dex: form.beast_dex, con: member.con } : null, {
    worn: gear.wornGearFor(member.id),
    ready: gear.isReady.value,
  });
}

/**
 * Skill numbers for any character of the active campaign, for a roster; call inside a computed or a render. Shared, so a
 * page of N rows reads the grants once. Whoever snapshots a number (a toast) awaits `settled()` first.
 */
function useCampaignSkillsImpl() {
  const grants = useCampaignGrants();
  const gear = useWornGear();
  function creatureOf(member: PartyMember): D20Extras {
    return skillCreature(member, grants.ready.value ? grants.grantedFor(member) : undefined, gear);
  }
  async function settled(): Promise<void> {
    await grants.settled();
    await gearSettled(gear.isReady);
  }
  return {
    creatureOf,
    settled,
    bonusOf: (member: PartyMember, skill: keyof SkillProficiencies): number => skillCheckBonus(member, skill, member.ruleset, creatureOf(member)),
    passiveOf: (member: PartyMember, skill: keyof SkillProficiencies): number =>
      passiveScore(member, skill, member.ruleset, { ...creatureOf(member), conditions: member.conditions }),
  };
}

export const useCampaignSkills = createSharedComposable(useCampaignSkillsImpl);

/** Skill and saving throw numbers for one character, which need not be in the active campaign; `member` may be null while it loads or is being created. */
export function useMemberSkills(member: MaybeRefOrGetter<PartyMember | null | undefined>) {
  const grants = useMemberGrants(member);
  const gear = useWornGear();
  const creature = computed<D20Extras>(() => {
    const m = toValue(member);
    return m ? skillCreature(m, grants.granted.value, gear) : {};
  });

  /**
   * What a number is worked out from. A form passes its own `source` (the scores and proficiencies being edited), which then
   * replace the saved ones while the saved character's features, gear and rules still join, and still set or raise those scores.
   */
  function read<T extends SkillCheckSource>(source: T | undefined) {
    const m = toValue(member);
    const ruleset = m ? m.ruleset : "2014";
    if (source === undefined) return { source: m, ruleset, creature: creature.value };
    if (!m) return { source, ruleset, creature: creature.value };
    const scores = characterScores({ ...m, str: source.str, dex: source.dex, con: source.con, int: source.int, wis: source.wis, cha: source.cha }, {
      worn: gear.wornGearFor(m.id),
      features: engineFeaturesOf(grants.granted.value ?? []),
      form: null,
    });
    return { source, ruleset, creature: { ...creature.value, proficiencyBonus: source.proficiency_bonus, abilityScores: scores } };
  }

  function bonus(skill: keyof SkillProficiencies, source?: SkillCheckSource): number {
    const r = read(source);
    return r.source ? skillCheckBonus(r.source, skill, r.ruleset, r.creature) : 0;
  }

  /** The passive score, under the saved character's conditions. */
  function passive(skill: keyof SkillProficiencies, source?: SkillCheckSource): number {
    const r = read(source);
    const m = toValue(member);
    return r.source ? passiveScore(r.source, skill, r.ruleset, { ...r.creature, conditions: m ? m.conditions : [] }) : 10;
  }

  /** The six saving throws, standing (no conditions, as the skill bonuses are). */
  function saves(source?: SkillCheckSource & Pick<PartyMember, "saving_throw_proficiencies">): Record<SaveKey, SaveEntry> | undefined {
    const r = read(source ?? undefined);
    const own = source ?? toValue(member);
    if (!own) return undefined;
    return savesShown(own, r.creature.abilityScores ?? own, r.ruleset, { ...r.creature, conditions: [] });
  }

  return { bonus, passive, saves };
}
