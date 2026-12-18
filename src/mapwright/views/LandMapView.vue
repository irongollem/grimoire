<template>
  <RollShell
    ref="shell"
    :loading="loading"
    :place-name="place?.name ?? null"
    :offered="offered"
    :refusal="ROLL_REFUSAL"
    :back-to="backTo"
    :ready="ready"
    :busy="preview.busy.value"
    :failure="preview.failure.value"
    :changed="keeper.changed.value"
    surveying="Surveying the land"
    summary=""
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
        :strokes="preview.recipe.value.land.strokes"
        :disabled="locked"
      />
      <MapMarksLayer
        v-if="preview.result.value"
        :pins="pins"
        :canvas="canvas"
        :view="preview.result.value.view"
        :disabled="locked"
      />
    </template>

    <template v-if="preview.recipe.value">
      <MakerSwitch maker="land" :disabled="locked" @pick="switchMaker" />

      <MapToolBar v-model="tool" :tools="LAND_TOOLS" :disabled="locked">
        <MapBrushBar v-if="tool === 'paint'" :brush="brush" :units="preview.units.value" :disabled="locked" />
        <MapPlacesBar v-else-if="tool === 'places'" :pins="pins" :places="pins.places.value" :kinds="LAND_PIN_CHOICES" :tap-makes="false" :disabled="locked" />
      </MapToolBar>

      <LandMapPanel
        :recipe="preview.recipe.value"
        :units="preview.units.value"
        :disabled="locked"
        @change="changeLand"
        @restyle="preview.restyle"
        @units="preview.setUnits"
      >
        <template v-if="today !== null && founded !== null" #year>
          <LandYearControl :year="year" :today="today" :founded="founded" :disabled="locked" @year="lookAt" />
        </template>
      </LandMapPanel>
    </template>
  </RollShell>
</template>

<script setup lang="ts">
/**
 * Roll a land (#1456, design 12 frames 07 to 10): the town screen's sibling on the same frame and session. The
 * recipe is tried on screen and only "Keep this map" writes anything.
 */
import { computed, ref, useTemplateRef, watch } from "vue";
import LandMapPanel from "@/mapwright/components/LandMapPanel.vue";
import LandYearControl from "@/mapwright/components/LandYearControl.vue";
import MakerSwitch from "@/mapwright/components/MakerSwitch.vue";
import MapBrushBar from "@/mapwright/components/MapBrushBar.vue";
import MapBrushLayer from "@/mapwright/components/MapBrushLayer.vue";
import MapMarksLayer from "@/mapwright/components/MapMarksLayer.vue";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import MapToolBar from "@/mapwright/components/MapToolBar.vue";
import RollShell from "@/mapwright/components/RollShell.vue";
import { useKeepMap } from "@/mapwright/composables/useKeepMap";
import { useLandPreview } from "@/mapwright/composables/useLandPreview";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { usePlaceCalendar } from "@/mapwright/composables/usePlaceCalendar";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { ROLL_REFUSAL, useRollSession } from "@/mapwright/composables/useRollSession";
import { LAND_BRUSH } from "@/mapwright/lib/brush/palettes";
import { LAND_PIN_CHOICES } from "@/mapwright/lib/place/landPins";
import { growthAt, landFounded } from "@/mapwright/lib/place/landYear";
import type { MapTool } from "@/mapwright/lib/place/mapTool";
import { reconciledPins } from "@/mapwright/lib/place/pins";
import { startingLandRecipe } from "@/mapwright/lib/place/startingLandRecipe";
import type { LandRecipe } from "@/mapwright/public/land";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";
import { offersGeneratedMap, parseMapRecipe, storedRecipe } from "@/mapwright/public/placeRecipe";
import { parseMapScale } from "@/lib/locations/mapScale";
import type { Location } from "@/types/location.types";

const emit = defineEmits<{ maker: [maker: "town"] }>();

const LAND_TOOLS = ["paint", "places"] as const;

const keeper = useKeepMap();
const roll = useRollSession({ keeper, offers: offersGeneratedMap });
const { place, places, placesPending, children, loading, offered, backTo, openedRow } = roll;
const { today, climateOf } = usePlaceCalendar(() => place.value);

