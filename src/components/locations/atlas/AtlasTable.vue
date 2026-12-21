<template>
  <!--
    The Atlas table (#1460): one map edge to edge, its slips floating over the part the cards leave free. Frames 01
    and 02 (own map), 05 (aim), 07 and 08 (borrowed), 09 and 10 (stand-in). The state is `useAtlasTable`; the card
    cut-outs come in as `free`. The whole table takes a dropped or pasted file while the place has no map of its own.
  -->
  <div
    ref="root"
    class="relative isolate size-full overflow-hidden bg-muted/30"
    :class="dragging ? 'ring-2 ring-primary ring-inset' : ''"
    @dragenter="onDragOver"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
    @pointermove="trackGhost"
    @pointerleave="ghost = null"
  >
    <div v-if="!view" class="flex size-full flex-col items-center justify-center gap-3">
      <template v-if="place || loading">
        <p v-if="error" role="alert" class="text-body text-destructive">Could not open this place's map.</p>
        <LoadingSpinner v-else />
      </template>
      <template v-else>
        <MapFrame :stack="standIn" fill :free="free" :controls="false" class="saturate-85" />
        <div class="absolute z-50" data-testid="empty-slot"><slot name="empty" /></div>
      </template>
    </div>

    <!-- Lining the grid up takes the map's own spot; the bar stays, so the grid button also leaves it. -->
    <div v-else-if="tool === 'grid' && place?.map_url" class="absolute inset-0 overflow-y-auto" :style="freeStyle">
      <AtlasGridLineUp :location="place" :map-url="place.map_url" @close="tool = null" />
    </div>

    <!-- A window is drawn on this device, so its picture takes a moment the first time. -->
    <div v-else-if="!view.stack.hasAnyLayer" class="flex size-full flex-col items-center justify-center gap-3">
      <p v-if="table.map.failure.value" role="alert" class="text-body text-destructive">{{ table.map.failure.value }}</p>
      <LoadingSpinner v-else />
    </div>

    <MapFrame
      v-else
      ref="frame"
      :stack="view.stack"
      fill
      :free="free"
      :rest="rest"
      :focus="focus"
      :controls="false"
      :placing="!!placingChildId"
      :class="[kind === 'standin' ? 'saturate-85' : '', measure.measuring.value || placing || newPlace.aiming.value ? 'cursor-crosshair!' : '']"
      @tap="table.onTap"
      @container-click="pinsLayer?.clearPinned()"
    >
      <MapRegionsLayer
        v-if="hasRegionContent"
        :regions="regions"
        :calibration="view.stack.frameCalibration"
        :image-natural-width="frame?.imageNaturalWidth ?? 0"
        :image-natural-height="frame?.imageNaturalHeight ?? 0"
        mode="browse"
        :party-room-id="null"
        :reachable-room-ids="null"
        :room-state="roomState"
        :to-image-fraction="toImageFraction"
        :show-spaces="siteMapLayers.spaces"
        :show-zones="siteMapLayers.zones"
        :show-grid="siteMapLayers.grid"
        :show-ways="siteMapLayers.ways"
        :ways="siteDoors ?? []"
        :nested-site-ids="nestedSiteIds"
        :show-fog="false"
        :fog-glimpsed="[]"
        @descend="table.openRoomId.value = $event"
      />
      <MapPreparedLayer
        v-if="isPlan && siteMapLayers.prepared"
        :marks="preparedMarks"
        :calibration="view.stack.frameCalibration"
        :image-natural-width="frame?.imageNaturalWidth ?? 0"
        :image-natural-height="frame?.imageNaturalHeight ?? 0"
        @select-room="table.showPrepared"
      />
      <MapRoadsLayer :lines="roadLines" :scale="frame?.scale ?? 1" />
      <MapMeasureLayer :points="measure.points.value" :scale="frame?.scale ?? 1" />
      <MapPinsLayer
        v-if="kind !== 'standin'"
        ref="pinsLayer"
        v-model:pins="pins"
        v-model:placing-child-id="placingChildId"
        :map-key="row?.id ?? null"
        :children="candidates"
        :mode="editingPins || placingChildId ? 'edit' : 'view'"
        interaction="select"
        :selected-id="ui.atlasPinSelectedId"
        :lit-id="view.litPinId"
        show-hidden-pins
        :offer-peek="false"
        :suppress-actions="measure.measuring.value"
        :scale="frame?.scale ?? 1"
        :to-image-fraction="toImageFraction"
        @pin-select="ui.atlasPinSelectedId = $event"
        @pin-go="table.travelTo"
      />
      <MapPartyMarker v-if="party.pin.value" :pin="party.pin.value" :name="party.pin.value.child_name" :scale="frame?.scale ?? 1" @select="ui.atlasPinSelectedId = party.partyPlaceId.value" />
      <MapRouteLine v-if="route" :from="route.from" :to="route.to" :party-place-id="route.partyPlaceId" :destination-id="route.destinationId" :scale="frame?.scale ?? 1" @open="openTravel" />
      <AtlasPinGhosts v-if="placingAll.active.value" :ghosts="placingAll.ghosts.value" :name-of="placingAll.nameOf" :scale="frame?.scale ?? 1" :to-image-fraction="toImageFraction" @move="placingAll.move" />
    </MapFrame>

    <img
      v-if="kind === 'standin'"
      :src="compass"
      alt=""
      class="pointer-events-none absolute size-27.5"
      :style="{ left: `${free.left}px`, bottom: `${free.bottom}px` }"
    />

    <!-- The slips keep to the free rect, above the travel zoom. -->
    <div v-if="view && place" class="pointer-events-none absolute top-3 bottom-3 z-50 flex flex-col items-center justify-between gap-2" :style="slipStyle">
      <AtlasCrumbSlip v-if="crumb && crumbFits" class="pointer-events-auto" :class="crumbClass" :up="above" :name="place.name" :trail="trail" :borrowed-from="borrowedFrom" :pinned="markedHere" @up="table.up" />

      <div class="mt-auto flex min-h-0 max-w-full flex-col items-center gap-2 *:pointer-events-auto">
        <!-- One thing at a time above the bar. -->
        <div v-if="framingHost" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
          <WindowFramer :location="place" :host="framingHost" @close="framingHost = null" />
        </div>
        <div v-else-if="table.openRoom.value" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
          <SiteRoomCard :key="table.openRoom.value.id" :room="table.openRoom.value" @open="table.openSpace" @close="table.openRoomId.value = null" />
        </div>
        <div v-else-if="measure.measuring.value && row" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
          <MapMeasurePanel
            v-model:pace="measure.paceId.value"
            :location-id="row.id"
            :map-url="view.stack.primary?.url ?? null"
            :stand-url="view.stack.standing?.url ?? null"
            :scale="table.measureScale.value"
            :fixed-scale="!!view.windowOn"
            :points="measure.points.value"
            :summary="measure.summary.value"
            @undo="measure.undo()"
            @clear="measure.clear()"
            @close="measure.stop()"
          />
        </div>
        <AtlasPlacingSlip
          v-else-if="placingAll.active.value"
          :ghosts="placingAll.ghosts.value.length"
          :matched="placingAll.matched.value"
          :left-over="placingAll.leftOver.value"
          :place-name="place.name"
          @accept="placingAll.accept"
          @cancel="placingAll.cancel"
        />
        <AtlasNewPlaceSlip
          v-else-if="newPlace.step.value === 'aim' || (newPlace.step.value === 'name' && !newPlace.anchor.value)"
          :key="newPlace.step.value"
          :step="newPlace.step.value"
          :parent-name="newPlace.parent.value?.name ?? place.name"
          :pinned="false"
          :start-type="newPlace.startType.value"
          :busy="newPlace.creating.value"
          @create="newPlace.create"
          @cancel="newPlace.cancel"
          @skip="newPlace.skipPin"
          @full-form="newPlace.fullForm"
        />
        <div v-else-if="table.levelsOpen.value && isSitePlace" data-slip class="flex min-h-0 flex-col gap-2 overflow-y-auto bg-card p-3">
          <p v-if="table.stairs.value" class="flex items-center gap-1 text-caption text-muted-foreground">
            <IconStairs class="h-3 w-3 shrink-0" aria-hidden="true" />
            {{ table.stairs.value }} stair{{ table.stairs.value === 1 ? "" : "s" }} down
          </p>
          <SiteLevelsColumn :location="place" :index="index" :children="placeChildren" @select="table.selectLevel" />
        </div>
        <AtlasMapOffer
          v-else-if="table.offer.value && !tool"
          :form="table.offer.value"
          :name="place.name"
          :host-name="row?.name ?? null"
          :is-site="noMap.isSite.value"
          :is-battle-map="place.is_battle_map"
          :offers-roll="noMap.offersRoll.value"
          :window-host-name="noMap.windowHost.value?.place.name ?? null"
          :can-move="table.offer.value === 'pinned' && !!view.litPinId && view.litExact"
          :moving="table.movingPin.value"
          :busy="noMap.busy.value"
          @close="table.closeOffer"
          @skip="table.closeOffer"
          @draw="noMap.draw"
          @blank-grid="noMap.blankGrid"
          @roll="noMap.roll"
          @show-window="framingHost = noMap.windowHost.value"
          @move-pin="table.movingPin.value = !table.movingPin.value"
          @edit-battle-map="noMap.editBattleMap"
          @show-in-atlas="noMap.showInAtlas"
          @file="noMap.bring"
        />

        <AtlasMapBar
          v-model:tool="tool"
          :compact="compact"
          :edit-map="kind === 'own' && isPlan"
          :explore="isSitePlace"
          :measure="canMeasure"
          :grid="canEdit && !!place?.map_url"
          :pins="canEdit"
          :menu-for="canEdit && kind === 'own' ? place : null"
          :window-on="view.windowOn"
          :show="hasRegionContent"
          :level-label="table.levelLabel.value"
          :levels-open="table.levelsOpen.value"
          :no-own-map="table.offerHidden.value"
          @edit-map="table.editMap"
          @explore="table.explore"
          @toggle-levels="table.levelsOpen.value = !table.levelsOpen.value"
          @reopen-offer="table.reopenOffer"
          @move-window="framingHost = table.map.host.value"
          @zoom="frame?.zoomBy($event)"
          @fit="frame?.fit()"
        >
          <template #show>
            <span v-if="view.stack.frameCalibration" class="flex items-center gap-1 text-caption-sm text-muted-foreground">
              <IconRuler class="h-3 w-3 shrink-0" aria-hidden="true" />
              {{ calibrationReadout(view.stack.frameCalibration) }}
            </span>
            <SiteMapLayerBar :counts="layerCounts" :layers="{ picture: !!view.stack.picture, drawing: !!view.stack.drawing }" />
            <SiteMapLegend mode="browse" :show-room-facts="hasRoomFacts" :show-prepared="siteMapLayers.prepared" :prepared-counts="preparedCounts" />
          </template>
        </AtlasMapBar>

        <!-- Always under the bar where there is something to place (frame 03), whether Pins is on or not; it coexists with the slips above. -->
        <AtlasUnplacedChips v-if="hasStrip" ref="strip" v-model="placingChildId" :candidates="candidates" :unplaced="unplaced" :busy="placingAll.reading.value" @place-all="placingAll.start" />
      </div>
    </div>

    <!-- The name slip opens where the click was (frame 25). -->
    <AtlasNewPlaceSlip
      v-if="newPlace.step.value === 'name' && newPlace.anchor.value && place"
      class="absolute z-50"
      :style="{ left: `${newPlace.anchor.value.x}px`, top: `${newPlace.anchor.value.y}px`, transform: 'translate(-50%, 0.75rem)' }"
      step="name"
      :parent-name="newPlace.parent.value?.name ?? place.name"
      pinned
      :start-type="newPlace.startType.value"
      :busy="newPlace.creating.value"
      @create="newPlace.create"
      @cancel="newPlace.cancel"
    />
    <PaywallModal v-model="newPlace.showPaywall.value" resource="locations" />

    <!-- Where the next tap will put this place (frame 08). -->
    <div v-if="ghost && (placing || newPlace.aiming.value) && place" class="pointer-events-none absolute z-40 flex -translate-x-1/2 flex-col items-center gap-1" :style="{ left: `${ghost.x}px`, top: `${ghost.y}px` }" data-testid="ghost-pin">
      <span class="size-5 -translate-y-1/2 rounded-full border-2 border-dashed border-card bg-gold-500/80" />
      <span data-slip class="whitespace-nowrap bg-card px-3 py-1 text-caption font-semibold text-foreground">{{ newPlace.aiming.value ? "New place: click to put it here" : `${place.name}: click to put it here` }}</span>
    </div>

    <AtlasMapZoom v-if="table.zoomPlan.value" :plan="table.zoomPlan.value" :settling="table.zoomSettling.value" :fill="table.zoomFill.value" @done="table.finishZoom" />
  </div>
</template>

<script setup lang="ts">
/**
 * Props and events, for the screen that lays the table out:
 * - `place`: the full row of the place on the table (`?at=`). May be null while the next row loads; the table keeps
 *   the last one up. Keep this component mounted across places, so travelling can zoom and pan.
 * - `index`: the Atlas index of every place.
 * - `free`: what the cards cover, from `freeInsets`. The slips sit in what is left.
 * - `loading`: a place is on its way, so the stand-in is not the answer yet.
 * - `crumb`: the slip naming where the table is. Off beside the notice boards (frame 26), where it has no room.
 * - `select(id)`: go to that place (change `at`). `open-details`: make sure the details card shows.
 * - `travelTo(id)` (exposed): go there with the continued zoom, for a tree or search pick.
 * - `#empty`: what to say over the stand-in when the campaign has no places.
 * The picked pin, the closed offer and the folded details card are read from and written to the locations UI store.
 */
import { computed, ref, useTemplateRef, watch } from "vue";
import { useElementSize } from "@vueuse/core";
import compass from "@/assets/atlas/compass.svg";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import AtlasCrumbSlip from "@/components/locations/atlas/AtlasCrumbSlip.vue";
import AtlasGridLineUp from "@/components/locations/atlas/AtlasGridLineUp.vue";
import AtlasMapBar from "@/components/locations/atlas/AtlasMapBar.vue";
import AtlasMapOffer from "@/components/locations/atlas/AtlasMapOffer.vue";
import AtlasNewPlaceSlip from "@/components/locations/atlas/AtlasNewPlaceSlip.vue";
import AtlasPinGhosts from "@/components/locations/atlas/AtlasPinGhosts.vue";
import AtlasPlacingSlip from "@/components/locations/atlas/AtlasPlacingSlip.vue";
import AtlasMapZoom from "@/components/locations/atlas/AtlasMapZoom.vue";
import AtlasUnplacedChips from "@/components/locations/atlas/AtlasUnplacedChips.vue";
import WindowFramer from "@/components/locations/atlas/WindowFramer.vue";
import MapFrame from "@/components/locations/map/MapFrame.vue";
import MapMeasureLayer from "@/components/locations/map/MapMeasureLayer.vue";
import MapMeasurePanel from "@/components/locations/map/MapMeasurePanel.vue";
import MapPartyMarker from "@/components/locations/map/MapPartyMarker.vue";
import MapPinsLayer from "@/components/locations/map/MapPinsLayer.vue";
import MapPreparedLayer from "@/components/locations/map/MapPreparedLayer.vue";
import MapRegionsLayer from "@/components/locations/map/MapRegionsLayer.vue";
import MapRoadsLayer from "@/components/locations/map/MapRoadsLayer.vue";
import MapRouteLine from "@/components/locations/map/MapRouteLine.vue";
import SiteLevelsColumn from "@/components/locations/site/SiteLevelsColumn.vue";
import SiteMapLayerBar from "@/components/locations/site/SiteMapLayerBar.vue";
import SiteMapLegend from "@/components/locations/site/SiteMapLegend.vue";
import SiteRoomCard from "@/components/locations/site/SiteRoomCard.vue";
import { useAtlasTable } from "@/composables/locations/useAtlasTable";
import { useAtlasNewPlace } from "@/composables/locations/useAtlasNewPlace";
import { useAtlasPlacing } from "@/composables/locations/useAtlasPlacing";
import { useAtlasParty } from "@/composables/locations/useAtlasParty";
import { atlasRoute } from "@/lib/locations/atlasRoute";
import { useAtlasStripRequest } from "@/composables/locations/useAtlasStripRequest";
import { useNoMapActions } from "@/composables/locations/useNoMapActions";
import { usePasteFiles } from "@/composables/usePasteFiles";
import { IconRuler, IconStairs } from "@/lib/icons";
import { calibrationCellsWide } from "@/lib/locations/gridCalibration";
import type { Insets } from "@/lib/locations/mapPose";
import { standInStack } from "@/lib/locations/standIn";
import { childrenOf, type AtlasIndex } from "@/lib/locations/tree";
import { landmarkSpots } from "@/mapwright/public/landmarkSpots";
import type { HostRow } from "@/mapwright/public/usePlaceMap";
import type { WindowHost } from "@/mapwright/public/window";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { GridCalibration, Location } from "@/types/location.types";

/** Below this much free width (px) the bar keeps only zoom; a site's plan has the widest row. */
const NARROW_BAR = 420;
const NARROW_PLAN_BAR = 480;
const ROOM_FOR_A_CENTRED_CRUMB = 700;
/** The folded details chip sits top right and is wider than the Places slip. */
const ROOM_BESIDE_THE_CHIP = 900;
/** Under this the crumb is an arrow and nothing else; the card that squeezed it says where this is. */
const ROOM_FOR_A_CRUMB = 320;

const { place: given, index, free, loading = false, crumb = true } = defineProps<{
  crumb?: boolean;
  place: Location | null;
  index: AtlasIndex;
  free: Insets;
  loading?: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; "open-details": [] }>();

const ui = useLocationsUiStore();
const root = useTemplateRef<HTMLElement>("root");
const frame = useTemplateRef<InstanceType<typeof MapFrame>>("frame");
const pinsLayer = useTemplateRef<InstanceType<typeof MapPinsLayer>>("pinsLayer");
const { width, height } = useElementSize(root);
const standIn = standInStack();

const table = useAtlasTable({
  place: () => given,
  index: () => index,
  free: () => free,
  frameSize: () => ({ width: width.value, height: height.value }),
  frameOrigin: () => root.value?.getBoundingClientRect(),
  frame,
  pinsLayer,
  select: (id) => emit("select", id),
  openDetails: () => emit("open-details"),
  aim: { active: () => newPlace.aiming.value, pick: (at, px) => newPlace.pick(at, px) },
});
const {
  place, view, row, kind, isPlan, isSitePlace, rest, focus, error, pins, candidates, editingPins, tool, measure,
  roadLines, regions, hasRegionContent, placing,
} = table;
const { siteDoors, preparedMarks, preparedCounts, roomState, hasRoomFacts, nestedSiteIds, layerCounts } = table.layers;
const siteMapLayers = computed(() => ui.siteMapLayers);
const noMap = useNoMapActions(place);

const placingChildId = ref<string | null>(null);
const framingHost = ref<WindowHost<HostRow> | null>(null);
watch(() => place.value?.id, () => {
  placingChildId.value = null;
  framingHost.value = null;
});
// A picked chip arms the map's click with the Pins tool off, as it is; another tool (measure, grid) takes the clicks.
watch(tool, (on) => {
  if (on && on !== "pins") placingChildId.value = null;
});
const unplaced = computed(() => {
  const placed = new Set(pins.value.map((p) => p.child_location_id));
  return candidates.value.filter((c) => !placed.has(c.id));
});

/** The strip of places not on this map: any map of the place's own that takes pins (frame 03, "Always, as drawn"). */
const hasStrip = computed(() => kind.value === "own" && !isPlan.value && (!!placingChildId.value || unplaced.value.length > 0));
const strip = useTemplateRef<InstanceType<typeof AtlasUnplacedChips>>("strip");

const placingAll = useAtlasPlacing({
  pins,
  unplaced,
  scope: () => [place.value?.id, row.value?.id],
  spots: () => landmarkSpots(row.value?.map_recipe),
});

// ── Which tools the map on screen has (README, "Behaviour the frames cannot show"). ──
/** A map of the place's own that is not a site's plan: a site changes its plan in the editor. */
const canEdit = computed(() => kind.value === "own" && !isPlan.value);
const canMeasure = computed(() => kind.value !== "standin" && !isPlan.value);
const party = useAtlasParty({ pins, index: () => index, show: () => kind.value !== "standin" && !isPlan.value });
/** The route from the party's flag to the selected pin, where both stand on this map. */
const route = computed(() => atlasRoute(party.partyPlaceId.value, party.pin.value, ui.atlasPinSelectedId, pins.value));
/** The route's slip opens the details card on its Travel tab. */
function openTravel(): void {
  ui.placeTab = "travel";
  emit("open-details");
}
useAtlasStripRequest({ placeId: () => place.value?.id, hasStrip, reveal: () => strip.value?.reveal() });
const newPlace = useAtlasNewPlace({ place, canPin: canEdit, pins, select: (id) => emit("select", id) });
const compact = computed(
  () => width.value > 0 && width.value - free.left - free.right < (isPlan.value || isSitePlace.value ? NARROW_PLAN_BAR : NARROW_BAR),
);

const placeChildren = computed(() => (place.value ? childrenOf(index, place.value.id) : []));
const above = computed(() => (place.value?.parent_id ? (index.byId.get(place.value.parent_id) ?? null) : null));
/** The places above, farthest first; the details card shows them itself while it is open. */
const trail = computed(() => {
  if (ui.atlasDetailsOpen) return [];
  const chain: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  let next = above.value;
  while (next && !seen.has(next.id)) {
    seen.add(next.id);
    chain.unshift(next);
    next = next.parent_id ? (index.byId.get(next.parent_id) ?? null) : null;
  }
  return chain;
});
const borrowedFrom = computed(() => (kind.value === "borrowed" ? (row.value?.name ?? null) : null));
const markedHere = computed(() => {
  const at = view.value?.resolved;
  return view.value?.litExact === true || (at?.kind === "borrowed" && at.lit?.kind === "region");
});

const freeStyle = computed(() => ({
  paddingTop: `${free.top}px`,
  paddingRight: `${free.right}px`,
  paddingBottom: `${free.bottom}px`,
  paddingLeft: `${free.left}px`,
}));
/**
 * A folded card leaves a slip in a top corner, and a crumb centred on a narrow free map would run under it (frame 04):
 * under the Places slip or the wider details chip it drops a row, where it has the map's whole width.
 */
const crumbClass = computed(() => {
  if (width.value <= 0) return "";
  const room = width.value - free.left - free.right;
  const slipBeside = (!ui.atlasDetailsOpen && room < ROOM_BESIDE_THE_CHIP) || (!ui.atlasPlacesOpen && room < ROOM_FOR_A_CENTRED_CRUMB);
  return slipBeside ? "lg:mt-17" : "";
});
const crumbFits = computed(() => !(width.value > 0 && width.value - free.left - free.right < ROOM_FOR_A_CRUMB));
const slipStyle = computed(() => ({ left: `${free.left}px`, right: `${free.right}px` }));

function calibrationReadout(cal: GridCalibration): string {
  return `${calibrationCellsWide(cal)} cells · 5 ft · origin ${cal.origin_cell_x ?? 0},${cal.origin_cell_y ?? 0}`;
}

function toImageFraction(clientX: number, clientY: number): { x: number; y: number } | null {
  return frame.value?.toImageFraction(clientX, clientY) ?? null;
}

// ── The ghost of the pin about to be placed follows the pointer (frame 08). ──
const ghost = ref<{ x: number; y: number } | null>(null);
function trackGhost(e: PointerEvent): void {
  const box = root.value?.getBoundingClientRect();
  const overMap = (e.target as HTMLElement | null)?.closest?.("[data-slip]") == null;
  ghost.value = (placing.value || newPlace.aiming.value) && box && overMap ? { x: e.clientX - box.left, y: e.clientY - box.top } : null;
}

// ── Drop or paste a map file, while the place has none of its own. ──
const droppable = computed(() => !!view.value && view.value.resolved.kind !== "own" && !noMap.busy.value);
const dragging = ref(false);
function onDragOver(e: DragEvent): void {
  if (!droppable.value) return;
  e.preventDefault();
  dragging.value = true;
}
function onDragLeave(e: DragEvent): void {
  if (!root.value?.contains(e.relatedTarget as Node | null)) dragging.value = false;
}
function onDrop(e: DragEvent): void {
  if (!droppable.value) return;
  e.preventDefault();
  dragging.value = false;
  const file = e.dataTransfer?.files[0];
  if (file) noMap.bring(file);
}
usePasteFiles(root, ([file]) => noMap.bring(file), { enabled: droppable });

defineExpose({ travelTo: table.travelTo });
</script>
