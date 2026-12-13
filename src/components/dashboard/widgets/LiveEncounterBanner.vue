<template>
  <!-- Kept alongside the sidebar's session rail rather than folded into it: at
       barnav widths there is no sidebar, so this is the only place on the
       dashboard that says combat is live. -->
  <RouterLink
    v-if="anyRunning && firstRunning"
    :to="`/encounters/${firstRunning.encounter_id}/run`"
    class="flex items-center gap-3 rounded-lg border border-tone-success/40 bg-tone-success/10 px-4 py-3 hover:bg-tone-success/15 transition-colors"
  >
    <IconLive class="h-4 w-4 text-tone-success animate-pulse shrink-0" />
    <span class="text-heading-sm font-semibold text-tone-success">Encounter in progress</span>
    <span class="text-caption text-tone-success/70 italic flex-1">Round {{ firstRunning.current_round }}</span>
    <span class="text-label text-tone-success">Resume →</span>
  </RouterLink>
  <div v-else class="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
    <!-- Until the fights under way are read, one looks idle, so nothing is said or offered. -->
    <SkeletonBlock v-if="!runningLoaded || isLoading" class="h-9 w-full" />
    <template v-else-if="isError && !options.length">
      <span class="text-body text-destructive">Encounters could not be loaded.</span>
      <AppButton label="Try again" size="sm" variant="destructive" @click="refetch()" />
    </template>
    <template v-else>
      <IconLive class="h-4 w-4 text-muted-foreground shrink-0" />
      <span class="text-heading-sm font-semibold text-foreground">No fight running</span>
      <template v-if="options.length">
        <div class="flex min-w-48 flex-1">
          <EntityCombobox v-model="picked" :options="options" placeholder="Pick an encounter…" />
        </div>
        <template v-if="chosen">
          <AppButton
            v-if="isEncounterUnderway(chosen.id)"
            variant="live"
            size="md"
            label="Resume"
            :to="`/encounters/${chosen.id}/run`"
          />
          <StartFightButton v-else :key="chosen.id" size="md" :encounter-id="chosen.id" :encounter-name="chosen.name" />
        </template>
      </template>
      <AppButton v-else to="/encounters/new" variant="link" size="inline-xs" label="Build an encounter →" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, defineAsyncComponent } from "vue";
import { RouterLink } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import { useQuota } from "@/composables/billing/useQuota";
import { useRunningEncounters } from "@/composables/encounters/useEncounterLive";
import { useEncounters } from "@/composables/encounters/useEncounters";
import { IconLive } from "@/lib/icons";
import { lockedEncounterIds } from "@/lib/encounters/lockedEncounters";

// Only an idle table with encounters to offer needs these, and only the picked one the button.
const EntityCombobox = defineAsyncComponent(() => import("@/components/common/controls/EntityCombobox.vue"));
const StartFightButton = defineAsyncComponent(() => import("@/components/encounters/StartFightButton.vue"));

const { anyRunning, firstRunning, isEncounterUnderway, runningLoaded } = useRunningEncounters();
const { data: encounters, isLoading, isError, refetch } = useEncounters();
const { quota } = useQuota("encounters");

const options = computed(() => {
  const all = encounters.value ?? [];
  const locked = lockedEncounterIds(all, quota.value);
  return all.filter((e) => !e.is_finished && !locked.has(e.id));
});

const picked = ref("");
// Looked up among the offers, so a pick that has since finished, locked or left with its campaign offers nothing.
const chosen = computed(() => options.value.find((e) => e.id === picked.value));
</script>
