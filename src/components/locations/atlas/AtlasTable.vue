<template>
  <!--
    The DM's table (#1460): `AtlasTableView`, which anyone's table is, with what only the DM has on it: a site's plan
    with its rooms and levels, the pins' edits, the offer on a map that is not the place's own, placing and new places.
    The whole table takes a dropped or pasted file while the place has no map of its own.
  -->
  <AtlasTableView
    ref="tableView"
    v-model:placing-child-id="placingChildId"
    :class="dragging ? 'ring-2 ring-primary ring-inset' : ''"
    :table="table"
    :index="index"
    :free="free"
    :loading="loading"
    :crumb="crumb"
    :replaced="tool === 'grid' && !!place?.map_url"
    :rest="frameRest"
    :reveal="dm.roomReveal.value"
    :crosshair="placing || newPlace.aiming.value"
    :top-slip="!!framingHost || (!!dm.openRoom.value && (phone || !roomCardStyle))"
    :controls="phone || !placingAll.active.value"
    :site-bar="isSitePlace"
    :more-tools="(canEdit && kind === 'own') || dm.offerHidden.value"
    :candidates="candidates"
    :pin-mode="editingPins || placingChildId ? 'edit' : 'view'"
    show-hidden-pins
    :compass="compass"
    dim-stand-in
    @open-details="emit('open-details')"
    @dragenter="onDragOver"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
    @pointermove="trackGhost"
    @pointerleave="ghost = null"
  >
    <template #empty><slot name="empty" /></template>

    <template #replace>
      <AtlasGridLineUp v-if="place?.map_url" :location="place" :map-url="place.map_url" @close="tool = null" />
    </template>

    <template v-if="view" #layers>
      <MapRegionsLayer
        v-if="isPlan"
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
        :nested-site-ids="roomIds"
        :show-fog="false"
        :fog-glimpsed="[]"
        :lit-room-id="dm.litRoomId.value"
        :lit-way-id="ui.atlasLitWayId"
        @descend="dm.pickRoom"
      />
      <MapPreparedLayer
        v-if="isPlan && siteMapLayers.prepared"
        :marks="preparedMarks"
        :calibration="view.stack.frameCalibration"
        :image-natural-width="frame?.imageNaturalWidth ?? 0"
        :image-natural-height="frame?.imageNaturalHeight ?? 0"
        @select-room="dm.showPrepared"
      />
    </template>

    <template #top-layers>
      <AtlasPinGhosts v-if="placingAll.active.value" :ghosts="placingAll.ghosts.value" :name-of="placingAll.nameOf" :scale="frame?.scale ?? 1" :to-image-fraction="toImageFraction" @move="placingAll.move" />
    </template>

    <template #more>
      <AtlasMapMore
        v-model:tool="tool"
        :tools="mapTools"
        :menu-for="canEdit && kind === 'own' ? place : null"
        :window-on="view?.windowOn ?? null"
        :no-own-map="dm.offerHidden.value"
        @move-window="framingHost = table.map.host.value"
        @reopen-offer="dm.reopenOffer"
      />
    </template>

    <template #top-slip>
      <div v-if="framingHost && place" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
        <WindowFramer :location="place" :host="framingHost" @close="framingHost = null" />
      </div>
      <div v-else-if="dm.openRoom.value" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
        <SiteRoomCard :key="dm.openRoom.value.id" :room="dm.openRoom.value" @open="dm.openSpace" @close="dm.openRoomId.value = null" />
      </div>
    </template>

    <template v-if="view && row" #measure>
      <MapMeasureDmPanel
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
    </template>

    <template v-if="place" #slips>
      <AtlasPlacingSlip
        v-if="placingAll.active.value"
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
        :parent-name="newParentName"
        :pinned="false"
        :start-type="newPlace.startType.value"
        :busy="newPlace.creating.value"
        @create="newPlace.create"
        @cancel="newPlace.cancel"
        @skip="newPlace.skipPin"
        @full-form="newPlace.fullForm"
      />
      <div v-else-if="dm.levelsOpen.value && site" data-slip class="flex min-h-0 flex-col gap-2 overflow-y-auto bg-card p-3">
        <p v-if="dm.stairs.value" class="flex items-center gap-1 text-caption text-muted-foreground">
          <IconStairs class="h-3 w-3 shrink-0" aria-hidden="true" />
          {{ dm.stairs.value }} stair{{ dm.stairs.value === 1 ? "" : "s" }} down
        </p>
        <SiteLevelsColumn :location="site" :index="index" :children="placeChildren" @select="dm.selectLevel" />
      </div>
      <AtlasMapOffer
        v-else-if="dm.offer.value && !tool"
        :form="dm.offer.value"
        :name="place.name"
        :host-name="row?.name ?? null"
        :is-site="noMap.isSite.value"
        :is-battle-map="place.is_battle_map"
        :offers-roll="noMap.offersRoll.value"
        :window-host-name="noMap.windowHost.value?.place.name ?? null"
        :can-move="dm.offer.value === 'pinned' && !!view?.litPinId && view.litExact"
        :moving="dm.movingPin.value"
        :busy="noMap.busy.value"
        @close="dm.closeOffer"
        @skip="dm.closeOffer"
        @draw="noMap.draw"
        @blank-grid="noMap.blankGrid"
        @roll="noMap.roll"
        @show-window="framingHost = noMap.windowHost.value"
        @move-pin="dm.movingPin.value = !dm.movingPin.value"
        @edit-battle-map="noMap.editBattleMap"
        @show-in-atlas="noMap.showInAtlas"
        @file="noMap.bring"
      />
    </template>

    <template #bar="{ compact }">
      <AtlasMapBar
        v-model:tool="tool"
        :phone="phone"
        :compact="compact"
        :edit-map="editsPlan"
        :explore="isSitePlace"
        :measure="canMeasure"
        :grid="canEdit && !!place?.map_url"
        :pins="canEdit"
        :menu-for="canEdit && kind === 'own' ? place : null"
        :window-on="view?.windowOn ?? null"
        :show="hasRegionContent || editsPlan"
        :level-label="phone ? dm.levelShort.value : dm.levelLabel.value"
        :levels-open="dm.levelsOpen.value"
        :no-own-map="dm.offerHidden.value"
        @edit-map="dm.editMap"
        @explore="dm.explore"
        @toggle-levels="dm.levelsOpen.value = !dm.levelsOpen.value"
        @reopen-offer="dm.reopenOffer"
        @move-window="framingHost = table.map.host.value"
        @zoom="frame?.zoomBy($event)"
        @fit="frame?.fit()"
      >
        <template #show>
          <span v-if="view?.stack.frameCalibration" class="flex items-center gap-1 text-caption-sm text-muted-foreground">
            <IconRuler class="h-3 w-3 shrink-0" aria-hidden="true" />
            {{ calibrationReadout(view.stack.frameCalibration) }}
          </span>
          <SiteMapLayerBar :counts="layerCounts" :layers="{ picture: !!view?.stack.picture, drawing: !!view?.stack.drawing }" />
          <SiteMapLegend mode="browse" :show-room-facts="hasRoomFacts" :show-prepared="siteMapLayers.prepared" :prepared-counts="preparedCounts" />
        </template>
      </AtlasMapBar>
    </template>

    <!-- Always under the bar where there is something to place (frame 03), whether Pins is on or not; it coexists with the slips above. -->
    <template #under-bar>
      <AtlasUnplacedChips v-if="hasStrip && !placingAll.active.value" ref="strip" v-model="placingChildId" :candidates="candidates" :unplaced="unplaced" :busy="placingAll.reading.value" :touch="phone" @place-all="placingAll.start" />
    </template>

    <template #overlay>
      <!-- On the desk the room's card sits on the lit room, above it (frame 06), and follows pan and zoom. -->
      <div
        v-if="roomCardStyle && !phone"
        ref="roomCardEl"
        data-slip
        class="absolute z-50 bg-card p-3"
        :style="roomCardStyle"
        data-testid="room-card-anchor"
      >
        <SiteRoomCard :key="dm.openRoom.value?.id" :room="dm.openRoom.value!" @open="dm.openSpace" @close="dm.openRoomId.value = null" />
      </div>

      <!-- The name slip opens where the click was (frame 25). -->
      <AtlasNewPlaceSlip
        v-if="newPlace.step.value === 'name' && newPlace.anchor.value && place"
        class="absolute z-50"
        :style="{ left: `${newPlace.anchor.value.x}px`, top: `${newPlace.anchor.value.y}px`, transform: 'translate(-50%, 0.75rem)' }"
        step="name"
        :parent-name="newParentName"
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
    </template>
  </AtlasTableView>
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
import { computed, nextTick, onScopeDispose, ref, useTemplateRef, watch } from "vue";
import { useElementBounding } from "@vueuse/core";
import { storeToRefs } from "pinia";
import compass from "@/assets/atlas/compass.svg";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import AtlasGridLineUp from "@/components/locations/atlas/AtlasGridLineUp.vue";
import AtlasMapBar from "@/components/locations/atlas/AtlasMapBar.vue";
import AtlasMapMore from "@/components/locations/atlas/AtlasMapMore.vue";
import AtlasMapOffer from "@/components/locations/atlas/AtlasMapOffer.vue";
import AtlasNewPlaceSlip from "@/components/locations/atlas/AtlasNewPlaceSlip.vue";
import AtlasPinGhosts from "@/components/locations/atlas/AtlasPinGhosts.vue";
import AtlasPlacingSlip from "@/components/locations/atlas/AtlasPlacingSlip.vue";
import AtlasTableView from "@/components/locations/atlas/AtlasTableView.vue";
import AtlasUnplacedChips from "@/components/locations/atlas/AtlasUnplacedChips.vue";
import WindowFramer from "@/components/locations/atlas/WindowFramer.vue";
import MapMeasureDmPanel from "@/components/locations/map/MapMeasureDmPanel.vue";
import MapPreparedLayer from "@/components/locations/map/MapPreparedLayer.vue";
import MapRegionsLayer from "@/components/locations/map/MapRegionsLayer.vue";
import SiteLevelsColumn from "@/components/locations/site/SiteLevelsColumn.vue";
import SiteMapLayerBar from "@/components/locations/site/SiteMapLayerBar.vue";
import SiteMapLegend from "@/components/locations/site/SiteMapLegend.vue";
import SiteRoomCard from "@/components/locations/site/SiteRoomCard.vue";
import { useAtlasDmTable } from "@/composables/locations/useAtlasDmTable";
import { useAtlasNewPlace } from "@/composables/locations/useAtlasNewPlace";
import { useAtlasPlacing } from "@/composables/locations/useAtlasPlacing";
import { useAtlasStripRequest } from "@/composables/locations/useAtlasStripRequest";
import { useNoMapActions } from "@/composables/locations/useNoMapActions";
import { useHeldWhile } from "@/composables/locations/useHeldWhile";
import { useBelow } from "@/composables/useBreakpoint";
import { usePasteFiles } from "@/composables/usePasteFiles";
import { IconRuler, IconStairs } from "@/lib/icons";
import { calibrationCellsWide } from "@/lib/locations/gridCalibration";
import type { Insets } from "@/lib/locations/mapPose";
import { boxInFrame, roomBoxFraction, roomCardPosition } from "@/lib/locations/roomCardAnchor";
import { mapToolsFor } from "@/lib/locations/mapTools";
import { childrenOf, type AtlasIndex } from "@/lib/locations/tree";
import { landmarkSpots } from "@/mapwright/public/landmarkSpots";
import type { HostRow } from "@/mapwright/public/usePlaceMap";
import type { WindowHost } from "@/mapwright/public/window";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { GridCalibration, Location } from "@/types/location.types";

