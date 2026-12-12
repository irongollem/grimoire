<template>
  <AppModal :open="open" size="md" label="Pad settings" @close="emit('close')">
    <div class="p-4">
      <PadSettingsPanel :pad-id="padId" :controls="controls" @close="emit('close')" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import AppModal from "@/components/common/overlays/AppModal.vue";
import type { DeckControls } from "@/lib/audio/deck/deckSurface";
import PadSettingsPanel from "./PadSettingsPanel.vue";

const { open, padId, controls } = defineProps<{ open: boolean; padId: string; controls: DeckControls }>();
const emit = defineEmits<{ close: [] }>();
</script>
