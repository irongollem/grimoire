<template>
  <div class="mx-3 mt-2 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-body text-foreground">
    <span data-testid="vitals-ac"><b>AC</b> {{ displayAc }}</span>
    <span class="flex items-center gap-1.5">
      <span data-testid="vitals-hp" :title="hpTip">
        <b>HP</b> {{ displayHp }} / {{ displayMaxHp }}<span v-if="displayTempHp > 0" class="text-ink-info"> (+{{ displayTempHp }})</span>
      </span>
      <AppButton variant="outline" size="xs" label="−" aria-label="Lose 1 HP" @click="handleAdjustHp(-1)" />
      <AppButton variant="outline" size="xs" label="+" aria-label="Gain 1 HP" @click="handleAdjustHp(1)" />
    </span>
    <span data-testid="vitals-speed" :title="speed.tip"><b>Speed</b> {{ speed.text }}</span>
    <AppButton
      v-if="store.started"
      :variant="reactionUsed ? 'ghost' : 'tinted'"
      :tone="reactionUsed ? undefined : 'success'"
      size="sm"
      label="Reaction"
      :aria-pressed="reactionUsed"
      :class="reactionUsed ? 'line-through opacity-60' : ''"
      :tooltip="reactionUsed ? 'Reaction spent. Click to take it back' : 'Click to mark the reaction spent'"
      data-testid="vitals-reaction"
      @click="store.toggleReaction(combatant.instance_id)"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The second row of the runner's side panel (#1437 t4): the numbers the DM asks for, as they are now in the fight, never
 * the ones printed in the stat block.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useCombatantSpeeds } from "@/composables/encounters/useCombatantSpeeds";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import { useHpMax } from "@/composables/party/useHpMax";
import { speedLine } from "@/rules/fight/creatureSpeed";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { Companion } from "@/types/companion.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";

const { combatant, monsters, partyMembers, companions = [] } = defineProps<{
  combatant: RunCombatant;
  monsters: readonly Monster[];
  partyMembers: readonly PartyMember[];
  /** Where a companion's speed is read from. */
  companions?: readonly Companion[];
}>();

const store = useEncounterRunStore();
const { displayHp, displayMaxHp, displayTempHp, displayAc, handleAdjustHp } = useRunnerCombatant(() => combatant);

const { speedsOf } = useCombatantSpeeds({ members: () => partyMembers, monsters: () => monsters, npcs: () => store.availableNpcs, companions: () => companions });
const speed = computed(() => speedLine(speedsOf(combatant)));

// Why a hero's maximum is what it is (the rules' reasons), as the sheet says it. A beast form has its own.
const { hpFor } = useHpMax();
const hpTip = computed(() => {
  const member = partyMembers.find((m) => m.id === combatant.party_member_id);
  return member && !member.wildshape_state ? hpFor(member, combatant.conditions).tip : undefined;
});

const reactionUsed = computed(() => !!combatant.reactionUsed);
</script>
