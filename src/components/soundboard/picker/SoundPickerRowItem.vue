<template>
  <li class="flex flex-wrap items-start gap-x-3 gap-y-2 py-3">
    <component :is="icon" v-if="icon" class="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <div class="min-w-0 flex-1 basis-40">
      <p class="text-body font-semibold break-words text-foreground">{{ title }}</p>
      <p class="text-caption break-words text-muted-foreground">{{ detail }}</p>
      <p v-if="blockedReason" class="text-caption text-muted-foreground italic">{{ blockedReason }}</p>
    </div>
    <div class="ml-auto flex shrink-0 items-center gap-2">
      <AppButton
        v-if="listenable && !blockedReason"
        variant="outline"
        size="sm"
        :icon="playing || loading ? IconStop : IconPlay"
        :label="loading ? 'Loading…' : playing ? 'Stop' : 'Listen'"
        :aria-label="loading ? `Cancel listening to ${title}` : playing ? `Stop ${title}` : `Listen to ${title}`"
        data-testid="sound-picker-listen"
        @click="emit('listen')"
      />
      <AppButton
        :variant="current ? 'ghost' : 'primary'"
        size="sm"
        :label="current ? 'In use' : 'Use this'"
        :aria-label="current ? `${title}, in use` : `Use ${title}`"
        :disabled="current"
        data-testid="sound-picker-use"
        @click="emit('pick')"
      />
    </div>
  </li>
</template>

<script setup lang="ts">
/**
 * One choice in a sound picker: what it is, a way to hear it, and a way to take it.
 * While a listen loads the button stays live (not `loading`, which makes a button inert)
 * so a second press cancels a slow load.
 */
import type { Component } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconPlay, IconStop } from "@/lib/icons";

const {
  title,
  detail,
  icon,
  current = false,
  listenable = false,
  playing = false,
  loading = false,
  blockedReason = null,
} = defineProps<{
  title: string;
  detail: string;
  icon?: Component;
  current?: boolean;
  listenable?: boolean;
  playing?: boolean;
  loading?: boolean;
  /** Said in words in place of the Listen button. */
  blockedReason?: string | null;
}>();
const emit = defineEmits<{ listen: []; pick: [] }>();
</script>
