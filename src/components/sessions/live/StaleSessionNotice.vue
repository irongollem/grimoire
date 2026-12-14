<template>
  <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-tone-caution" data-test="stale-session-notice">
    <span>{{ runningSinceLabel(startedAt) }}.</span>
    <AppButton variant="link" size="inline-xs" label="End it" @click="emit('end')" />
  </p>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import { runningSinceLabel } from "@/lib/sessions/staleSession";

/** The one gentle notice for a session left running past `STALE_SESSION_HOURS`; "End it" opens `SessionEndDialog`. */
defineProps<{ startedAt: string }>();
const emit = defineEmits<{ end: [] }>();
</script>
