<template>
  <div class="flex items-center gap-2">
    <AppButton
      v-if="!finished && underway"
      variant="live"
      size="md"
      label="Resume"
      :to="`/encounters/${encounterId}/run`"
    />
    <StartFightButton v-else-if="!finished" size="md" :encounter-id="encounterId" :encounter-name="encounterName" />
    <AppButton
      variant="subtle"
      size="md"
      label="Edit"
      :icon="compact ? IconEdit : undefined"
      :collapse-label-on-mobile="compact"
      :to="`/encounters/${encounterId}?edit=true`"
    />
  </div>
</template>

<script setup lang="ts">
/** What an encounter offers from the list (#1437), the same on its card and its row. A locked one gets none. */
import AppButton from "@/components/common/controls/AppButton.vue";
import StartFightButton from "@/components/encounters/StartFightButton.vue";
import { IconEdit } from "@/lib/icons";

const { compact = false } = defineProps<{
  encounterId: string;
  encounterName: string;
  underway: boolean;
  finished: boolean;
  /** A row has less room than a card: on a phone Edit is its icon alone. */
  compact?: boolean;
}>();
</script>
