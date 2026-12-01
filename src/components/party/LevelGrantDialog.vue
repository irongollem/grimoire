<template>
  <AppModal :open="open" size="md" @close="emit('close')">
    <ModalHeader title="Level up" @close="emit('close')" />
    <div class="min-h-0 overflow-y-auto">
      <LevelGrantTool />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import LevelGrantTool from "@/components/party/LevelGrantTool.vue";

/** The level-up tool (#1298) in a dialog, opened from the Party screen. */
defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: [] }>();
</script>
