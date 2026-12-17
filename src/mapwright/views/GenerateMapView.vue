<template>
  <div v-if="loading" class="flex h-dvh items-center justify-center bg-background">
    <LoadingSpinner />
  </div>

  <div v-else-if="!place || !offered" class="flex h-dvh items-center justify-center bg-background">
    <EmptyState
      :title="place ? 'No generated map for this place' : 'Could not open this place'"
      :description="
        place
          ? 'A map can be generated for a settlement or district that is not a battle map and has no drawing or plan.'
          : 'It may have been deleted, or belong to another campaign.'
      "
    >
      <template #action>
        <AppButton :to="backTo" variant="outline" :label="place ? 'Back to the place' : 'Back to the Atlas'" />
      </template>
    </EmptyState>
  </div>

  <div v-else class="flex h-dvh flex-col bg-background text-foreground md:landscape:flex-row lg:flex-row">
    <main
      class="relative flex shrink-0 items-center justify-center bg-muted/40 p-2 md:landscape:min-h-0 md:landscape:min-w-0 md:landscape:flex-1 lg:min-h-0 lg:min-w-0 lg:flex-1"
      :aria-busy="preview.busy.value"
    >
      <canvas
        v-show="ready"
        ref="canvas"
        width="1600"
        height="1131"
        class="h-auto max-h-[45dvh] w-auto max-w-full shadow-lg md:landscape:max-h-full lg:max-h-full"
        role="img"
        :aria-label="`Generated map of ${place.name}`"
      />
      <LoadingSpinner v-if="!ready && !preview.failure.value" message="Surveying the town" />
      <div v-if="ready && preview.busy.value" class="pointer-events-none absolute top-3 left-3">
        <BannerLoader class="h-8" />
      </div>
      <div
        v-if="preview.failure.value"
        role="alert"
        class="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive bg-card p-3"
      >
        <p class="text-body">The map could not be drawn: {{ preview.failure.value }}</p>
        <AppButton variant="outline" size="md" label="Try again" @click="preview.draw()" />
      </div>
    </main>

    <aside
      class="flex min-h-0 flex-1 flex-col border-t border-border bg-card md:landscape:w-85 md:landscape:flex-none md:landscape:border-t-0 md:landscape:border-l lg:w-85 lg:flex-none lg:border-t-0 lg:border-l"
    >
      <!-- The right padding keeps the controls clear of the chat tab, which floats on the screen's right edge. -->
      <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 pr-11 lg:p-6 lg:pr-11">
        <header class="flex items-start gap-2">
          <AppButton
            :to="backTo"
            variant="ghost"
            fill="muted"
            size="icon-sm"
            class="shrink-0"
            :icon="IconChevronLeft"
            aria-label="Back to the place"
            tooltip="Back to the place"
          />
          <div class="flex min-w-0 flex-col gap-1">
            <p class="text-eyebrow text-primary">Generate a map</p>
            <h1 class="text-title wrap-break-word">{{ place.name }}</h1>
            <p v-if="summary" class="text-body italic">{{ summary }}</p>
          </div>
        </header>

        <GenerateMapPanel
          v-if="preview.recipe.value"
          :recipe="preview.recipe.value"
          :units="preview.units.value"
          :disabled="locked"
          @change="preview.change"
          @restyle="preview.restyle"
          @units="preview.setUnits"
        />
      </div>

      <div class="flex shrink-0 gap-2 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:px-6">
        <AppButton variant="outline" size="md" class="flex-1 justify-center" label="Reroll" :disabled="locked" @click="preview.reroll()" />
        <AppButton
          variant="primary"
          size="md"
          class="flex-1 justify-center"
          label="Keep this map"
          :disabled="!ready"
          :loading="keeper.keeping.value"
          @click="keepMap"
        />
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
/**
 * Generate a map (#1456, design 12 frame 05), at `/locations/:id/generate`. Full screen like Edit map. The recipe
 * is tried on screen and only "Keep this map" writes anything.
 */
