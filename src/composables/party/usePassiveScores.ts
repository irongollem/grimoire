// The browser half of the one passive derivation (`passiveScore`, #1439): what a character brings to it, read the same way
// for one member and for a roster, so no screen can show a number that leaves out a feature, a worn item or a custom rule.

import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { useCampaignGrants, useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useWornGear } from "@/composables/party/useWornGear";
import type { D20Extras } from "@/rules/d20";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import { passiveScore, type SkillCheckSource } from "@/rules/skillCheck";
import type { PartyMember, SkillProficiencies } from "@/types/party.types";

type Gear = ReturnType<typeof useWornGear>;

/** A character as `passiveScore` reads it. A Wild Shape form wears nothing, so its gear is left out. */
function passiveCreature(member: PartyMember, granted: readonly GrantedFeature[] | undefined, gear: Gear): D20Extras {
  const form = member.wildshape_state;
  return memberD20Extras(member, granted, form ? { str: member.str, dex: form.beast_dex, con: member.con } : null, {
    worn: gear.wornGearFor(member.id),
    ready: gear.isReady.value,
  });
}

/** Passive scores for any character of the active campaign, for a roster; call `passiveOf` inside a computed or a render. */
export function useCampaignPassives() {
  const grants = useCampaignGrants();
  const gear = useWornGear();
  function passiveOf(member: PartyMember, skill: keyof SkillProficiencies): number {
    const granted = grants.ready.value ? grants.grantedFor(member) : undefined;
    return passiveScore(member, skill, member.ruleset, passiveCreature(member, granted, gear));
  }
  return { passiveOf };
}

/** Passive scores for one character, which need not be in the active campaign; `member` may be null while it loads or is being created. */
export function useMemberPassives(member: MaybeRefOrGetter<PartyMember | null | undefined>) {
  const grants = useMemberGrants(member);
  const gear = useWornGear();
  const creature = computed<D20Extras>(() => {
    const m = toValue(member);
    return m ? passiveCreature(m, grants.granted.value, gear) : {};
  });

  /**
   * The character's passive score. A form passes its own `source` (the scores and proficiencies being edited), which then
   * replace the saved ones while the saved character's features, gear and rules still join.
   */
  function passive(skill: keyof SkillProficiencies, source?: SkillCheckSource): number {
    const m = toValue(member);
    const ruleset = m ? m.ruleset : "2014";
    if (source !== undefined) return passiveScore(source, skill, ruleset, { ...creature.value, abilityScores: undefined });
    if (!m) return 10;
    return passiveScore(m, skill, ruleset, creature.value);
  }

  return { passive };
}
