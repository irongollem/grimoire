<template>
  <!--
    The player's places card (#1460, frame 15): the DM's frame and list over the places revealed to them, with their
    favourites pinned on top. No tabs, no create.
  -->
  <AtlasPlacesFrame
    v-model:search="search"
    v-model:type="type"
    :open="open"
    :count="isLoading || isError ? null : places.length"
    :phone="phone"
    :width="ui.atlasPlacesWidth"
    :has-active-filters="playerUi.playerLocationsHasActiveFilters"
    @fold="emit('fold')"
    @unfold="emit('unfold')"
    @clear="playerUi.resetPlayerLocationsFilters()"
    @submit="openFirstMatch"
  >
    <AtlasPlacesList
      :index="index"
      :matches="matches"
      :text-only-ids="textOnlyIds"
      :is-filtered="playerUi.playerLocationsHasActiveFilters"
      :total-count="places.length"
      :today-year="todayYear"
      :party-place-id="partyPlaceId"
      :new-ids="newIds"
      :phone="phone"
      :loading="isLoading"
      :failed="isError"
      @select="emit('select', $event)"
    >
      <template #empty>
        <p class="py-8 text-center text-body text-muted-foreground italic">
          Your DM hasn't shared any locations with the party.
        </p>
      </template>
      <template #pinned>
        <section
          v-if="!playerUi.playerLocationsHasActiveFilters && favourites.length"
          class="mb-1.5 flex flex-col gap-1 border-b border-border pb-1.5"
          data-testid="atlas-favourites"
        >
          <h2 class="text-label font-bold text-muted-foreground">Favourites</h2>
          <ul class="flex flex-col gap-0.5">
            <li v-for="row in favourites" :key="row.loc.id">
              <AtlasTreeRow
                :row="row"
                :expanded="false"
                :show-expander="false"
                :window-ids="windowIds"
                :party-place-id="partyPlaceId"
                :selected="row.loc.id === ui.locationsSelectedId"
                :out-of-era="isLocationOutOfEra(row.loc, todayYear)"
                :is-new="newIds.has(row.loc.id)"
                :drill="phone"
                @select="emit('select', $event)"
              />
            </li>
          </ul>
        </section>
      </template>
    </AtlasPlacesList>
  </AtlasPlacesFrame>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { storeToRefs } from "pinia";
import AtlasPlacesFrame from "@/components/locations/atlas/AtlasPlacesFrame.vue";
import AtlasPlacesList from "@/components/locations/atlas/AtlasPlacesList.vue";
import AtlasTreeRow from "@/components/locations/atlas/AtlasTreeRow.vue";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { useAtlasSearch } from "@/composables/locations/useAtlasSearch";
import { unreadIdsOf, useMyUnread } from "@/composables/player/useMyUnread";
import { usePlayerFavourites } from "@/composables/player/usePlayerFavourites";
import { useBelow } from "@/composables/useBreakpoint";
import { isLocationOutOfEra } from "@/lib/locations/era";
import { buildAtlasIndex, type AtlasRow } from "@/lib/locations/tree";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";
import { usePlayerUiStore } from "@/stores/ui/player";

defineProps<{ open: boolean }>();
const emit = defineEmits<{ select: [id: string]; fold: []; unfold: [] }>();

const phone = useBelow("lg");
const ui = useLocationsUiStore();
const playerUi = usePlayerUiStore();
const { playerLocationsSearch: search, playerLocationsFilterType: type } = storeToRefs(playerUi);
const { todayYear } = storeToRefs(useCampaignStore());

const source = useAtlasSource();
const { data, isLoading, isError } = source.usePlaces();
const places = computed(() => data.value ?? []);
const index = computed(() => buildAtlasIndex(places.value));
const partyPlaceId = source.usePartyPlaceId();
const windowIds = source.useWindowPlaceIds();

// Tags are the DM's own labels and are shown to players nowhere, so a search does not answer to them either.
const searchable = computed(() => places.value.map((place) => ({ ...place, tags: [] })));
const { matches, textOnlyIds, firstMatchId } = useAtlasSearch(searchable, search, type);
function openFirstMatch() {
  const id = firstMatchId();
  if (id) emit("select", id);
}

const { data: unread } = useMyUnread();
const newIds = computed(() => unreadIdsOf(unread.value, "location"));

const { favouriteIds } = usePlayerFavourites("location");
const favourites = computed<AtlasRow[]>(() =>
  places.value
    .filter((place) => favouriteIds.value.has(place.id))
    .map((loc) => ({ loc, depth: 0, hasChildren: false, descendantCount: index.value.descendantCount.get(loc.id) ?? 0 })),
);
</script>