const { place: given, index, free, loading = false, crumb = true } = defineProps<{
  crumb?: boolean;
  place: Location | null;
  index: AtlasIndex;
  free: Insets;
  loading?: boolean;
}>();

const emit = defineEmits<{ select: [id: string]; "open-details": [] }>();

const ui = useLocationsUiStore();
const tableView = useTemplateRef<InstanceType<typeof AtlasTableView>>("tableView");
const root = computed(() => tableView.value?.root ?? null);
const frame = computed(() => tableView.value?.frame ?? null);
const pinsLayer = computed(() => tableView.value?.pinsLayer ?? null);
function toImageFraction(clientX: number, clientY: number): { x: number; y: number } | null {
  return tableView.value?.toImageFraction(clientX, clientY) ?? null;
}

const dm = useAtlasDmTable({
  place: () => given,
  index: () => index,
  free: () => tableView.value?.mapFree ?? free,
  frameSize: () => ({ width: tableView.value?.width ?? 0, height: tableView.value?.height ?? 0 }),
  frameOrigin: () => root.value?.getBoundingClientRect(),
  frame,
  pinsLayer,
  select: (id) => emit("select", id),
  openDetails: () => emit("open-details"),
  aim: { active: () => newPlace.aiming.value, pick: (at, px) => newPlace.pick(at, px) },
});
const { table, candidates, pins, editingPins, site, editsPlan, isSitePlace, regions, hasRegionContent, placing } = dm;
const { place, view, row, kind, isPlan, rest, tool, measure } = table;
const { siteDoors, preparedMarks, preparedCounts, roomState, hasRoomFacts, layerCounts } = dm.layers;
/** Every room of a plan answers a click with its card (frame 06), not only a nested site. */
const roomIds = computed(() => new Set(dm.spaces.value.map((s) => s.id)));
/** Below `lg` the screen is the phone's: the map fills it, with the details as a sheet (frames 17 and 18). */
const phone = useBelow("lg");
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
/** The tools of the map on screen: the desk's bar reads the same list (`mapToolsFor`) from the same three flags. */
const mapTools = computed(() => mapToolsFor({ measure: canMeasure.value, grid: canEdit.value && !!place.value?.map_url, pins: canEdit.value }));
// Place all's ghosts take the whole map (frames 11 and 30): the phone's sheet steps down to its handle, the desk's
// cards fold to their slips (the details one reads "placing", about the place on the table), and a tool that would take the map or the placing slip's room is put down.
const { atlasSheetHeight, atlasDetailsOpen, atlasPlacesOpen, atlasPlacing } = storeToRefs(ui);
const placingUp = () => placingAll.active.value;
useHeldWhile(placingUp, () => phone.value, atlasSheetHeight, () => "handle");
useHeldWhile(placingUp, () => !phone.value, atlasDetailsOpen, () => false);
useHeldWhile(placingUp, () => !phone.value, atlasPlacesOpen, () => false);
watch(placingUp, (up) => {
  atlasPlacing.value = up;
  if (up) ui.atlasPinSelectedId = null;
});
onScopeDispose(() => { atlasPlacing.value = false; });
useHeldWhile(placingUp, () => true, tool, (was) => (was === "pins" ? was : null));
/** Place all on a phone shows the whole picture, so every ghost can be reached without panning (frame 30). */
const frameRest = computed(() => (phone.value && placingAll.active.value ? "contain" : rest.value));

