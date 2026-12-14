<template>
  <div class="detail-scroll">
    <RunnerActionList :combatant="combatant" :sections="actionSections" />
    <RunnerPanelDetails v-if="companion.stat_block">
      <AbilityScoreTable
        :scores="{
          str: companion.stat_block.str ?? 10,
          dex: companion.stat_block.dex ?? 10,
          con: companion.stat_block.con ?? 10,
          int: companion.stat_block.int ?? 10,
          wis: companion.stat_block.wis ?? 10,
          cha: companion.stat_block.cha ?? 10,
        }"
        @roll-ability="(key, label, mod) => emit('roll-d20', abilityCheckAsk(key, label, mod))"
        @roll-save="(key, label, bonus) => emit('roll-d20', abilitySaveAsk(key, label, bonus))"
      />
    </RunnerPanelDetails>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import RunnerPanelDetails from "@/components/encounters/RunnerPanelDetails.vue";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import RunnerActionList from "@/components/encounters/RunnerActionList.vue";
import type { Companion } from "@/types/companion.types";
import type { RunCombatant } from "@/types/encounter.types";
import { abilityCheckAsk, abilitySaveAsk, type RunnerD20Ask } from "@/composables/encounters/runnerD20";

const { combatant, companion } = defineProps<{
  combatant: RunCombatant;
  companion: Companion;
}>();

const emit = defineEmits<{
  "roll-d20": [ask: RunnerD20Ask];
}>();

const actionSections = computed(() => {
  const sb = companion.stat_block;
  if (!sb) return [];
  return [
    { label: "Actions", list: "actions" as const, entries: sb.actions },
    { label: "Bonus Actions", list: "bonus_actions" as const, entries: sb.bonus_actions },
    { label: "Reactions", list: "reactions" as const, entries: sb.reactions },
    { label: "Legendary Actions", list: "legendary_actions" as const, entries: sb.legendary_actions },
    { label: "Special Abilities", list: "special_abilities" as const, entries: sb.special_abilities },
  ];
});
</script>

<style scoped>
@reference "@/assets/main.css";

.detail-scroll {
  @apply flex-1 overflow-y-auto p-3 flex flex-col gap-2;
}
</style>