const shell = useTemplateRef("shell");
const canvas = computed(() => shell.value?.canvas ?? null);
const preview = useLandPreview(() => canvas.value);
const brush = useMapBrush({
  palette: LAND_BRUSH,
  strokes: () => preview.recipe.value?.land.strokes ?? [],
  commit: (strokes) => preview.change({ strokes }, "final"),
  newId: () => crypto.randomUUID(),
});
const pins = usePlacePins({
  recipePins: () => preview.recipe.value?.land.pins ?? [],
  rowPins: () => openedRow.value?.map_pins ?? [],
  places: () => children.value,
  storedView: () => preview.recipe.value?.keptView ?? null,
  view: () => preview.result.value?.view ?? null,
  commit: (next) => preview.change({ pins: next }, "final"),
  newId: () => crypto.randomUUID(),
  maxCoord: LAND_BRUSH.maxCoord,
});

/** The year looked at, never stored; null is today. */
const year = ref<number | null>(null);
/** Null when there is nothing to look back on: no calendar year, or a land founded this year. */
const founded = computed(() => {
  if (today.value === null) return null;
  const first = landFounded(today.value, place.value?.era_start ?? null);
  return first < today.value ? first : null;
});
function lookAt(next: number | null, quality: "draft" | "final" = "final") {
  if (today.value === null || founded.value === null) return;
  year.value = next;
  // The tools work on today's land.
  if (next !== null) tool.value = null;
  preview.look(next === null ? null : growthAt(next, founded.value, today.value), quality);
}
// Anything that changes the land is a change to today's.
function changeLand(patch: Partial<LandRecipe>) {
  year.value = null;
  preview.change(patch);
}
function reroll() {
  year.value = null;
  preview.reroll();
}

const tool = ref<MapTool | null>(null);
watch(tool, (now) => {
  brush.on.value = now === "paint";
  pins.on.value = now === "places";
  // The tools work on today's land, so they bring it back.
  if (now && year.value !== null) lookAt(null);
});
/** Histories and selections belong to the place as loaded. */
function forgetMarks() {
  brush.reset();
  pins.reset();
  year.value = null;
}

const keyOf = (recipe: LandMapRecipe, units: string) => JSON.stringify([storedRecipe(recipe), units]);

function prepare(of: Location) {
  const kept = parseMapRecipe(of.map_recipe);
  const stored = kept?.maker === "land" ? kept : null;
  if (!stored && placesPending.value) return null;
  const byId = new Map((places.value ?? []).map((p) => [p.id, p]));
  const made = stored ?? startingLandRecipe({ id: of.id, locationType: of.location_type, climate: climateOf(of, byId) });
  // The screen's recipe is always today's land.
  const recipe = { ...made, land: { ...made.land, growth: 1 } };
  const units = parseMapScale(of.map_scale)?.unit === "km" ? "metres" : "feet";
  // The Atlas may have moved or removed a pin since this map was kept; the land is drawn round where they are now.
  const open = () => {
    const pinned = recipe.keptView ? reconciledPins(recipe.land.pins, of.map_pins, recipe.keptView, LAND_BRUSH.maxCoord) : null;
    preview.open(pinned ? { ...recipe, land: { ...recipe.land, pins: pinned } } : recipe, { name: of.name, units });
  };
  return { key: keyOf(recipe, units), open };
}

const { ready, locked, canKeep, reload, keep, mayDrop } = roll.start({
  prepare,
  key: () => (preview.recipe.value ? keyOf(preview.recipe.value, preview.units.value) : null),
  pending: () => pins.removed.value.size > 0,
  forget: forgetMarks,
  leavePlace: () => (tool.value = null),
  preview,
});

async function switchMaker(next: "town" | "land") {
  if (next === "town" && (await mayDrop())) emit("maker", next);
}

function keepMap() {
  return keep((row) =>
    keeper.keep({
      place: row,
      oldView: preview.recipe.value?.keptView ?? null,
      unit: preview.units.value === "metres" ? "km" : "mi",
      places: children.value,
      removed: pins.removed.value,
      draw: preview.png,
    }),
  );
}
</script>
