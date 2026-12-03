<template>
  <!--
    Whether a memory is always remembered (#1021): the pin, and one quiet word for how the character holds it now.
    A pinned memory is sent to the character however old it is. An unpinned one the summary has already folded in
    reaches the character only through the summary, which is why the pin matters there; that is said, not hidden.
  -->
  <span class="inline-flex items-center gap-1" data-testid="memory-pin">
    <AppButton
      variant="ghost"
      size="icon-xs"
      tone="caution"
      :icon="IconPin"
      label=""
      :active="keystone"
      :aria-pressed="keystone"
      :disabled="disabled"
      :aria-label="keystone ? 'Always remembered. Unpin this line' : 'Pin this line so it is always remembered'"
      @click="emit('toggle', !keystone)"
    />
    <span v-if="keystone" class="text-caption font-semibold text-tone-caution" data-testid="memory-pin-state">Always remembered</span>
    <span v-else-if="inSummary" class="text-caption italic text-muted-foreground" data-testid="memory-pin-state">In the summary</span>
  </span>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconPin } from "@/lib/icons";

const { keystone, inSummary = false, disabled = false } = defineProps<{
  keystone: boolean;
  /** Folded into the summary and not pinned (`isInSummary`). */
  inSummary?: boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ toggle: [keystone: boolean] }>();
</script>
