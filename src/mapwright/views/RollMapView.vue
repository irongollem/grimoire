<template>
  <div v-if="maker === null" class="flex h-dvh items-center justify-center bg-background">
    <LoadingSpinner />
  </div>
  <LandMapView v-else-if="maker === 'land'" :key="screenKey" :through="through" @maker="take" />
  <!-- Also the screen for a place that is missing or takes no map: it says why. -->
  <GenerateMapView v-else :key="screenKey" :through="through" @maker="take" />
</template>

<script setup lang="ts">
/**
 * Roll a map (#1456), at `/locations/:id/generate`: the town screen or the land screen. A kept map reopens in the
 * maker that drew it; otherwise the place's rung on the Atlas ladder proposes one. The DM's switch overrides both.
 * A window on an ancestor's map (decision 7) opens that ancestor framed on the window, unless `?own=1` asks for a
 * map of the place's own.
 */
import { computed, onBeforeUnmount, shallowRef, watch } from "vue";
import { useRoute } from "vue-router";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { useLocation } from "@/composables/locations/useLocations";
import { generatorFor, parseMapRecipe } from "@/mapwright/public/placeRecipe";
import { useWindowHost } from "@/mapwright/public/usePlaceMap";
import { parseWindow, windowSentence } from "@/mapwright/public/window";
import type { WindowSession } from "@/mapwright/composables/useRollSession";
import GenerateMapView from "@/mapwright/views/GenerateMapView.vue";
import LandMapView from "@/mapwright/views/LandMapView.vue";
import { useAppUiStore } from "@/stores/ui/app";

type Maker = NonNullable<ReturnType<typeof generatorFor>>;

// Full screen from the first frame, not only once a maker's screen is up.
const appUi = useAppUiStore();
appUi.editorFocus = true;
onBeforeUnmount(() => (appUi.editorFocus = false));

const route = useRoute();
const placeId = computed(() => (typeof route.params.id === "string" ? route.params.id : ""));
const { data: place, isPending } = useLocation(placeId);

const asked = computed(() => (route.query.own === "1" ? null : parseWindow(place.value?.map_recipe)));
const { host, pending: hostPending } = useWindowHost(() => (asked.value ? place.value : null));
/** One screen per place and way in: a window's ancestor and a map of its own are different sessions. */
const screenKey = computed(() => `${placeId.value}:${route.query.own === "1" ? "own" : "here"}`);

/** Decided once per screen: a later refetch must not swap the screen under what the DM is trying. */
const decided = shallowRef<{ key: string; maker: Maker; through?: WindowSession } | null>(null);
watch(
  [screenKey, place, isPending, host, hostPending],
  () => {
    const id = placeId.value;
    const key = screenKey.value;
    if (decided.value?.key === key || (id && isPending.value)) return;
    const of = place.value;
    if (of && of.id !== id) return;
    const at = asked.value;
    if (of && at) {
      if (hostPending.value) return;
      const on = host.value;
      if (on) {
        decided.value = { key, maker: on.recipe.maker, through: { hostId: on.id, placeId: of.id, placeName: of.name, sentence: windowSentence(of.location_type, on.place.name), view: at } };
        return;
      }
    }
    const made = of ? (parseMapRecipe(of.map_recipe)?.maker ?? generatorFor(of.location_type)) : null;
    decided.value = { key, maker: made ?? "town" };
  },
  { immediate: true },
);
const current = computed(() => (decided.value?.key === screenKey.value ? decided.value : null));
const maker = computed(() => current.value?.maker ?? null);
const through = computed(() => current.value?.through);

function take(next: Maker) {
  decided.value = { key: screenKey.value, maker: next };
}
</script>
