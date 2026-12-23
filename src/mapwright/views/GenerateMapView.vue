<template>
  <RollShell
    ref="shell"
    v-bind="frame"
    surveying="Surveying the town"
    :summary="summary"
    @reroll="reroll"
    @keep="keepMap"
  >
    <template #layers>
      <MapBrushLayer
        v-if="preview.result.value && preview.recipe.value"
        :brush="brush"
        :canvas="canvas"
        :view="preview.result.value.view"
        :strokes="painted"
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
      <MapCutLayer
        v-if="preview.result.value"
        :cut="cutting.cut"
        :canvas="canvas"
        :view="preview.result.value.view"
        :units="preview.units.value"
        :disabled="locked"
      />
    </template>

    <p v-if="draw.stranded.value.size" role="alert" class="text-body text-destructive">
      {{ draw.stranded.value.size === 1 ? "A drawn bridge no longer crosses water." : `${draw.stranded.value.size} drawn bridges no longer cross water.` }}
      To move or delete one, tap it with the Draw tool.
    </p>

    <HandoffNote
      v-if="preview.recipe.value && handoff"
      :host="handoff.host"
      :line="shapedLine(handoff.host, preview.recipe.value.town.site, !!preview.recipe.value.town.land?.sea)"
      :loose="preview.recipe.value.handoff === 'loose'"
      :changed="landChanged"
      :disabled="locked"
      @toggle="toggleHandoff"
    />

    <MakerSwitch
      v-if="preview.recipe.value && !through"
      maker="town"
      :disabled="locked"
      @pick="(to) => switchMaker('town', to, (maker) => $emit('maker', maker))"
    />
    <WindowBanner v-if="through" :through="through" :host-name="place?.name ?? ''" :disabled="locked" :may-drop="mayDrop" />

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
      <MapPlacesBar v-else-if="tool === 'places'" :pins="pins" :places="pins.places.value" :note="chosenNote" :disabled="locked" />
      <MapDrawBar v-else-if="tool === 'draw'" :draw="draw" :disabled="locked" />
      <MapCutBar
        v-else-if="tool === 'cut'"
        :cut="cutting.cut"
        :units="preview.units.value"
        :parent-name="cutting.parentName.value"
        :name-for="cutting.nameFor"
        :buildings-at="cutting.buildingsAt"
        :close-up="cutting.picture.value"
        :picture="preview.result.value"
        :cuts="cutting.cuts.value"
        :in-building="cutting.inBuilding.value"
        :disabled="locked"
        @close-up="cutting.drawCloseUp"
        @cut="cutting.make"
        @remove="cutting.remove"
      />
    </MapToolBar>

    <GenerateMapPanel
      v-if="preview.recipe.value"
      :recipe="preview.recipe.value"
      :units="preview.units.value"
      :disabled="locked"
      :starts="!through && (!handoff || preview.recipe.value.handoff === 'loose')"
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

    <PaintFinish
      v-if="openedRow && !through"
      ref="finish"
      maker="town"
      :place="openedRow"
      :unlettered="roll.unlettered.value"
      :unkept="screenUnkept"
      :ready="places !== undefined"
      :leave="leaveForPlace"
    />
    <KeepPaintedChoice ref="paintedChoice" />
  </RollShell>
</template>

<script setup lang="ts">
/**
 * Roll a map (#1456, design 12 frame 05), at `/locations/:id/generate`. Full screen like Edit map. The recipe
 * is tried on screen and only "Keep this map" writes anything.
 */
