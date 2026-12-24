<template>
  <!-- "Travel" (design 13, frame 24): the ways out of a site or a room, how far the party is, roads, related places. -->
  <div :key="location.id" class="flex flex-col gap-3">
    <!-- Below lg the journey leads (frame 29) and the ways out follow the roads; from lg up the desk order (frame 24) holds. -->
    <section v-if="isInterior || isSite" data-travel="ways-out" class="order-2 flex flex-col gap-2 lg:order-1">
      <h3 class="flex items-baseline justify-between text-body font-semibold text-foreground">
        Ways out
        <span class="text-caption tabular-nums text-muted-foreground">{{ wayCount }}</span>
      </h3>
      <SiteWaysOutPanel
        :site-id="isInterior && location.parent_id ? location.parent_id : location.id"
        :room-id="isInterior ? location.id : undefined"
        :site-name="siteName"
        :spaces="spaces"
        hide-header
        editable
      />
      <template v-if="isSite">
        <AppButton
          variant="outline"
          size="sm"
          class="self-start"
          :icon="IconLocation"
          label="Place it on the plan"
          :to="mapEditorRoute(location.id, 'zoning')"
        />
      </template>
    </section>

    <!-- A room has doors, not roads, and only the open campaign's places are on its roads (#1222). -->
    <div v-if="hasRoads" data-travel="journey" class="order-1 flex flex-col gap-3 lg:order-2">
      <LocationJourney :location-id="location.id" />
      <section class="flex flex-col gap-2">
        <h3 class="flex items-baseline justify-between text-body font-semibold text-foreground">
          Roads from here
          <span class="text-caption tabular-nums text-muted-foreground">{{ roadCount }}</span>
        </h3>
        <LocationRoadsPanel :location-id="location.id" />
      </section>
    </div>

    <PlaceDrawer v-if="related.length" id="related" tab="travel" title="Related places" :count="related.length" class="order-3">
      <PlaceCutList v-slot="{ shown }" cut-key="related" :items="related" :match="matchName">
        <PlaceRow
          v-for="rel in shown"
          :key="rel.id"
          :name="rel.name"
          :dot="LOCATION_TYPE_COLORS[rel.location_type]"
          :meta="LOCATION_TYPE_LABELS[rel.location_type].toLowerCase()"
          :to="placeRoute(rel.id)"
        />
      </PlaceCutList>
    </PlaceDrawer>
  </div>
</template>

<script setup lang="ts">
import AppButton from "@/components/common/controls/AppButton.vue";
import LocationJourney from "@/components/locations/place/LocationJourney.vue";
import LocationRoadsPanel from "@/components/locations/place/LocationRoadsPanel.vue";
import PlaceDrawer from "@/components/locations/place/PlaceDrawer.vue";
import PlaceCutList from "@/components/locations/place/tabs/PlaceCutList.vue";
import PlaceRow from "@/components/locations/place/tabs/PlaceRow.vue";
import SiteWaysOutPanel from "@/components/locations/site/SiteWaysOutPanel.vue";
import { usePlaceSections } from "@/composables/locations/usePlaceSections";
import { IconLocation } from "@/lib/icons";
import { mapEditorRoute, placeRoute } from "@/lib/locations/placeRoute";
import { LOCATION_TYPE_COLORS, LOCATION_TYPE_LABELS, type Location } from "@/types/location.types";

const { location } = defineProps<{ location: Location }>();
const { related, spaces, siteName, hasRoads, isSite, isInterior, wayCount, roadCount } = usePlaceSections(() => location);

const matchName = (row: { name: string }, needle: string) => row.name.toLowerCase().includes(needle);
</script>
