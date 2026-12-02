import { useCampaignGrants } from "@/composables/features/useGrantedClassFeatures";
import { useWornGear } from "@/composables/party/useWornGear";
import { characterScores } from "@/rules/armorClass";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import type { AbilityScores } from "@/types/multiclass.types";
import type { PartyMember } from "@/types/party.types";

/**
 * The scores in effect for any character, by member (#1305): what their worn gear and held features set or raise, over the
 * stored columns. For a component or composable that holds a member and no features of its own (a dialog, a tracker row, a
 * dashboard widget); call `scoresOf` inside a computed so it follows the loads. Until the grants and the inventory have
 * loaded it answers the stored scores, so a screen is never blank. A Wild Shape form is not applied (use `useCharacterD20`
 * for a roll); only what edits or levels a character reads the stored columns instead.
 */
export function useMemberScores() {
  const { wornGearFor } = useWornGear();
  const grants = useCampaignGrants();
  function scoresOf(member: Pick<PartyMember, "id" | "class_choices" | "level_choices" | "origin_grants" | "ruleset"> & AbilityScores): AbilityScores {
    return characterScores(member, { worn: wornGearFor(member.id), features: engineFeaturesOf(grants.grantedFor(member)) });
  }
  /** The character as a caster: the member with the scores in effect over its stored ones, for a spell grant that casts off a fixed ability (`grantSaveDc`). Null for no character. */
  function castingOf<T extends Parameters<typeof scoresOf>[0]>(member: T | null | undefined): (T & AbilityScores) | null {
    return member === null || member === undefined ? null : { ...member, ...scoresOf(member) };
  }
  return { scoresOf, castingOf };
}
