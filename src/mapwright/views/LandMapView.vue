<template>
  <RollShell
    ref="shell"
    v-bind="frame"
    surveying="Surveying the land"
    summary=""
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
        :locks="locks"
        :lock-list="preview.recipe.value?.land.holds"
        :held="preview.result.value.held"
        :canvas="canvas"
        :view="preview.result.value.view"
        :disabled="locked"
      />
    </template>

    <template v-if="preview.recipe.value">
      <MakerSwitch v-if="!through" maker="land" :disabled="locked" @pick="(to) => switchMaker('land', to, (maker) => $emit('maker', maker))" />
      <WindowBanner v-if="through" :through="through" :host-name="place?.name ?? ''" :disabled="locked" :may-drop="mayDrop" />

      <MapToolBar v-model="tool" :tools="LAND_TOOLS" :disabled="locked">
        <MapBrushBar v-if="tool === 'paint'" :brush="brush" :units="preview.units.value" :disabled="locked" />
        <MapLockBar v-else-if="tool === 'lock'" :locks="locks" :copy="lockCopy" :idle="idleHolds" :disabled="locked" />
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
          <LandYearControl :year="year" :today="today" :founded="founded" :ago="ago" :disabled="locked" @year="lookAt" />
        </template>
      </LandMapPanel>

      <PaintFinish
        v-if="openedRow && !through"
        ref="finish"
        maker="land"
        :place="openedRow"
        :unlettered="roll.unlettered.value"
        :unkept="screenUnkept"
        :ready="places !== undefined"
        :leave="leaveForPlace"
      />
      <KeepPaintedChoice ref="paintedChoice" />
    </template>
  </RollShell>
</template>

<script setup lang="ts">
/**
 * Roll a land (#1456, design 12 frames 07 to 10): the town screen's sibling on the same frame and session. The
 * recipe is tried on screen and only "Keep this map" writes anything.
 */
import { computed, useTemplateRef, watch } from "vue";
import KeepPaintedChoice from "@/mapwright/components/KeepPaintedChoice.vue";
import LandMapPanel from "@/mapwright/components/LandMapPanel.vue";
import LandYearControl from "@/mapwright/components/LandYearControl.vue";
import MakerSwitch from "@/mapwright/components/MakerSwitch.vue";
import MapBrushBar from "@/mapwright/components/MapBrushBar.vue";
import MapBrushLayer from "@/mapwright/components/MapBrushLayer.vue";
import MapLockBar, { LAND_LOCK_COPY, LAND_LOCK_STILL } from "@/mapwright/components/MapLockBar.vue";
import MapMarksLayer from "@/mapwright/components/MapMarksLayer.vue";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import MapToolBar from "@/mapwright/components/MapToolBar.vue";
import PaintFinish from "@/mapwright/components/PaintFinish.vue";
import RollShell from "@/mapwright/components/RollShell.vue";
import WindowBanner from "@/mapwright/components/WindowBanner.vue";
import { useKeepMap } from "@/mapwright/composables/useKeepMap";
import { useLandPreview } from "@/mapwright/composables/useLandPreview";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { useMapLocks } from "@/mapwright/composables/useMapLocks";
import { usePlaceCalendar } from "@/mapwright/composables/usePlaceCalendar";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { useRollSession, type Maker, type WindowSession } from "@/mapwright/composables/useRollSession";
import { useRollTools } from "@/mapwright/composables/useRollTools";
import { LAND_BRUSH } from "@/mapwright/lib/brush/palettes";
import { LAND_RING } from "@/mapwright/lib/lock/lockRing";
import { LAND_PIN_CHOICES } from "@/mapwright/lib/place/landPins";
import { growthAt, landFounded } from "@/mapwright/lib/place/landYear";
import { pinsAsNow } from "@/mapwright/lib/place/pins";
import { startingLandRecipe } from "@/mapwright/lib/place/startingLandRecipe";
import { scaleUnit, screenUnits } from "@/mapwright/lib/place/units";
import { youngCalendar } from "@/mapwright/lib/townYears";
import { MAX_HOLDS, type LandHold, type LandRecipe } from "@/mapwright/public/land";
import { isLandHold, type LandMapRecipe } from "@/mapwright/public/landRecipe";
import { offersGeneratedMap, parseMapRecipe, storedRecipe } from "@/mapwright/public/placeRecipe";
import type { Location } from "@/types/location.types";

const { through } = defineProps<{ through?: WindowSession }>();
defineEmits<{ maker: [maker: Maker] }>();

