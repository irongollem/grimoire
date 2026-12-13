<template>
  <div v-if="statBlock" class="flex flex-col gap-4">
    <!-- The name signs the public chat roll, so a disguised NPC rolls as who the players think they see. -->
    <StatBlockPanel :sb="statBlock" :name="getNpcDisplayName(npc) ?? '???'" />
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
import { computed, defineAsyncComponent } from "vue";
import TraitList from "@/components/common/statblock/TraitList.vue";
import SpellcastingList from "@/components/common/statblock/SpellcastingList.vue";
import { getNpcDisplayName } from "@/lib/npcDisplay";
import type { Npc } from "@/types/npc.types";

// Fetched when first drawn: it brings the tactics rules with it, which the rest of an NPC's sheet never reads.
const StatBlockTacticsSummary = defineAsyncComponent(() => import("@/components/common/statblock/StatBlockTacticsSummary.vue"));
// The stat block too: it is its own chunk (the bestiary and Wild Shape share it).
const StatBlockPanel = defineAsyncComponent(() => import("@/components/common/statblock/StatBlockPanel.vue"));

const props = defineProps<{
  npc: Pick<Npc, "name" | "stat_block" | "disguise_name" | "disguise_portrait_url" | "is_revealed"> & { unmasked_at?: string | null };
}>();
const statBlock = computed(() => props.npc.stat_block);
</script>
