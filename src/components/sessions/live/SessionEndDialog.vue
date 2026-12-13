<template>
  <AppModal :open="open" size="sm" @close="emit('keep')">
    <ModalHeader title="End the session?" subtitle="Ending closes the session's clock. Combat and quests carry on." :icon="IconStop" tone="primary" />

    <div class="flex shrink-0 flex-col gap-2 px-5 py-4">
      <AppButton variant="primary" size="md" block :disabled="pending" label="End and write the recap" @click="emit('recap')" />
      <AppButton variant="outline" size="md" block :disabled="pending" label="End without notes" @click="emit('plain')" />
      <AppButton variant="subtle" size="md" block label="Keep it running" @click="emit('keep')" />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconStop } from "@/lib/icons";

/**
 * The question behind the running chip's X (#1437): ending is not a mis-click to undo with a toast. Escape and a
 * click beside the panel both mean "keep it running", so only a deliberate choice ends anything. The parent owns the
 * end itself and what follows it.
 */
defineProps<{ open: boolean; pending?: boolean }>();
const emit = defineEmits<{ recap: []; plain: []; keep: [] }>();
</script>
