<template>
  <div class="detail-scroll">
    <template v-if="npc.stat_block">
      <RunnerRunForMe v-if="canRun" :combatant="combatant" />
      <RunnerActionList :combatant="combatant" :sections="actionSections" />
      <template v-if="npc.stat_block.spellcasting?.entries?.length">
        <div class="detail-divider" />
        <SpellcastingList :spellcasting="npc.stat_block.spellcasting" />
      </template>
    </template>
    <p v-else class="text-caption text-muted-foreground italic px-1 pt-2">No stat block defined for this NPC.</p>
    <RunnerPanelDetails v-if="npc.stat_block || meta">
      <p v-if="meta" class="detail-meta">{{ meta }}</p>
      <template v-if="npc.stat_block">
        <AbilityScoreTable
          :scores="{
            str: npc.stat_block.str ?? 10,
            dex: npc.stat_block.dex ?? 10,
            con: npc.stat_block.con ?? 10,
            int: npc.stat_block.int ?? 10,
            wis: npc.stat_block.wis ?? 10,
            cha: npc.stat_block.cha ?? 10,
          }"
          @roll-ability="(key, label, mod) => emit('roll-d20', abilityCheckAsk(key, label, mod))"
          @roll-save="(key, label, bonus) => emit('roll-d20', abilitySaveAsk(key, label, bonus))"
        />
        <p v-if="npc.stat_block.senses" class="detail-line"><span>Senses</span>{{ npc.stat_block.senses }}</p>
        <p v-if="npc.stat_block.languages" class="detail-line"><span>Languages</span>{{ npc.stat_block.languages }}</p>
        <p v-if="npc.stat_block.defenses.resistances.length" class="detail-line"><span>Resistances</span>{{ formatDefenseList(npc.stat_block.defenses.resistances) }}</p>
        <p v-if="npc.stat_block.defenses.vulnerabilities.length" class="detail-line"><span>Vulnerabilities</span>{{ formatDefenseList(npc.stat_block.defenses.vulnerabilities) }}</p>
        <p v-if="npc.stat_block.defenses.immunities.length" class="detail-line"><span>Immunities</span>{{ formatDefenseList(npc.stat_block.defenses.immunities) }}</p>
        <p v-if="npc.stat_block.defenses.condition_immunities.length" class="detail-line"><span>Cond. Immune</span>{{ formatConditionImmunities(npc.stat_block.defenses.condition_immunities) }}</p>
      </template>
    </RunnerPanelDetails>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import RunnerPanelDetails from "@/components/encounters/RunnerPanelDetails.vue";
import AbilityScoreTable from "@/components/common/statblock/AbilityScoreTable.vue";
import SpellcastingList from "@/components/common/statblock/SpellcastingList.vue";
import RunnerRunForMe from "@/components/encounters/RunnerRunForMe.vue";
import RunnerActionList from "@/components/encounters/RunnerActionList.vue";
import { formatConditionImmunities, formatDefenseList } from "@/rules/statBlock/parseDefenses";
import type { NpcListRow } from "@/types/npc.types";
import { abilityCheckAsk, abilitySaveAsk, type RunnerD20Ask } from "@/composables/encounters/runnerD20";
import type { RunCombatant } from "@/types/encounter.types";

const { combatant, npc } = defineProps<{
  combatant: RunCombatant;
  npc: NpcListRow;
}>();

const meta = computed(() => [npc.race, npc.occupation, npc.alignment].filter(Boolean).join(" · "));

const emit = defineEmits<{
  "roll-d20": [ask: RunnerD20Ask];
}>();

// Only a creature that is not on the party's side and has Actions can be run for the DM.
const canRun = computed(() => combatant.type !== "player" && !!npc.stat_block?.actions?.length);

const actionSections = computed(() => {
  const sb = npc.stat_block;
  if (!sb) return [];
  return [
    { label: "Actions", list: "actions" as const, entries: sb.actions },
    { label: "Bonus Actions", list: "bonus_actions" as const, entries: sb.bonus_actions },
    { label: "Reactions", list: "reactions" as const, entries: sb.reactions },
    { label: "Legendary Actions", list: "legendary_actions" as const, entries: sb.legendary_actions },
    { label: "Lair Actions", list: "lair_actions" as const, entries: sb.lair_actions },
    { label: "Special Abilities", list: "special_abilities" as const, entries: sb.special_abilities },
  ];
});
</script>

<style scoped>
@reference "@/assets/main.css";

.detail-scroll {
  @apply flex-1 overflow-y-auto p-3 flex flex-col gap-2;
}

.detail-meta {
  @apply text-caption text-muted-foreground italic capitalize;
}

.detail-divider {
  @apply border-t border-border/60 my-1;
}

.detail-line {
  @apply text-caption text-foreground;
}

.detail-line span {
  @apply text-eyebrow font-bold text-muted-foreground mr-1;
}
</style>
