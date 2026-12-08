<template>
  <MobileSheet :open="open" show-until="lg" @update:open="(value) => !value && emit('close')">
    <!-- MobileSheet's panel takes no class, so the dashed gilt edge (the deck's "editing" mark) is drawn on the first element of the content. -->
    <div class="-mx-4 mb-3 border-t-3 border-dashed border-deck-editing" aria-hidden="true" />
    <header class="mb-3 flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="truncate font-cinzel text-heading-sm font-bold text-foreground">{{ padName }}</h2>
        <p class="text-caption text-muted-foreground">{{ laneName }}, row {{ row }} · changes save as you go</p>
      </div>
      <AppButton variant="tinted" tone="primary" size="sm" label="Done" @click="emit('close')" />
    </header>
    <PadQuickEditor
      :pad-id="padId"
      layout="sheet"
      effect-style="chips"
      :limited="limited"
      @more="emit('more')"
      @removed="emit('close')"
    />
    <p v-if="limited" class="mt-3 text-caption text-muted-foreground">
      Held while the deck is locked, only Volume and Sounds like open; how it plays waits until you unlock.
    </p>
  </MobileSheet>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import PadQuickEditor from "./PadQuickEditor.vue";

const { open, padId, padName, laneName, row, limited = false } = defineProps<{
  open: boolean;
  padId: string;
  padName: string;
  laneName: string;
  /** One-based row number shown to the DM. */
  row: number;
  limited?: boolean;
}>();
const emit = defineEmits<{ close: []; more: [] }>();
</script>
