<template>
  <span
    class="relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-full border-2 bg-secondary text-label font-bold text-muted-foreground"
    :class="sizeClass"
    :style="{ borderColor: ringColor }"
    aria-hidden="true"
  >
    <img v-if="shownArt(combatant.portrait_url)" :src="shownArt(combatant.portrait_url)!" alt="" class="h-full w-full object-cover" loading="lazy" />
    <template v-else>{{ combatant.name.slice(0, 1).toUpperCase() }}</template>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";
import { DEFAULT_FACTIONS, type FactionColor, type RunCombatant } from "@/types/encounter.types";
import { DEFAULT_TOKEN_RING_COLOR } from "@/lib/tokenRenderer";

/** A round portrait ringed in its faction's colour, the way the token wears it on the map. */
const { combatant, factions, size = "md" } = defineProps<{
  combatant: RunCombatant;
  factions: readonly FactionColor[];
  size?: "sm" | "md";
}>();

const { shownArt } = useHideAiArt();

const ringColor = computed(() => {
  const list = factions.length ? factions : DEFAULT_FACTIONS;
  return list.find((f) => f.id === combatant.faction_id)?.color ?? DEFAULT_TOKEN_RING_COLOR;
});
const sizeClass = computed(() => (size === "sm" ? "size-8" : "size-9"));
</script>
