<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex items-center justify-between gap-2 pb-2">
      <p class="truncate text-caption text-muted-foreground italic">
        {{ countLabel }}
      </p>
      <AppButton
        v-if="!isFiltered && expanded.size > 0"
        variant="link"
        size="inline-xs"
        label="Collapse all"
        @click="$emit('collapse-all')"
      />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto pr-1">
      <p
        v-if="isFiltered && !matches.length"
        class="py-8 text-center text-body text-muted-foreground italic"
      >
        No places match your filters.
      </p>

      <!--
        A filtered tree is a contradiction: hiding a branch that contains a
        match makes the match unreachable, and keeping every ancestor visible
        just to hold one leaf buries it. So searching flattens to matches, the
        same behaviour the player atlas already has.
      -->
      <ul v-else-if="isFiltered" class="flex flex-col gap-0.5">
        <li v-for="loc in matches" :key="loc.id">
          <AtlasTreeRow
            :row="flatRow(loc)"
            :expanded="false"
            :window-ids="windowIds"
            :party-place-id="partyPlaceId"
            :drill="drill"
            :show-expander="!drill"
            :selected="loc.id === selectedId"
            :is-new="newIds.has(loc.id)"
            :out-of-era="isLocationOutOfEra(loc, todayYear)"
            @select="$emit('select', $event)"
            @toggle="$emit('toggle', $event)"
          />
          <p
            v-if="subLineOf(loc)"
            class="truncate pl-7 text-caption-sm text-muted-foreground/70 italic"
          >
            {{ subLineOf(loc) }}
          </p>
        </li>
      </ul>

      <ul v-else class="flex flex-col gap-0.5">
        <li v-for="row in rows" :key="row.loc.id">
          <AtlasTreeRow
            :row="row"
            :expanded="expanded.has(row.loc.id)"
            :window-ids="windowIds"
            :party-place-id="partyPlaceId"
            :selected="row.loc.id === selectedId"
            :is-new="newIds.has(row.loc.id)"
            :out-of-era="isLocationOutOfEra(row.loc, todayYear)"
            @select="$emit('select', $event)"
            @toggle="$emit('toggle', $event)"
          />
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AtlasTreeRow from "@/components/locations/atlas/AtlasTreeRow.vue";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { isLocationOutOfEra } from "@/lib/locations/era";
import { visibleRows } from "@/lib/locations/tree";
import type { AtlasIndex, AtlasRow } from "@/lib/locations/tree";
import type { LocationSummary } from "@/types/location.types";

const {
  index,
  expanded,
  selectedId,
  matches,
  textOnlyIds = new Set<string>(),
  isFiltered,
  totalCount,
  todayYear,
  partyPlaceId = null,
  drill = false,
  newIds = new Set<string>(),
} = defineProps<{
  index: AtlasIndex;
  expanded: ReadonlySet<string>;
  selectedId: string | null;
  /** Flat match list, best match first, used only while a filter is active. */
  matches: LocationSummary[];
  /** Matches found only in a place's description or notes. */
  textOnlyIds?: ReadonlySet<string>;
  isFiltered: boolean;
  totalCount: number;
  todayYear: number;
  /** The place the party is in; its row carries the "party" chip (frame 03). */
  partyPlaceId?: string | null;
  /** The phone list's search results: rows are thumb sized (a result has no places to drill into, flattened). */
  drill?: boolean;
  /** Places revealed to this reader and not yet read; their rows carry the new dot. */
  newIds?: ReadonlySet<string>;
}>();

defineEmits<{
  select: [id: string];
  toggle: [id: string];
  "collapse-all": [];
}>();

const windowIds = useAtlasSource().useWindowPlaceIds();

const rows = computed(() => visibleRows(index, expanded));

const countLabel = computed(() =>
  isFiltered
    ? `${matches.length} of ${totalCount} places`
    : `${totalCount} place${totalCount === 1 ? "" : "s"}`,
);

/** Matches render without nesting, so depth and expansion are flattened away. */
function flatRow(loc: LocationSummary): AtlasRow {
  return {
    loc,
    depth: 0,
    hasChildren: false,
    descendantCount: index.descendantCount.get(loc.id) ?? 0,
  };
}

/** Why the row is listed and where it sits; null when there is nothing to add. */
function subLineOf(loc: LocationSummary): string | null {
  const parent = loc.parent_id ? index.byId.get(loc.parent_id)?.name : undefined;
  const parts = [
    parent ? `in ${parent}` : null,
    textOnlyIds.has(loc.id) ? "mentioned in its text" : null,
  ].filter((part) => part !== null);
  return parts.length ? parts.join(" · ") : null;
}
</script>
