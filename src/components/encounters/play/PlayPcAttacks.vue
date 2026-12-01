<template>
  <div class="flex flex-col gap-2" data-testid="turn-card-pc-attacks">
    <RunnerPcAttacks
      compact
      :member="member"
      :features="features"
      :prof-bonus="profBonus"
      :ability-mod="abilityMod"
      :sender-name="senderName"
      @roll-d20="rollD20"
      @roll-damage="rollActionDamage"
      @damage-rolled="onPcDamageRolled"
    />
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import RunnerPcAttacks from "@/components/encounters/RunnerPcAttacks.vue";
import { useRunnerPcAttacks } from "@/composables/encounters/useRunnerPcAttacks";
import { useRunnerRolls } from "@/composables/encounters/useRunnerRolls";
import { provideCharacterRuleset } from "@/composables/rules/useRuleset";
import type { CheckMode } from "@/components/encounters/RunnerRollModeToggle.vue";
import type { PartyMember } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { memberD20Extras, wornForm } from "@/composables/encounters/runnerD20";
import { gearSettled } from "@/composables/party/d20Gear";
import { useWornGear } from "@/composables/party/useWornGear";
import { useCarryBurden } from "@/composables/party/useCarryBurden";

/**
 * A character's attacks on the Play turn card (#1125 frame 10), one line each with a Roll. It is the full sheet's own attack list, fed through
 * the same two composables, so a roll from here is the roll from the sheet: same prompt, same chat post.
 * The card has no roll toggles, so it rolls plain and public.
 */
const { member, combatant, senderName } = defineProps<{ member: PartyMember; combatant: RunCombatant; senderName: string }>();

// A character built under the other edition must not read the campaign's ruleset.
provideCharacterRuleset(() => member);

const { features, profBonus, abilityMod } = useRunnerPcAttacks(() => member);
const store = useEncounterRunStore();
const grants = useMemberGrants(() => member);
const { wornGearFor, isReady: gearReady } = useWornGear();
const { burdenOfGranted } = useCarryBurden();
const { rollD20, rollActionDamage, onPcDamageRolled } = useRunnerRolls({
  senderName: () => senderName,
  rollMode: ref<CheckMode>("normal"),
  silent: () => false,
  combatant: () => combatant,
  // The character's features join the roll; it waits for them rather than score on half-loaded grants.
  extras: async () => {
    await grants.settled();
    await gearSettled(gearReady);
    return memberD20Extras(member, grants.granted.value, wornForm(combatant, store.availableMonsters), { worn: wornGearFor(member.id), ready: gearReady.value, burden: burdenOfGranted(member, grants.granted.value) });
  },
});
</script>