/** The Here tab's button: with the sheet raised the strip is not on screen, so the sheet comes down to rest first. */
async function revealStrip(): Promise<void> {
  if (!tableView.value?.slipsFit) {
    ui.atlasSheetHeight = "rest";
    await nextTick();
    await nextTick();
  }
  strip.value?.reveal();
}
useAtlasStripRequest({ placeId: () => place.value?.id, hasStrip, reveal: () => void revealStrip() });
const newPlace = useAtlasNewPlace({ place, canPin: canEdit, pins, select: (id) => emit("select", id) });
// A raised sheet leaves no room for the new place's slip, or for the click on the map.
useHeldWhile(() => newPlace.step.value !== null, () => phone.value, atlasSheetHeight, () => "handle");
/** The place it is made inside: the one whose card was pressed, which is a picked pin's and not the table's. */
const newParentName = computed(() => index.byId.get(ui.atlasNewPlace?.parentId ?? "")?.name ?? place.value?.name ?? "");

const placeChildren = computed(() => (place.value ? childrenOf(index, place.value.id) : []));

function calibrationReadout(cal: GridCalibration): string {
  return `${calibrationCellsWide(cal)} cells · 5 ft · origin ${cal.origin_cell_x ?? 0},${cal.origin_cell_y ?? 0}`;
}

