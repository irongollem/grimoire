<template>
  <!-- The Pins tool's places still to be put on the map (#958): pick one, then click where it stands. -->
  <section data-slip class="flex max-h-48 max-w-full flex-wrap items-center gap-1.5 overflow-y-auto bg-card px-3 py-2" aria-label="Places not on this map">
    <template v-if="placing">
      <IconLocation class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span class="text-caption text-primary">Click the map to place <strong>{{ placing.name }}</strong></span>
      <AppButton variant="ghost" size="inline-xs" label="Cancel" @click="placingChildId = null" />
    </template>
    <template v-else>
      <span class="shrink-0 text-label-lg text-muted-foreground">Unplaced:</span>
      <AppButton
        v-for="child in unplaced"
        :key="child.id"
        variant="subtle"
        size="xs"
        class="gap-1.5 border-dashed"
        :title="child.parent_chain?.length ? `In ${child.parent_chain.join(' › ')}` : undefined"
        @click="placingChildId = child.id"
      >
        <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: LOCATION_TYPE_COLORS[child.location_type] }" />
        <span class="text-caption text-foreground">{{ child.name }}</span>
        <span v-if="child.parent_chain?.length" class="text-caption-sm text-muted-foreground italic">· {{ child.parent_chain.join(" › ") }}</span>
      </AppButton>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { IconLocation } from "@/lib/icons";
import { LOCATION_TYPE_COLORS, type LocationType } from "@/types/location.types";

const { candidates, unplaced } = defineProps<{
  candidates: ReadonlyArray<{ id: string; name: string }>;
  unplaced: ReadonlyArray<{ id: string; name: string; location_type: LocationType; parent_chain?: string[] }>;
}>();

const placingChildId = defineModel<string | null>({ required: true });
const placing = computed(() => candidates.find((c) => c.id === placingChildId.value) ?? null);
</script>