const LAND_TOOLS = ["paint", "lock", "places"] as const;

const keeper = useKeepMap();
const roll = useRollSession({ keeper, offers: offersGeneratedMap, through });
const { place, places, placesPending, children, openedRow } = roll;
const { today, climateOf } = usePlaceCalendar(() => place.value);

const shell = useTemplateRef("shell");
const canvas = computed(() => shell.value?.canvas ?? null);
/** The map letters no child place: the picture is the players' (#1460). */
const unlettered = () => roll.unlettered.value;
const preview = useLandPreview(() => canvas.value, unlettered);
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
  // The places the land grew are edited here, as `LandEdit`s in the recipe, never as pins.
  marks: () => preview.result.value?.marks ?? [],
  edits: () => preview.recipe.value?.land.edits ?? [],
  commitEdits: (edits) => preview.change({ edits }, "final"),
});

const locks = useMapLocks<LandHold>({
  locks: () => preview.recipe.value?.land.holds ?? [],
  // The year is only looked at and the holds are what is being added to, so neither is a change of land.
  town: () => JSON.stringify({ ...preview.recipe.value?.land, growth: 0, holds: [] }),
  ready: () => !preview.busy.value && !preview.failure.value,
  take: preview.takeHold,
  isWhole: isLandHold,
  ring: LAND_RING,
  fits: (next) => next.length <= MAX_HOLDS,
  commit: (holds) => preview.change({ holds }, "final"),
  newId: () => crypto.randomUUID(),
});
const lockCopy = computed(() =>
  preview.recipe.value?.land.contested ? LAND_LOCK_COPY : { ...LAND_LOCK_COPY, aside: LAND_LOCK_STILL },
);

/** The kept rings the drawn land's border has moved out from under. */
const idleHolds = computed(() => (preview.result.value?.held ?? []).filter((hold) => hold.lines.length === 0).length);

/** Null when there is nothing to look back on: no calendar year, or a land founded this year. */
const founded = computed(() => {
  if (today.value === null) return null;
  const first = landFounded(today.value, place.value?.era_start ?? null);
  return first < today.value ? first : null;
});
/** A calendar too young for the history, and no start year of the place's own: the years are counted back. */
const ago = computed(() => today.value !== null && youngCalendar(today.value) && (place.value?.era_start ?? null) === null);
const { tool, year, lookAt, forget } = useRollTools({
  brush,
  pins,
  locks,
  look: (next, quality) =>
    preview.look(next === null || today.value === null || founded.value === null ? null : growthAt(next, founded.value, today.value), quality),
});
// Anything that changes the land is a change to today's.
function changeLand(patch: Partial<LandRecipe>) {
  year.value = null;
  preview.change(patch);
}
function reroll() {
  year.value = null;
  // The Lock's Undo holds rings drawn on the land that is being replaced.
  locks.reset();
  preview.reroll();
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
  const units = screenUnits(of.map_scale);
  const open = () => {
    const at = pinsAsNow(recipe.land.pins, recipe.keptView, of.map_pins, LAND_BRUSH.maxCoord);
    preview.open({ ...recipe, land: { ...recipe.land, pins: at } }, { name: of.name, units, lens: through && { view: through.view, name: through.placeName, sentence: through.sentence } });
  };
  return { key: keyOf(recipe, units), open };
}

// The child places can arrive after the first drawing.
watch(
  () => roll.unlettered.value.join("\n"),
  () => preview.recipe.value && void preview.draw(),
);

const finish = useTemplateRef("finish");
const paintedChoice = useTemplateRef("paintedChoice");

const { frame, locked, keep, switchMaker, mayDrop, unkept, leaveForPlace } = roll.start({
  prepare,
  key: () => (preview.recipe.value ? keyOf(preview.recipe.value, preview.units.value) : null),
  pending: () => pins.removed.value.size > 0,
  blocked: () => locks.pending.value || !!finish.value?.restoring,
  leaveQuestion: () => finish.value?.leaveQuestion() ?? null,
  holding: () => !!finish.value?.holding,
  forget,
  leavePlace: () => (tool.value = null),
  preview,
});
const screenUnkept = computed(() => unkept());

function keepMap() {
  return keep((row) =>
    keeper.keep({
      place: row,
      oldView: preview.recipe.value?.keptView ?? null,
      unit: scaleUnit(preview.units.value),
      places: children.value,
      removed: pins.removed.value,
      draw: preview.png,
      painted: async (why) => (await paintedChoice.value?.ask(why)) ?? null,
    }),
  );
}
</script>
