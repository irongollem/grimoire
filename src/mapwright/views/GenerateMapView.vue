<template>
  <div v-if="loading" class="flex h-dvh items-center justify-center bg-background">
    <LoadingSpinner />
  </div>

  <div v-else-if="!place || !offered" class="flex h-dvh items-center justify-center bg-background">
    <EmptyState
      :title="place ? 'No rolled map for this place' : 'Could not open this place'"
      :description="
        place
          ? 'A map can be rolled for a settlement or district that is not a battle map and has no drawing or plan.'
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
        :aria-label="`Rolled map of ${place.name}`"
      />
      <MapBrushLayer
        v-if="preview.result.value && preview.recipe.value"
        :brush="brush"
        :canvas="canvas"
        :view="preview.result.value.view"
        :strokes="preview.recipe.value.town.strokes"
        :disabled="locked"
      />
      <MapDrawLayer
        v-if="preview.result.value && preview.recipe.value"
        :draw="draw"
        :canvas="canvas"
        :view="preview.result.value.view"
        :hand="preview.recipe.value.hand"
        :disabled="locked"
      />
      <MapMarksLayer
        v-if="preview.result.value && preview.recipe.value"
        :locks="locks"
        :pins="pins"
        :lock-list="preview.recipe.value.town.locks"
        :canvas="canvas"
        :view="preview.result.value.view"
        :disabled="locked"
        :outline="asking?.rings"
      />
      <LoadingSpinner v-if="!ready && !preview.failure.value" message="Surveying the town" />
      <div v-if="ready && preview.busy.value" class="pointer-events-none absolute top-3 left-3">
        <BannerLoader class="h-8" />
      </div>
      <div
        v-if="keeper.changed.value"
        role="alert"
        class="absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive bg-card p-3"
      >
        <p class="text-body">{{ keeper.changed.value }}</p>
        <AppButton variant="outline" size="md" label="Load the place again" @click="reload" />
      </div>
      <div
        v-else-if="preview.failure.value"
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
            <p class="text-eyebrow text-primary">Roll a map</p>
            <h1 class="text-title wrap-break-word">{{ place.name }}</h1>
            <p v-if="summary" class="text-body italic">{{ summary }}</p>
            <p class="text-caption text-muted-foreground">Free, and uses no AI.</p>
          </div>
        </header>

        <p v-if="draw.stranded.value.size" role="alert" class="text-body text-destructive">
          {{ draw.stranded.value.size === 1 ? "A drawn bridge no longer crosses water." : `${draw.stranded.value.size} drawn bridges no longer cross water.` }}
          To move or delete one, tap it with the Draw tool.
        </p>

        <MapToolBar
          v-if="preview.recipe.value"
          v-model="tool"
          :disabled="locked"
        >
          <MapBrushBar v-if="tool === 'paint'" :brush="brush" :units="preview.units.value" :disabled="locked" />
          <MapLockBar v-else-if="tool === 'lock'" :locks="locks" :disabled="locked" />
          <MapMakePlace
            v-else-if="tool === 'places' && asking && preview.result.value"
            :target="asking"
            :sheet="canvas"
            :view="preview.result.value.view"
            :picture="preview.result.value"
            :parent-name="parentName"
            :disabled="locked"
            @make="makePlace"
            @cancel="asking = null"
            @pick="askAt"
          />
          <MapPlacesBar v-else-if="tool === 'places'" :pins="pins" :places="pins.places.value" :wet="chosenIsWet" :disabled="locked" />
          <MapDrawBar v-else-if="tool === 'draw'" :draw="draw" :disabled="locked" />
        </MapToolBar>

        <GenerateMapPanel
          v-if="preview.recipe.value"
          :recipe="preview.recipe.value"
          :units="preview.units.value"
          :disabled="locked"
          :standing="year !== null || preview.busy.value || preview.failure.value ? null : preview.result.value?.souls"
          @change="changeTown"
          @restyle="preview.restyle"
          @units="preview.setUnits"
        >
          <template v-if="timeline" #year>
            <MapYearControls
              :recipe="preview.recipe.value"
              :timeline="timeline"
              :year="year"
              :souls="preview.result.value?.souls ?? null"
              :disabled="locked"
              @year="lookAt"
              @restyle="preview.restyle"
            />
          </template>
        </GenerateMapPanel>
      </div>

      <div class="flex shrink-0 gap-2 border-t border-border p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:px-6">
        <AppButton variant="outline" size="md" class="flex-1 justify-center" label="Reroll" :disabled="locked" @click="reroll" />
        <AppButton
          variant="primary"
          size="md"
          class="flex-1 justify-center"
          label="Keep this map"
          :disabled="!canKeep"
          :loading="keeper.keeping.value"
          @click="keepMap"
        />
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
/**
 * Roll a map (#1456, design 12 frame 05), at `/locations/:id/generate`. Full screen like Edit map. The recipe
 * is tried on screen and only "Keep this map" writes anything.
 */
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EmptyState from "@/components/common/feedback/EmptyState.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { useCampaignById } from "@/composables/campaign/useCampaigns";
import { getPinnableDescendants, useAllLocations, useLocation } from "@/composables/locations/useLocations";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { useUnsavedGuard } from "@/composables/useUnsavedGuard";
import { climateAt } from "@/lib/calendar/weather";
import { terrainAt } from "@/lib/calendar/weatherHazards";
import { IconChevronLeft } from "@/lib/icons";
import { parseMapScale } from "@/lib/locations/mapScale";
import { placeRoute } from "@/lib/locations/placeRoute";
import { tierOf } from "@/lib/locations/tiers";
import GenerateMapPanel from "@/mapwright/components/GenerateMapPanel.vue";
import MapBrushBar from "@/mapwright/components/MapBrushBar.vue";
import MapBrushLayer from "@/mapwright/components/MapBrushLayer.vue";
import MapDrawBar from "@/mapwright/components/MapDrawBar.vue";
import MapDrawLayer from "@/mapwright/components/MapDrawLayer.vue";
import MapLockBar from "@/mapwright/components/MapLockBar.vue";
import MapMakePlace from "@/mapwright/components/MapMakePlace.vue";
import MapMarksLayer from "@/mapwright/components/MapMarksLayer.vue";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import MapToolBar from "@/mapwright/components/MapToolBar.vue";
import MapYearControls from "@/mapwright/components/MapYearControls.vue";
import { useKeepMap } from "@/mapwright/composables/useKeepMap";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import { useMapLocks } from "@/mapwright/composables/useMapLocks";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { parentFor, type MadePlaceType, type PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { momentAt, timelineOf } from "@/mapwright/lib/townYears";
import type { MapTool } from "@/mapwright/lib/place/mapTool";
import { reconciledPins, type ChildPlace } from "@/mapwright/lib/place/pins";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { fitsStorage, offersGeneratedMap, parsePlaceRecipe, storedRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { Point } from "@/mapwright/public/types";
import { useAppUiStore } from "@/stores/ui/app";
import { useCampaignStore } from "@/stores/campaign";
import type { Location, LocationSummary, LocationType } from "@/types/location.types";

const route = useRoute();
const toast = useToast();
const router = useRouter();
const campaign = useCampaignStore();
const { confirm } = useConfirm();

const appUi = useAppUiStore();
appUi.editorFocus = true;

const placeId = computed(() => (typeof route.params.id === "string" ? route.params.id : ""));
const { data: place, isPending, refetch } = useLocation(placeId);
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
const brush = useMapBrush({
  strokes: () => preview.recipe.value?.town.strokes ?? [],
  commit: (strokes) => preview.change({ strokes }, "final"),
  newId: () => crypto.randomUUID(),
});
const draw = useMapDraw({
  drawn: () => preview.recipe.value?.town.drawn,
  water: () => preview.result.value?.water,
  commit: (drawn) => preview.change({ drawn }, "final"),
  newId: () => crypto.randomUUID(),
});
const ready = computed(() => preview.result.value !== null);

/** The calendar the place lives in: its own campaign's, which may not be the active one. */
const otherId = computed(() => {
  const own = place.value?.campaign_id ?? null;
  return own !== null && own !== campaign.activeCampaign?.id ? own : null;
});
const { data: otherCampaign } = useCampaignById(() => otherId.value);
const today = computed(() => (otherId.value ? otherCampaign.value?.current_year : campaign.activeCampaign?.current_year) ?? null);
const timeline = computed(() => {
  const of = preview.recipe.value;
  if (!of || today.value === null) return null;
  return timelineOf({
    today: today.value,
    eraStart: place.value?.era_start ?? null,
    peak: of.town.population,
    founded: of.founded,
    growth: of.growth,
    declineSince: of.declineSince,
  });
});
/** The year looked at, never stored; null is today. */
const year = ref<number | null>(null);
let yearQuality: "draft" | "final" = "final";
function lookAt(next: number | null, quality: "draft" | "final") {
  yearQuality = quality;
  year.value = next;
  // The tools work on today's town.
  if (next !== null) tool.value = null;
  showYear();
}
function showYear() {
  const of = preview.recipe.value;
  if (!of || !timeline.value) return;
  preview.look(momentAt(year.value, timeline.value, of.town.population, of.decline), yearQuality);
}
// A change of growth, founding or decline moves what stood in the year looked at.
watch([timeline, () => preview.recipe.value?.decline], () => {
  if (year.value === null) return;
  if (timeline.value && year.value < timeline.value.founded) year.value = timeline.value.founded;
  yearQuality = "final";
  showYear();
});
// Anything that changes the town is a change to today's.
function changeTown(...args: Parameters<typeof preview.change>) {
  year.value = null;
  preview.change(...args);
}
function reroll() {
  year.value = null;
  preview.reroll();
}
// A drawing that failed leaves the controls on: changing them is how the DM gets out of it.
const locked = computed(() => keeper.keeping.value || (!ready.value && !preview.failure.value));
/** Keep saves what is on screen, so not while a newer drawing is on its way or the last one failed. */
const canKeep = computed(
  () => ready.value && !preview.busy.value && !preview.failure.value && !keeper.changed.value && !locks.pending.value,
);
// The band only: the Population slider beside it says how many.
const summary = computed(() => {
  const band = preview.result.value?.band;
  return band ? `${band.charAt(0).toUpperCase()}${band.slice(1)}` : "";
});

/** The place as it was when the screen opened; keeping is refused if it holds something else by then. */
let opened: { row: Location; key: string } | null = null;
const openedRow = shallowRef<Location | null>(null);

const children = computed<ChildPlace[]>(() =>
  getPinnableDescendants(placeId.value, places.value ?? []).sort((a, b) => a.name.localeCompare(b.name)),
);
const locks = useMapLocks({
  locks: () => preview.recipe.value?.town.locks ?? [],
  town: () => preview.recipe.value?.town,
  ready: () => !preview.busy.value && !preview.failure.value,
  take: preview.takeLock,
  fits: (next) => {
    const of = preview.recipe.value;
    return !!of && fitsStorage({ ...of, town: { ...of.town, locks: next } });
  },
  commit: (next) => preview.change({ locks: next }, "final"),
  newId: () => crypto.randomUUID(),
});
const pins = usePlacePins({
  recipePins: () => preview.recipe.value?.town.pins ?? [],
  rowPins: () => openedRow.value?.map_pins ?? [],
  places: () => children.value,
  storedView: () => preview.recipe.value?.keptView ?? null,
  view: () => preview.result.value?.view ?? null,
  commit: (next) => preview.change({ pins: next }, "final"),
  newId: () => crypto.randomUUID(),
  tapped: (at, slop) => void askAt(at, slop),
});

/** The building or landmark being made a place; null when none is. */
const asking = shallowRef<PlaceTarget | null>(null);
async function askAt(at: Point, slop: number) {
  try {
    // Bare ground answers null, which also closes a card already open.
    asking.value = await preview.hitAt(at, slop);
  } catch (error) {
    toast.error(toast.fromError(error));
  }
}

/** A district child of this place counts as a drawn district's place by where its pin stands. */
const parentId = computed(() => {
  const of = preview.recipe.value;
  if (!asking.value || !of) return placeId.value;
  const districts = new Set(children.value.filter((child) => child.location_type === "district").map((child) => child.id));
  return parentFor(
    asking.value.at,
    placeId.value,
    of.town.drawn?.districts ?? [],
    pins.shown.value.filter((pin) => districts.has(pin.placeId)).map((pin) => ({ id: pin.placeId, at: pin.at })),
  );
});
const parentName = computed(
  () => children.value.find((child) => child.id === parentId.value)?.name ?? place.value?.name ?? "this place",
);

function makePlace(fields: { name: string; location_type: MadePlaceType; era_start: number | null }) {
  if (!asking.value) return;
  pins.make({ ...fields, id: crypto.randomUUID(), parent_id: parentId.value, target: asking.value });
  asking.value = null;
}

const chosenIsWet = computed(() => {
  const pin = preview.recipe.value?.town.pins.find((p) => p.locationId === pins.chosen.value);
  return !!pin && !!preview.result.value?.notes?.some((note) => note.kind === "pin-in-water" && note.ref === pin.id);
});

const tool = ref<MapTool | null>(null);
watch(tool, (now) => {
  brush.on.value = now === "paint";
  locks.on.value = now === "lock";
  pins.on.value = now === "places";
  if (now !== "places") asking.value = null;
  draw.on.value = now === "draw";
  // The tools work on today's town, so they bring it back.
  if (now && year.value !== null) lookAt(null, "final");
  if (!now) preview.release();
});
/** Histories and selections belong to the place as loaded. */
function forgetMarks() {
  brush.reset();
  locks.reset();
  pins.reset();
  draw.reset();
  asking.value = null;
  year.value = null;
}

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
function openPlace() {
  const of = place.value;
  if (!of || opened?.row.id === of.id || !offersGeneratedMap(of)) return;
  const stored = parsePlaceRecipe(of.map_recipe);
  if (!stored && placesPending.value) return;
  const recipe = stored ?? firstRecipe(of);
  const units = parseMapScale(of.map_scale)?.unit === "km" ? "metres" : "feet";
  opened = { row: of, key: keyOf(recipe, units) };
  openedRow.value = of;
  // The Atlas may have dragged or removed a pin since this map was kept; the town is drawn round where they are now.
  // The pins are read through the view the picture was kept with: today's framing may differ.
  const pinned = recipe.keptView ? reconciledPins(recipe.town.pins, of.map_pins, recipe.keptView) : null;
  preview.open(pinned ? { ...recipe, town: { ...recipe.town, pins: pinned } } : recipe, { name: of.name, units });
}
watch([place, placesPending], openPlace, { immediate: true, flush: "post" });

async function reload() {
  await refetch();
  keeper.changed.value = null;
  opened = null;
  openedRow.value = null;
  forgetMarks();
  preview.close();
  openPlace();
}

watch(placeId, () => {
  opened = null;
  openedRow.value = null;
  forgetMarks();
  tool.value = null;
  preview.close();
});

const loading = computed(() => !!placeId.value && isPending.value);

const guard = useUnsavedGuard({
  // A Keep in flight counts, changed or not: leaving then decides whether the map is saved.
  isDirty: () =>
    keeper.keeping.value ||
    (!!opened && !!preview.recipe.value && keyOf(preview.recipe.value, preview.units.value) !== opened.key) ||
    pins.removed.value.size > 0 ||
    pins.made.value.length > 0,
  ask: async () => {
    const leave = await keeper.discard(() =>
      confirm("This map has not been kept. Leave anyway?", { title: "Discard changes", confirmLabel: "Discard" }),
    );
    if (leave) leaving = true;
    return leave;
  },
});

let leaving = false;
onBeforeUnmount(() => {
  leaving = true;
  appUi.editorFocus = false;
});

async function keepMap() {
  if (!opened) return;
  const { row } = opened;
  const kept = await keeper.keep({
    place: row,
    oldView: preview.recipe.value?.keptView ?? null,
    unit: preview.units.value === "metres" ? "km" : "mi",
    places: children.value,
    made: pins.made.value,
    removed: pins.removed.value,
    draw: preview.png,
  });
  // A DM already on their way elsewhere is not pulled back to the place.
  if (!kept || leaving) return;
  guard.allowLeave();
  await router.replace(placeRoute(row.id));
}
</script>
