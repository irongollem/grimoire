<template>
  <AppButton
    v-if="combatant.type === 'monster'"
    variant="tinted"
    :tone="revealTone(combatant.reveal_state)"
    :emphasis="hidden ? 'strong' : 'solid'"
    size="icon-xs"
    class="rounded-full"
    :icon="hidden ? IconHide : IconReveal"
    :tooltip="revealBtnTitle(combatant.reveal_state)"
    :aria-label="revealBtnTitle(combatant.reveal_state)"
    @click.stop="handleCycleReveal"
  />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconHide, IconReveal } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useRunnerCombatant } from "@/composables/encounters/useRunnerCombatant";
import type { RunCombatant } from "@/types/encounter.types";

/** The round hide/show button on a monster's portrait corner. Position it from the caller. */
const { combatant } = defineProps<{ combatant: RunCombatant }>();

const { revealTone, revealBtnTitle, handleCycleReveal } = useRunnerCombatant(() => combatant);
const hidden = computed(() => combatant.reveal_state === "hidden" || !combatant.reveal_state);
</script>
