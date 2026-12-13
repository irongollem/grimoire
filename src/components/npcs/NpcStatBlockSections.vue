<template>
  <div class="flex flex-col gap-4">
    <StatBlockPanel :sb="statBlock" :name="name" />
    <TraitList title="Special Abilities" :traits="statBlock.special_abilities" />
    <SpellcastingList :spellcasting="statBlock.spellcasting" />
    <TraitList title="Actions" :traits="statBlock.actions" />
    <TraitList title="Bonus Actions" :traits="statBlock.bonus_actions" />
    <TraitList title="Reactions" :traits="statBlock.reactions" />
    <TraitList title="Legendary Actions" :traits="statBlock.legendary_actions" />
    <TraitList title="Lair Actions" :traits="statBlock.lair_actions" />
    <TraitList title="How it fights"><StatBlockTacticsSummary :sb="statBlock" :creature-type="null" /></TraitList>
  </div>
</template>

<script setup lang="ts">
/** An NPC's numbers and what it does, as its sheets list them. */
import { defineAsyncComponent } from "vue";
import TraitList from "@/components/common/statblock/TraitList.vue";
import SpellcastingList from "@/components/common/statblock/SpellcastingList.vue";
import type { Npc } from "@/types/npc.types";

// Fetched when first drawn: it brings the tactics rules with it, which the rest of an NPC's sheet never reads.
const StatBlockTacticsSummary = defineAsyncComponent(() => import("@/components/common/statblock/StatBlockTacticsSummary.vue"));
// The stat block too: it is its own chunk (the bestiary and Wild Shape share it).
const StatBlockPanel = defineAsyncComponent(() => import("@/components/common/statblock/StatBlockPanel.vue"));

defineProps<{ statBlock: NonNullable<Npc["stat_block"]>; name: string }>();
</script>
