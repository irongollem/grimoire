<template>
  <!--
    The player's table (#1460, frames 15, 20, 21 and 22): the DM's table read only. Measure and zoom are its tools; a
    place with no shared map above it is the blank chart, with nothing on it.
  -->
  <AtlasTableView
    ref="tableView"
    :table="table"
    :index="index"
    :free="free"
    :loading="loading"
    :controls="!uncharted"
    @open-details="emit('open-details')"
  >
    <template #empty><slot name="empty" /></template>

    <template v-if="view?.plan" #layers>
      <div class="pointer-events-none absolute inset-0" data-testid="walked-plan">
        <PlayerSitePlan :plan="view.plan" :lit-space-id="view.litRoomId" />
      </div>
    </template>

    <template v-if="uncharted" #slips>
      <p data-slip class="bg-card px-6 py-3 text-center text-body text-foreground italic">
        Uncharted. No map of this has been shared yet.
      </p>
    </template>
  </AtlasTableView>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import AtlasTableView from "@/components/locations/atlas/AtlasTableView.vue";
import PlayerSitePlan from "@/components/player/PlayerSitePlan.vue";
import { useAtlasPlayerTable } from "@/composables/locations/useAtlasPlayerTable";
import type { Insets } from "@/lib/locations/mapPose";
import type { AtlasIndex } from "@/lib/locations/tree";
import { unchartedStack } from "@/lib/locations/uncharted";
import type { Location } from "@/types/location.types";

const { place, index, free, loading = false } = defineProps<{
  place: Location | null;
  index: AtlasIndex;
  free: Insets;
  loading?: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; "open-details": [] }>();

const tableView = useTemplateRef<InstanceType<typeof AtlasTableView>>("tableView");
const table = useAtlasPlayerTable({
  place: () => place,
  index: () => index,
  free: () => tableView.value?.mapFree ?? free,
  frameSize: () => ({ width: tableView.value?.width ?? 0, height: tableView.value?.height ?? 0 }),
  frameOrigin: () => tableView.value?.root?.getBoundingClientRect(),
  frame: computed(() => tableView.value?.frame ?? null),
  pinsLayer: computed(() => tableView.value?.pinsLayer ?? null),
  select: (id) => emit("select", id),
});
const { view } = table;

const chart = unchartedStack().primary?.url;
const uncharted = computed(() => view.value?.stack.primary?.url === chart);

defineExpose({ travelTo: table.travelTo });
</script>