import { computed, onBeforeUnmount, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { useAllLocations, useLocation } from "@/composables/locations/useLocations";
import { useConfirm } from "@/composables/useConfirm";
import { useUnsavedGuard } from "@/composables/useUnsavedGuard";
import { climateAt } from "@/lib/calendar/weather";
import { terrainAt } from "@/lib/calendar/weatherHazards";
import { IconChevronLeft } from "@/lib/icons";
import { parseMapScale } from "@/lib/locations/mapScale";
import { placeRoute } from "@/lib/locations/placeRoute";
import { tierOf } from "@/lib/locations/tiers";
import GenerateMapPanel from "@/mapwright/components/GenerateMapPanel.vue";
import { useKeepMap } from "@/mapwright/composables/useKeepMap";
import { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { offersGeneratedMap, parsePlaceRecipe, storedRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import { useAppUiStore } from "@/stores/ui/app";
import { useCampaignStore } from "@/stores/campaign";
import type { Location, LocationSummary, LocationType } from "@/types/location.types";

const route = useRoute();
const router = useRouter();
const campaign = useCampaignStore();
const { confirm } = useConfirm();

const appUi = useAppUiStore();
appUi.editorFocus = true;

const placeId = computed(() => (typeof route.params.id === "string" ? route.params.id : ""));
const { data: place, isPending } = useLocation(placeId);
// The place's own campaign: a place opened by link may not be in the active one.
const { data: places, isPending: placesPending } = useAllLocations(
  () => !!place.value,
  () => place.value?.campaign_id ?? null,
);

const offered = computed(() => !!place.value && offersGeneratedMap(place.value));
const backTo = computed(() => (place.value ? placeRoute(placeId.value) : "/locations"));

const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
const preview = useTownPreview(() => canvas.value);
const keeper = useKeepMap();

const ready = computed(() => preview.result.value !== null);
const locked = computed(() => !ready.value || keeper.keeping.value);
// The band only: the Population slider beside it says how many.
const summary = computed(() => {
  const band = preview.result.value?.band;
  return band ? `${band.charAt(0).toUpperCase()}${band.slice(1)}` : "";
});

/** What the place held when the screen opened; keeping is refused if it holds something else by then. */
let opened: { id: string; stored: PlaceRecipe | null; key: string } | null = null;

const keyOf = (recipe: PlaceRecipe, units: string) => JSON.stringify([storedRecipe(recipe), units]);

function settlementAbove(from: Location, byId: ReadonlyMap<string, LocationSummary>): LocationType | null {
  const seen = new Set<string>();
  let next = from.parent_id;
  while (next !== null && !seen.has(next)) {
    seen.add(next);
    const above = byId.get(next);
    if (!above) break;
    if (tierOf(above.location_type) === "settlement") return above.location_type;
    next = above.parent_id;
  }
  return null;
}

function firstRecipe(of: Location): PlaceRecipe {
  const byId = new Map((places.value ?? []).map((p) => [p.id, p]));
  const active = campaign.activeCampaign;
  const { climate, sourceId } = climateAt(byId, of.id, active?.climate ?? "temperate");
  const ours = !!active && (of.campaign_id === null || of.campaign_id === active.id);
  return startingRecipe({
    id: of.id,
    locationType: of.location_type,
    settlementAncestorType: settlementAbove(of, byId),
    // Another campaign's own climate is not to hand, so only one a place names counts there.
    climate: sourceId !== null || ours ? climate : null,
    terrain: terrainAt(byId, of.id),
  });
}

// Opened once per place: a later refetch of the row must not undo what the DM is trying.
watch(
  [place, placesPending],
  () => {
    const of = place.value;
    if (!of || opened?.id === of.id || !offersGeneratedMap(of)) return;
    const stored = parsePlaceRecipe(of.map_recipe);
    if (!stored && placesPending.value) return;
    const recipe = stored ?? firstRecipe(of);
    const units = parseMapScale(of.map_scale)?.unit === "km" ? "metres" : "feet";
    opened = { id: of.id, stored, key: keyOf(recipe, units) };
    preview.open(recipe, { name: of.name, stored: !!stored, units });
  },
  { immediate: true, flush: "post" },
);

watch(placeId, () => {
  opened = null;
  preview.close();
});

const loading = computed(() => !!placeId.value && isPending.value);

const guard = useUnsavedGuard({
  isDirty: () => !!opened && !!preview.recipe.value && keyOf(preview.recipe.value, preview.units.value) !== opened.key,
  ask: () => confirm("This map has not been kept. Leave anyway?", { title: "Discard changes", confirmLabel: "Discard" }),
});

let gone = false;
onBeforeUnmount(() => {
  gone = true;
  appUi.editorFocus = false;
});

async function keepMap() {
  const of = place.value;
  if (!of || !opened) return;
  const kept = await keeper.keep({
    place: of,
    opened: opened.stored,
    oldView: preview.storedView.value,
    unit: preview.units.value === "metres" ? "km" : "mi",
    draw: preview.png,
  });
  if (!kept || gone) return;
  guard.allowLeave();
  await router.replace(placeRoute(of.id));
}
</script>
