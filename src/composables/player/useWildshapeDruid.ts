import { computed, type Ref } from "vue";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { wildShapeRowsOf } from "@/rules/features/classEngine";
import { useRuleset } from "@/composables/rules/useRuleset";
import { druidProfile, wildshapeCrDisplay, wildShapeRulesFor } from "@/rules/wildshape";
import type { PartyMember } from "@/types/party.types";
import { characterScores } from "@/rules/armorClass";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { useWornGear } from "@/composables/party/useWornGear";

/**
 * A character's Wild Shape standing: whether they are a druid, at what druid
 * level and circle, and the CR cap that follows. The one reader of it for the
 * player sheet, the player bestiary and the encounter runner; the derivation
 * itself is `druidProfile` in `src/rules/wildshape.ts`, over the features the character's classes grant (an effect on the feature row, #911), and the edition's rules
 * (uses, CR cap, HP model, ...) come from `wildShapeRules`, read through
 * `useRuleset()` so a per-character edition needs no change here.
 */
export function useWildshapeDruid(
  memberId: Ref<string | null | undefined>,
  member: () => PartyMember | null | undefined,
) {
  const { classRows, granted } = useMemberGrants(() => {
    const m = member();
    const id = memberId.value;
    return m && id ? { id, class_choices: m.class_choices, level_choices: m.level_choices, origin_grants: m.origin_grants } : null;
  });
  // Until the rows and what they grant have loaded nobody is a druid (a tab appears the moment they land).
  const wildRows = computed(() => wildShapeRowsOf(classRows.value ?? [], granted.value ?? []));
  const { ruleset } = useRuleset();
  const profile = computed(() => druidProfile(wildRows.value, ruleset.value));
  const { wornGearFor } = useWornGear();
  // The Wisdom in effect (what the worn gear and held features set or raise), not the stored column.
  const rules = computed(() => {
    const m = member();
    const scores = m ? characterScores(m, { worn: wornGearFor(m.id), features: engineFeaturesOf(granted.value ?? []) }) : null;
    return wildShapeRulesFor(scores, wildRows.value, ruleset.value);
  });
  const maxCr = computed(() => rules.value.maxCr);
  return {
    isDruid: computed(() => profile.value.isDruid),
    druidLevel: computed(() => profile.value.druidLevel),
    hasCircleForms: computed(() => profile.value.circleForms),
    rules,
    maxCr,
    maxCrDisplay: computed(() => wildshapeCrDisplay(maxCr.value)),
  };
}
