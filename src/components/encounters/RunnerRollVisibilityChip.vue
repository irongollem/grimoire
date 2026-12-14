<template>
  <AppButton
    v-if="hidden"
    variant="tinted"
    tone="caution"
    emphasis="soft"
    size="sm"
    :icon="IconHide"
    label="Rolls hidden"
    :tooltip="TOOLTIP"
    :aria-pressed="true"
    data-testid="roll-visibility"
    @click="toggle"
  />
  <AppButton
    v-else
    variant="outline"
    size="sm"
    :icon="IconReveal"
    label="Players see rolls"
    :tooltip="TOOLTIP"
    :aria-pressed="false"
    data-testid="roll-visibility"
    @click="toggle"
  />
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { useRunnerRollVisibility } from "@/composables/encounters/useRunnerRollVisibility";
import { IconHide, IconReveal } from "@/lib/icons";

const TOOLTIP = "Rolls you make here are not posted to the chat.";
const { hidden, toggle } = useRunnerRollVisibility();
</script>
