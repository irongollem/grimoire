<template>
  <!-- Frame 19: Up and the breadcrumb, the level's name and what is inside it, its rows, then "N more". -->
  <AtlasTree
    v-if="isFiltered"
    :index="index"
    :expanded="NO_EXPANDED"
    :selected-id="selectedId"
    :matches="matches"
    :text-only-ids="textOnlyIds"
    :is-filtered="true"
    :total-count="totalCount"
    :today-year="todayYear"
    :party-place-id="partyPlaceId"
    :new-ids="newIds"
    drill
    @select="$emit('select', $event)"
  />
  <div v-else class="flex flex-col gap-2 pb-2" data-testid="phone-list">
    <div v-if="canGoUp" class="flex items-center gap-2">
      <AppButton
        variant="outline"
        size="md"
        :icon="IconChevronLeft"
        :label="parent ? parent.name || 'Unnamed Location' : 'All places'"
        class="max-w-1/2 min-w-0 shrink-0"
        data-testid="phone-list-up"
        @click="up"
      />
      <p class="min-w-0 truncate text-caption text-muted-foreground" data-testid="phone-list-trail">
        {{ trail.map((loc) => loc.name || "Unnamed Location").join(" › ") }}
      </p>
    </div>

    <div class="flex items-baseline justify-between gap-2">
      <!-- The level's own place: tapping its name opens it, the way a row's name does. -->
      <AppButton
        v-if="levelPlace"
        variant="ghost"
        size="md"
        class="-ml-2 min-w-0 justify-start text-heading-sm font-bold"
        :label="levelPlace.name || 'Unnamed Location'"
        :aria-label="`Open ${levelPlace.name || 'Unnamed Location'}`"
        data-testid="phone-list-level"
        @click="$emit('select', levelPlace.id)"
      />
      <h2 v-else class="py-2 text-heading-sm font-bold text-foreground">All places</h2>
      <span class="shrink-0 text-caption text-muted-foreground tabular-nums">{{ insideLabel }}</span>
    </div>

    <p v-if="!rows.length" class="py-4 text-body text-muted-foreground italic">No places inside yet.</p>
    <ul v-else class="flex flex-col">
      <li v-for="row in shown" :key="row.loc.id">
        <AtlasTreeRow
          :row="row"
          :expanded="false"
          :window-ids="windowIds"
          :party-place-id="partyPlaceId"
          :selected="row.loc.id === selectedId"
          :is-new="newIds?.has(row.loc.id)"
          :out-of-era="isLocationOutOfEra(row.loc, todayYear)"
          drill
          @select="$emit('select', $event)"
          @toggle="drill"
        />
      </li>
    </ul>
    <AppButton
      v-if="more"
      variant="link"
      size="inline-touch"
      class="self-start"
      :label="`${more} more`"
      data-testid="phone-list-more"
      @click="showAll"
    />

  </div>
</template>

<script setup lang="ts">
/**
 * The place list on a phone (#1460, design 13 frame 19, README "Phone: the list is a full screen, one level at a
 * time"). Where the card shows a tree, this shows one level of it: a chevron goes into a place, "Up" goes out, a
 * name opens the place. Searching or filtering is the same flat list as the card's, which has no levels.
 */
import { computed, toRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AtlasTree from "@/components/locations/atlas/AtlasTree.vue";
import AtlasTreeRow from "@/components/locations/atlas/AtlasTreeRow.vue";
import { useAtlasPhoneList } from "@/composables/locations/useAtlasPhoneList";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { IconChevronLeft } from "@/lib/icons";
import { isLocationOutOfEra } from "@/lib/locations/era";
import type { AtlasIndex } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

const { index, selectedId, isFiltered, totalCount } = defineProps<{
  index: AtlasIndex;
  selectedId: string | null;
  matches: LocationSummary[];
  textOnlyIds?: ReadonlySet<string>;
  isFiltered: boolean;
  totalCount: number;
  todayYear: number;
  partyPlaceId?: string | null;
  newIds?: ReadonlySet<string>;
}>();

defineEmits<{ select: [id: string] }>();

const NO_EXPANDED: ReadonlySet<string> = new Set();
const windowIds = useAtlasSource().useWindowPlaceIds();
const { levelPlace, parent, canGoUp, trail, rows, shown, more, showAll, drill, up } = useAtlasPhoneList(
  toRef(() => index),
  toRef(() => selectedId),
);

const insideLabel = computed(() =>
  levelPlace.value ? `${index.descendantCount.get(levelPlace.value.id) ?? 0} inside` : `${totalCount} places`,
);
</script>
