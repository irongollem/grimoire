<template>
  <SettingsToggleRow
    label="Hide AI art on my screen"
    description="Library and campaign pictures made by AI are hidden for you only."
    :model-value="hideAiArt"
    @update:model-value="setHideAiArt($event)"
  />
</template>

<script setup lang="ts">
/**
 * Hide AI art (#1178) beside the campaign's AI choice (#1449): under the slider in Settings and in the chooser. It
 * is the viewer's own per-device switch, the same one as the Pictures setting, and never a stop on the slider.
 */
import SettingsToggleRow from "@/components/common/settings/SettingsToggleRow.vue";
import { useHideAiArt } from "@/composables/ai/useHideAiArt";

const { hideAiArt, setHideAiArt } = useHideAiArt();
</script>
