<template>
  <div class="flex flex-col gap-2">
    <div v-if="boards.length" class="flex flex-wrap gap-2">
      <RouterLink
        v-for="p in boards"
        :key="p.id"
        :to="`/notice-boards/${p.notice_board_id}`"
        class="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 transition-colors hover:border-primary/50"
      >
        <IconNoticeBoard class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span class="max-w-48 truncate text-caption text-foreground">{{ p.notice_board?.name ?? "???" }}</span>
      </RouterLink>
    </div>
    <p v-else class="text-caption italic text-muted-foreground">No notice board hangs here.</p>
    <div>
      <AppButton
        variant="ghost"
        size="inline-xs"
        label="+ New notice board here"
        :to="`/notice-boards/new?at=${encodeURIComponent(locationId)}`"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * The notice boards hanging at one place (frame Craft.png card 3: a place's page lists
 * its boards with "+ New notice board here"). A board is a `notice_board` row of
 * `location_placements`; "Prepared Here" still lists it too, with its note and remove
 * controls, so this is the quick way in and out, not a second store.
 */
import { computed } from "vue";
import { RouterLink } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useLocationPlacements } from "@/composables/locations/useLocationPlacements";
import { IconNoticeBoard } from "@/lib/icons";
import { placementKind } from "@/types/locationPlacement.types";

const props = defineProps<{ locationId: string }>();

const { data: placements } = useLocationPlacements(computed(() => props.locationId));
const boards = computed(() => (placements.value ?? []).filter((p) => placementKind(p) === "notice_board"));
</script>
