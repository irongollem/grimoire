import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { characterScores } from "@/rules/armorClass";
import { engineFeaturesOf } from "@/rules/features/classEngine";
import { sheetNumbers, type SheetNumbers } from "@/rules/sheetNumbers";
import type { PartyMember } from "@/types/party.types";

/**
 * The numbers a printed sheet states for one character, as its AC is: worked out from what it holds and wears, with no conditions on
 * them. The speed (Fast Movement, heavy armor's penalty, a species' fly speed) and the hit point maximum (the stored hit dice number
 * plus Dwarven Toughness, Tough, a worn item). Until `settled()` the features are none, so an export awaits it.
 */
export function useSheetNumbers(member: MaybeRefOrGetter<PartyMember>) {
  const grants = useMemberGrants(member);
  const gear = useWornGear();

  const numbers = computed<SheetNumbers>(() => {
    const m = toValue(member);
    const extras = memberD20Extras(m, grants.granted.value, null, { worn: gear.wornGearFor(m.id), ready: gear.isReady.value });
    const scores = characterScores(m, { worn: gear.wornGearFor(m.id), features: engineFeaturesOf(grants.granted.value ?? []) });
    return sheetNumbers({ member: m, creature: extras, scores, ruleset: m.ruleset });
  });

  async function settled(): Promise<void> {
    await grants.settled();
    await gearSettled(gear.isReady);
  }

  return { numbers, settled };
}
