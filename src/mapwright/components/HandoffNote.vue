<template>
  <!-- A town inside a rolled land (decision 12): what the land gave it, and the way to cut it loose or back. -->
  <div class="flex flex-col items-start gap-2 rounded-md border border-border bg-muted/30 p-3">
    <p class="text-body">{{ loose ? `On its own: nothing here comes from ${host}.` : line }}</p>
    <p v-if="changed && !loose" class="text-caption text-muted-foreground">
      {{ host }}'s map has changed here since this town was kept. Nothing is replaced until you keep.
    </p>
    <AppButton
      variant="outline"
      size="sm"
      :label="loose ? `Follow ${host} again` : `Cut loose from ${host}`"
      :disabled="disabled"
      @click="$emit('toggle')"
    />
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";

defineProps<{ host: string; line: string; loose: boolean; changed: boolean; disabled: boolean }>();
defineEmits<{ toggle: [] }>();
</script>