// ── The room's card, anchored on the lit room (frame 06). ──
/** Before the card is measured it is about this big (px): a w-64 card and its padding. */
const ROOM_CARD_GUESS = { width: 280, height: 130 };
/** The air between the card and its room (px), and the band at the top the crumb slip keeps. */
const ROOM_CARD_GAP = 12;
const CRUMB_BAND = 64;
const roomCardEl = useTemplateRef<HTMLElement>("roomCardEl");
const roomCardSize = useElementBounding(roomCardEl);
const roomCardStyle = computed(() => {
  const room = dm.openRoom.value;
  const f = frame.value;
  const calibration = view.value?.stack.frameCalibration;
  if (!room || !f || !calibration || !f.imageNaturalWidth || !f.imageNaturalHeight) return null;
  const region = regions.value.find((r) => r.space_location_id === room.id && r.cells.length > 0);
  const natural = { width: f.imageNaturalWidth, height: f.imageNaturalHeight };
  const box = region ? roomBoxFraction(region.cells, calibration, natural.width, natural.height) : null;
  if (!box) return null;
  const measured = roomCardSize.width.value > 0 && roomCardSize.height.value > 0;
  const card = measured ? { width: roomCardSize.width.value, height: roomCardSize.height.value } : ROOM_CARD_GUESS;
  const k = tableView.value?.keep;
  if (!k) return null;
  const bounds = { x: k.x + ROOM_CARD_GAP / 2, y: k.y + CRUMB_BAND, width: Math.max(1, k.width - ROOM_CARD_GAP), height: Math.max(1, k.height - CRUMB_BAND) };
  const at = roomCardPosition(boxInFrame(box, natural, { tx: f.tx, ty: f.ty, scale: f.scale }), card, bounds, ROOM_CARD_GAP);
  return { left: `${at.x}px`, top: `${at.y}px` };
});

// ── The ghost of the pin about to be placed follows the pointer (frame 08). ──
const ghost = ref<{ x: number; y: number } | null>(null);
function trackGhost(e: PointerEvent): void {
  const box = root.value?.getBoundingClientRect();
  const overMap = (e.target as HTMLElement | null)?.closest?.("[data-slip]") == null;
  // A finger has no hover: its ghost would sit where it last touched. A tap places, as the strip says.
  const hovering = e.pointerType !== "touch";
  ghost.value = hovering && (placing.value || newPlace.aiming.value) && box && overMap ? { x: e.clientX - box.left, y: e.clientY - box.top } : null;
}

// ── Drop or paste a map file, while the place has none of its own. ──
// A room's map is its site's plan: a file dropped there would replace the site's picture by accident, so no drop.
const droppable = computed(() => {
  const at = view.value?.resolved.kind;
  return !!at && at !== "own" && at !== "plan" && !noMap.busy.value;
});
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
