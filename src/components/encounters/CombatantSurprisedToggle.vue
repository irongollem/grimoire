<template>
  <AppButton
    v-if="combatant.surprised"
    variant="tinted"
    tone="caution"
    :size="variant === 'chip' ? 'xs' : 'md'"
    :block="variant === 'button'"
    :label="variant === 'chip' ? '✦ Surprised ×' : '✦ Surprised (tap to clear)'"
    tooltip="Surprised: click to remove"
    @click.stop="store.toggleSurprised(combatant.instance_id)"
  />
  <AppButton
    v-else-if="store.round === 1"
    :variant="variant === 'chip' ? 'subtle' : 'outline'"
    :size="variant === 'chip' ? 'xs' : 'md'"
    :block="variant === 'button'"
    :label="variant === 'chip' ? '✦?' : 'Mark as surprised'"
    tooltip="Mark as surprised"
    @click.stop="store.toggleSurprised(combatant.instance_id)"
  />
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

/**
 * Surprise is decided at the top of the fight, so it can be set in round 1 only.
 * A creature already surprised keeps its clear control in every round, or a
 * surprised mark set in round 1 could never be taken off.
 */
const { combatant, variant = "chip" } = defineProps<{
  combatant: RunCombatant;
  variant?: "chip" | "button";
}>();

const store = useEncounterRunStore();
</script>
