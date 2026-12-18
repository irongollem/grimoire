<template>
  <RollShell
    ref="shell"
    :loading="loading"
    :place-name="place?.name ?? null"
    :offered="offered"
    refusal="A map can be rolled for a settlement or district that is not a battle map and has no drawing or plan."
    :back-to="backTo"
    :ready="ready"
    :busy="preview.busy.value"
    :failure="preview.failure.value"
    :changed="keeper.changed.value"
    surveying="Surveying the town"
    :summary="summary"
    :reroll-disabled="locked"
    :keep-disabled="!canKeep"
    :keeping="keeper.keeping.value"
    @reload="reload"
    @retry="preview.draw()"
    @reroll="reroll"
    @keep="keepMap"
  >
    <template #layers>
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
    </template>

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
  </RollShell>
</template>

<script setup lang="ts">
/**
 * Roll a map (#1456, design 12 frame 05), at `/locations/:id/generate`. Full screen like Edit map. The recipe
 * is tried on screen and only "Keep this map" writes anything.
 */
import { computed, ref, shallowRef, useTemplateRef, watch } from "vue";
import { useCampaignById } from "@/composables/campaign/useCampaigns";
import { useToast } from "@/composables/useToast";
import { climateAt } from "@/lib/calendar/weather";
import { terrainAt } from "@/lib/calendar/weatherHazards";
import { parseMapScale } from "@/lib/locations/mapScale";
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
import RollShell from "@/mapwright/components/RollShell.vue";
import { useKeepMap } from "@/mapwright/composables/useKeepMap";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import { useMapLocks } from "@/mapwright/composables/useMapLocks";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { useRollSession } from "@/mapwright/composables/useRollSession";
import { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { parentFor, type MadePlaceType, type PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { TOWN_BRUSH } from "@/mapwright/lib/brush/palettes";
import { momentAt, timelineOf } from "@/mapwright/lib/townYears";
import type { MapTool } from "@/mapwright/lib/place/mapTool";
import { reconciledPins } from "@/mapwright/lib/place/pins";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { fitsStorage, offersGeneratedMap, parsePlaceRecipe, storedRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { Point } from "@/mapwright/public/types";
import { useCampaignStore } from "@/stores/campaign";
import type { Location, LocationSummary, LocationType } from "@/types/location.types";

const toast = useToast();
const campaign = useCampaignStore();
const keeper = useKeepMap();

const roll = useRollSession({ keeper, offers: offersGeneratedMap });
const { placeId, place, places, placesPending, children, loading, offered, backTo, openedRow } = roll;

const shell = useTemplateRef("shell");
const canvas = computed(() => shell.value?.canvas ?? null);
const preview = useTownPreview(() => canvas.value);
const brush = useMapBrush({
  palette: TOWN_BRUSH,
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
// The band only: the Population slider beside it says how many.
const summary = computed(() => {
  const band = preview.result.value?.band;
  return band ? `${band.charAt(0).toUpperCase()}${band.slice(1)}` : "";
});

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
    const hit = await preview.hitAt(at, slop);
    // One already a place is chosen instead of being offered again.
    asking.value = hit && pins.alreadyPlace(hit) ? null : hit;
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

function prepare(of: Location) {
  const stored = parsePlaceRecipe(of.map_recipe);
  if (!stored && placesPending.value) return null;
  const recipe = stored ?? firstRecipe(of);
  const units = parseMapScale(of.map_scale)?.unit === "km" ? "metres" : "feet";
  // The Atlas may have dragged or removed a pin since this map was kept; the town is drawn round where they are now.
  // The pins are read through the view the picture was kept with: today's framing may differ.
  const open = () => {
    const pinned = recipe.keptView ? reconciledPins(recipe.town.pins, of.map_pins, recipe.keptView) : null;
    preview.open(pinned ? { ...recipe, town: { ...recipe.town, pins: pinned } } : recipe, { name: of.name, units });
  };
  return { key: keyOf(recipe, units), open };
}

const { ready, locked, canKeep, reload, keep } = roll.start({
  prepare,
  key: () => (preview.recipe.value ? keyOf(preview.recipe.value, preview.units.value) : null),
  pending: () => pins.removed.value.size > 0 || pins.made.value.length > 0,
  forget: forgetMarks,
  leavePlace: () => (tool.value = null),
  preview,
  blocked: () => locks.pending.value,
});

function keepMap() {
  return keep((row) =>
    keeper.keep({
      place: row,
      oldView: preview.recipe.value?.keptView ?? null,
      unit: preview.units.value === "metres" ? "km" : "mi",
      places: children.value,
      made: pins.made.value,
      removed: pins.removed.value,
      draw: preview.png,
    }),
  );
}
</script>
