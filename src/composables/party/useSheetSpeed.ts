import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { memberD20Extras } from "@/composables/encounters/runnerD20";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { sheetSpeeds, speedLine, type SpeedLine } from "@/rules/fight/creatureSpeed";
import type { PartyMember } from "@/types/party.types";

/**
 * The speed a printed sheet states for one character, as its AC is: worked out from what it holds and wears (Fast Movement, heavy
 * armor's penalty, a species' fly speed), with no conditions on it. Until `settled()` the features are none, so an export awaits it.
 */
export function useSheetSpeed(member: MaybeRefOrGetter<PartyMember>) {
  const grants = useMemberGrants(member);
  const gear = useWornGear();

  const speed = computed<SpeedLine>(() => {
    const m = toValue(member);
    const extras = memberD20Extras(m, grants.granted.value, null, { worn: gear.wornGearFor(m.id), ready: gear.isReady.value });
    return speedLine(sheetSpeeds({ member: m, creature: extras, ruleset: m.ruleset }));
  });

  async function settled(): Promise<void> {
    await grants.settled();
    await gearSettled(gear.isReady);
  }

  return { speed, settled };
}