import { computed, shallowRef, useTemplateRef, watch } from "vue";
import { useToast } from "@/composables/useToast";
import { terrainAt } from "@/lib/calendar/weatherHazards";
import { tierOf } from "@/lib/locations/tiers";
import GenerateMapPanel from "@/mapwright/components/GenerateMapPanel.vue";
import HandoffNote from "@/mapwright/components/HandoffNote.vue";
import KeepPaintedChoice from "@/mapwright/components/KeepPaintedChoice.vue";
import MakerSwitch from "@/mapwright/components/MakerSwitch.vue";
import MapBrushBar from "@/mapwright/components/MapBrushBar.vue";
import MapBrushLayer from "@/mapwright/components/MapBrushLayer.vue";
import MapCutBar from "@/mapwright/components/MapCutBar.vue";
import MapCutLayer from "@/mapwright/components/MapCutLayer.vue";
import MapDrawBar from "@/mapwright/components/MapDrawBar.vue";
import MapDrawLayer from "@/mapwright/components/MapDrawLayer.vue";
import MapLockBar from "@/mapwright/components/MapLockBar.vue";
import MapMakePlace from "@/mapwright/components/MapMakePlace.vue";
import MapMarksLayer from "@/mapwright/components/MapMarksLayer.vue";
import MapPlacesBar from "@/mapwright/components/MapPlacesBar.vue";
import MapToolBar from "@/mapwright/components/MapToolBar.vue";
import MapYearControls from "@/mapwright/components/MapYearControls.vue";
import PaintFinish from "@/mapwright/components/PaintFinish.vue";
import RollShell from "@/mapwright/components/RollShell.vue";
import WindowBanner from "@/mapwright/components/WindowBanner.vue";
import { useCutSession } from "@/mapwright/composables/useCutSession";
import { useKeepMap } from "@/mapwright/composables/useKeepMap";
import { useMapBrush } from "@/mapwright/composables/useMapBrush";
import { useMapDraw } from "@/mapwright/composables/useMapDraw";
import { useMapLocks } from "@/mapwright/composables/useMapLocks";
import { isEmptyLock, TOWN_RING } from "@/mapwright/lib/lock/lockRing";
import { isLock } from "@/mapwright/public/lockShape";
import { usePlaceCalendar } from "@/mapwright/composables/usePlaceCalendar";
import { usePlacePins } from "@/mapwright/composables/usePlacePins";
import { useRollSession, type Maker, type WindowSession } from "@/mapwright/composables/useRollSession";
import { useRollTools } from "@/mapwright/composables/useRollTools";
import { useTownHandoff } from "@/mapwright/composables/useTownHandoff";
import { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { parentFor, type MadePlaceType, type PlaceTarget } from "@/mapwright/lib/place/madePlace";
import { TOWN_BRUSH, TOWN_PAINT } from "@/mapwright/lib/brush/palettes";
import { paintOf, splitPaint } from "@/mapwright/lib/brush/scars";
import { momentAt, timelineOf } from "@/mapwright/lib/townYears";
import { cutLoose, followLand, sameGround, shapedLine } from "@/mapwright/lib/place/handoff";
import { pinNote, pinsAsNow } from "@/mapwright/lib/place/pins";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { scaleUnit, screenUnits } from "@/mapwright/lib/place/units";
import { fitsStorage, offersGeneratedMap, parsePlaceRecipe, storedRecipe, type PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { Point } from "@/mapwright/public/types";
import type { Location, LocationSummary, LocationType } from "@/types/location.types";

const { through } = defineProps<{ through?: WindowSession }>();
defineEmits<{ maker: [maker: Maker] }>();

const toast = useToast();
const keeper = useKeepMap();

const roll = useRollSession({ keeper, offers: offersGeneratedMap, through });
const { placeId, place, places, placesPending, children, openedRow } = roll;

const shell = useTemplateRef("shell");
const canvas = computed(() => shell.value?.canvas ?? null);
/** The map letters no child place, made or about to be: the picture is the players' (#1460). */
const unlettered = () => [...roll.unlettered.value, ...pins.made.value.map((place) => place.name)];
const preview = useTownPreview(() => canvas.value, unlettered);
/** Ground and harm as the one list the brush works on. */
const painted = computed(() => (preview.recipe.value ? paintOf(preview.recipe.value) : []));
const brush = useMapBrush({
  palette: TOWN_PAINT,
  strokes: () => painted.value,
  commit: (next) => preview.paint(splitPaint(next)),
  newId: () => crypto.randomUUID(),
});
const draw = useMapDraw({
  drawn: () => preview.recipe.value?.town.drawn,
  water: () => preview.result.value?.water,
  commit: (drawn) => preview.change({ drawn }, "final"),
  newId: () => crypto.randomUUID(),
});

const { today, climateOf } = usePlaceCalendar(() => place.value);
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
let yearQuality: "draft" | "final" = "final";
function showYear() {
  const of = preview.recipe.value;
  if (!of || !timeline.value) return;
  preview.look(momentAt(year.value, timeline.value, of.town.population, of.decline, of.declineCause), yearQuality);
}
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
  isEmpty: isEmptyLock,
  isWhole: isLock,
  ring: TOWN_RING,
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
  maxCoord: TOWN_BRUSH.maxCoord,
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
function parentAt(at: Point): string {
  const districts = new Set(children.value.filter((child) => child.location_type === "district").map((child) => child.id));
  return parentFor(
    at,
    placeId.value,
    preview.recipe.value?.town.drawn?.districts ?? [],
    pins.shown.value.filter((pin) => districts.has(pin.placeId)).map((pin) => ({ id: pin.placeId, at: pin.at })),
  );
}
const nameOf = (id: string) => children.value.find((child) => child.id === id)?.name ?? place.value?.name ?? "this place";
const parentId = computed(() => (asking.value ? parentAt(asking.value.at) : placeId.value));
const parentName = computed(() => nameOf(parentId.value));
const cutting = useCutSession({ preview, pins, parentAt, nameOf, newId: () => crypto.randomUUID() });

function makePlace(fields: { name: string; location_type: MadePlaceType; era_start: number | null }) {
  if (!asking.value) return;
  pins.make({ ...fields, id: crypto.randomUUID(), parent_id: parentId.value, target: asking.value });
  asking.value = null;
}

const chosenNote = computed(() => {
  const pin = preview.recipe.value?.town.pins.find((p) => p.locationId === pins.chosen.value);
  return pin ? pinNote(preview.result.value?.notes, pin.id) : null;
});

const { tool, year, lookAt, forget } = useRollTools({
  brush,
  pins,
  look: (_year, quality) => {
    yearQuality = quality;
    showYear();
  },
});
// A change of growth, founding or decline moves what stood in the year looked at.
watch([timeline, () => preview.recipe.value?.decline], () => {
  if (year.value === null) return;
  if (timeline.value && year.value < timeline.value.founded) year.value = timeline.value.founded;
  yearQuality = "final";
  showYear();
});
// The town's own tools.
watch(tool, (now) => {
  locks.on.value = now === "lock";
  draw.on.value = now === "draw";
  cutting.cut.on.value = now === "cut";
  if (now !== "places") asking.value = null;
  if (!now) preview.release();
});
/** Histories and selections belong to the place as loaded. */
function forgetMarks() {
  forget();
  locks.reset();
  draw.reset();
  cutting.reset();
  asking.value = null;
}

/** `scars` apart, since a harm deleted and undone comes back as the recipe's last field. */
function keyOf(recipe: PlaceRecipe, units: string) {
  const { scars, ...rest } = storedRecipe(recipe);
  return JSON.stringify([rest, scars, units]);
}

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
  return startingRecipe({
    id: of.id,
    locationType: of.location_type,
    settlementAncestorType: settlementAbove(of, byId),
    climate: climateOf(of, byId),
    terrain: terrainAt(byId, of.id),
  });
}

const { handoff, pending: handoffPending, error: handoffError } = useTownHandoff(() => place.value);
watch(handoffError, (error) => error && toast.error(toast.fromError(error)));
/** The kept town stood on other ground than the land shows now. */
const landChanged = shallowRef(false);

function toggleHandoff() {
  const of = preview.recipe.value;
  const above = handoff.value;
  if (!of || !above || !place.value) return;
  year.value = null;
  const next = of.handoff === "loose" ? followLand({ ...of, handoff: undefined }, above) : cutLoose(of, firstRecipe(place.value));
  preview.reshape(next);
}

function prepare(of: Location) {
  const stored = parsePlaceRecipe(of.map_recipe);
  if ((!stored && placesPending.value) || handoffPending.value) return null;
  const above = handoff.value;
  let recipe = stored ?? firstRecipe(of);
  // A town nobody has rolled yet takes its seed and its green from the land too; a kept one keeps the DM's.
  if (above && !stored) recipe = { ...recipe, town: { ...recipe.town, seed: above.seed, greenery: above.greenery } };
  if (above) recipe = followLand(recipe, above);
  landChanged.value = !!stored && !!above && !sameGround(stored, recipe);
  const units = screenUnits(of.map_scale);
  // The pins are read through the view the picture was kept with: today's framing may differ.
  const open = () => {
    const at = pinsAsNow(recipe.town.pins, recipe.keptView, of.map_pins, TOWN_BRUSH.maxCoord);
    preview.open({ ...recipe, town: { ...recipe.town, pins: at } }, { name: of.name, units, lens: through && { view: through.view, name: through.placeName, sentence: through.sentence } });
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
  pending: () => pins.removed.value.size > 0 || pins.made.value.length > 0,
  forget: forgetMarks,
  leavePlace: () => (tool.value = null),
  preview,
  waiting: () => handoffPending.value,
  blocked: () => locks.pending.value || !!finish.value?.restoring,
  leaveQuestion: () => finish.value?.leaveQuestion() ?? null,
  holding: () => !!finish.value?.holding,
});
const screenUnkept = computed(() => unkept());

function keepMap() {
  return keep((row) =>
    keeper.keep({
      place: row,
      oldView: preview.recipe.value?.keptView ?? null,
      unit: scaleUnit(preview.units.value),
      places: children.value,
      made: pins.made.value,
      removed: pins.removed.value,
      draw: preview.png,
      painted: async (why) => (await paintedChoice.value?.ask(why)) ?? null,
      cut: async (frame) => {
        const answer = await preview.cutAt(frame);
        if (!answer) throw new Error("The battle map could not be cut from the town.");
        return answer.cut;
      },
    }),
  );
}
</script>
