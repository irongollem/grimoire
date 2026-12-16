<template>
  <DashboardWidget
    title="To flesh out"
    tone="caution"
    :count="total || null"
    :loading="isLoading"
    :empty="!rows.length"
  >
    <template #empty>
      <!-- A failed read is not "everything is written". -->
      <template v-if="failed">
        <p class="text-body text-destructive">NPCs and places could not be loaded.</p>
        <AppButton class="mt-2" label="Retry" size="sm" variant="destructive" @click="retry" />
      </template>
      <p v-else class="text-body text-muted-foreground italic">Every NPC and place has something written down.</p>
    </template>
    <div class="divide-y divide-border">
      <RouterLink
        v-for="row in rows"
        :key="`${row.kind}:${row.id}`"
        :to="row.kind === 'npc' ? `/npcs/${row.id}` : `/locations/${row.id}`"
        class="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/30 transition-colors group"
      >
        <p class="min-w-0 flex-1 truncate text-heading-xs font-semibold text-foreground group-hover:text-primary transition-colors">
          {{ row.name || "Unnamed" }}
        </p>
        <span class="shrink-0 text-caption text-muted-foreground">{{ row.kind === "npc" ? "NPC" : "Place" }}</span>
      </RouterLink>
    </div>
  </DashboardWidget>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useBareLocationCandidates } from "@/composables/locations/useBareLocations";
import { useBareNpcCandidates } from "@/composables/npcs/useBareNpcs";
import { deriveBareRecords } from "@/lib/dashboard/bareRecords";
import DashboardWidget from "../DashboardWidget.vue";

const npcs = useBareNpcCandidates();
const places = useBareLocationCandidates();

const isLoading = computed(() => npcs.isLoading.value || places.isLoading.value);
const failed = computed(
  () => (npcs.isError.value && !npcs.data.value) || (places.isError.value && !places.data.value),
);

/** Nothing until both kinds are in: one alone would give a wrong total. */
const bare = computed(() =>
  npcs.data.value && places.data.value
    ? deriveBareRecords(npcs.data.value, places.data.value)
    : { rows: [], total: 0 },
);
const rows = computed(() => bare.value.rows);
const total = computed(() => bare.value.total);

function retry(): void {
  void npcs.refetch();
  void places.refetch();
}
</script>
