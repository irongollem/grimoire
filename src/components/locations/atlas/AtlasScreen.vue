<template>
  <!-- The DM's Atlas: `AtlasShell` with the DM's table and cards. -->
  <AtlasShell :tab="atlasTabOf(route.query)" :editing="editing">
    <template #places="{ open, pick, fold, unfold }">
      <AtlasPlacesCard :open="open" @select="pick" @fold="fold" @unfold="unfold" />
    </template>

    <template #table="{ setTable, place, index, free, loading, failed, go, openDetails }">
      <AtlasTable
        :ref="setTable"
        :place="place"
        :index="index"
        :free="free"
        :loading="loading"
        :crumb="atlasTabOf(route.query) !== 'notice-boards'"
        @select="go"
        @open-details="openDetails"
      >
        <template #empty>
          <div data-slip class="flex w-max max-w-xs flex-col items-center gap-2 bg-card px-4 py-3 text-center">
            <p v-if="failed" role="alert" class="text-body text-muted-foreground">
              Your places could not be read. Reload the Atlas.
            </p>
            <template v-else>
              <h2 class="text-heading-sm font-bold text-foreground">No locations yet</h2>
              <p class="text-body text-muted-foreground">Chart the lands, cities, and dungeons of your realm.</p>
              <AppButton variant="primary" size="md" label="Add your first location" @click="handleNew" />
            </template>
          </div>
        </template>
      </AtlasTable>
    </template>

    <template #details="{ location, loading, failed, index, inSheet, pick, open }">
      <AtlasDetailsCard
        :location="location"
        :loading="loading"
        :failed="failed"
        :index="index"
        :today-year="todayYear"
        :editing="editing"
        :in-sheet="inSheet"
        @select="pick"
        @open="open"
      />
    </template>
  </AtlasShell>

  <PaywallModal v-model="showPaywall" resource="locations" />
</template>

<script setup lang="ts">
import { computed, watch } from "vue";
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import AtlasDetailsCard from "@/components/locations/atlas/AtlasDetailsCard.vue";
import AtlasPlacesCard from "@/components/locations/atlas/AtlasPlacesCard.vue";
import AtlasShell from "@/components/locations/atlas/AtlasShell.vue";
import AtlasTable from "@/components/locations/atlas/AtlasTable.vue";
import { useCreateGate } from "@/composables/billing/useCreateGate";
import { useBarCreate } from "@/composables/useBarCreate";
import { useBelow } from "@/composables/useBreakpoint";
import { atlasTabOf } from "@/lib/locations/atlasCards";
import { useCampaignStore } from "@/stores/campaign";
import { useLocationsUiStore } from "@/stores/ui/locations";

const ui = useLocationsUiStore();
const route = useRoute();
const router = useRouter();
const { todayYear } = storeToRefs(useCampaignStore());
const belowLg = useBelow("lg");

const editing = computed(() => route.query.edit === "true");

const { showPaywall, handleNew } = useCreateGate("locations", "/locations/new");

// The DM bottom bar's "+" creates what the places card shows. Registered here: a folded card may not be mounted.
useBarCreate(() =>
  atlasTabOf(route.query) === "places"
    ? { label: "New Location", run: handleNew, quick: "location" }
    : { label: "New Notice Board", run: () => router.push("/notice-boards/new") },
);

// A new place is asked for on the map (frame 25), so a list that covers the map steps aside.
watch(() => ui.atlasNewPlace, (asked) => {
  if (asked && belowLg.value) ui.atlasPlacesOpen = false;
});
</script>
