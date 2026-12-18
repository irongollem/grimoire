<template>
  <div v-if="maker === null" class="flex h-dvh items-center justify-center bg-background">
    <LoadingSpinner />
  </div>
  <LandMapView v-else-if="maker === 'land'" @maker="take" />
  <!-- Also the screen for a place that is missing or takes no map: it says why. -->
  <GenerateMapView v-else @maker="take" />
</template>

<script setup lang="ts">
/**
 * Roll a map (#1456), at `/locations/:id/generate`: the town screen or the land screen. A kept map reopens in the
 * maker that drew it; otherwise the place's rung on the Atlas ladder proposes one. The DM's switch overrides both.
 */
import { computed, onBeforeUnmount, shallowRef, watch } from "vue";
import { useRoute } from "vue-router";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { useLocation } from "@/composables/locations/useLocations";
import { generatorFor, parseMapRecipe } from "@/mapwright/public/placeRecipe";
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

/** Decided once per place: a later refetch must not swap the screen under what the DM is trying. */
const decided = shallowRef<{ id: string; maker: Maker } | null>(null);
watch(
  [placeId, place, isPending],
  () => {
    const id = placeId.value;
    if (decided.value?.id === id || (id && isPending.value)) return;
    const of = place.value;
    if (of && of.id !== id) return;
    const made = of ? (parseMapRecipe(of.map_recipe)?.maker ?? generatorFor(of.location_type)) : null;
    decided.value = { id, maker: made ?? "town" };
  },
  { immediate: true },
);
const maker = computed(() => (decided.value?.id === placeId.value ? decided.value.maker : null));

function take(next: Maker) {
  decided.value = { id: placeId.value, maker: next };
}
</script>
