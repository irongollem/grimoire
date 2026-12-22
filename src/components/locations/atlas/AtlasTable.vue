<template>
  <!--
    The Atlas table (#1460): one map edge to edge, its slips floating over the part the cards leave free. Frames 01
    and 02 (own map), 05 (aim), 07 and 08 (borrowed), 09 and 10 (stand-in). The state is `useAtlasTable`; the card
    cut-outs come in as `free`. The whole table takes a dropped or pasted file while the place has no map of its own.
  -->
  <div
    ref="root"
    class="relative isolate size-full overflow-clip bg-muted/30"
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
        <MapFrame :stack="standIn" fill :free="mapFree" :controls="false" class="saturate-85" />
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
      :free="mapFree"
      :rest="frameRest"
      :focus="focus"
      :reveal="table.roomReveal.value"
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
        :nested-site-ids="roomIds"
        :show-fog="false"
        :fog-glimpsed="[]"
        :lit-room-id="table.litRoomId.value"
        :lit-way-id="ui.atlasLitWayId"
        @descend="table.pickRoom"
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
      <MapPartyMarker v-if="party.pin.value" :pin="party.pin.value" :name="party.pin.value.child_name" :scale="frame?.scale ?? 1" :to-frame="toFrame" :keep="keep" @select="ui.atlasPinSelectedId = party.partyPlaceId.value" />
      <MapRouteLine v-if="route" :from="route.from" :to="route.to" :party-place-id="route.partyPlaceId" :destination-id="route.destinationId" :scale="frame?.scale ?? 1" :to-frame="toFrame" :keep="keep" @open="openTravel" />
      <AtlasPinGhosts v-if="placingAll.active.value" :ghosts="placingAll.ghosts.value" :name-of="placingAll.nameOf" :scale="frame?.scale ?? 1" :to-image-fraction="toImageFraction" @move="placingAll.move" />
    </MapFrame>

    <img
      v-if="kind === 'standin'"
      :src="compass"
      alt=""
      class="pointer-events-none absolute size-27.5"
      :style="compassStyle"
      data-testid="standin-compass"
    />

    <!-- The slips keep to the free rect, above the travel zoom. On a phone the free rect is what the sheet leaves, and
         the top row takes the band above the map's own part of it (frame 17). -->
    <div v-if="view && place && slipsFit" class="pointer-events-none absolute z-50 flex flex-col items-center justify-between gap-2" :style="slipStyle" data-testid="slip-layer">
      <AtlasPhoneTopRow
        v-if="phone"
        :up="above"
        :name="place.name"
        :borrowed-from="borrowedFrom"
        :pinned="markedHere"
        :expanded="ui.atlasSheetHeight === 'handle'"
        @places="ui.openAtlasCard('places', true)"
        @up="table.up"
        @expand="ui.atlasSheetHeight = ui.atlasSheetHeight === 'handle' ? 'rest' : 'handle'"
      >
        <template v-if="phoneMore" #more>
          <AtlasMapMore
            v-model:tool="tool"
            :tools="mapTools"
            :menu-for="canEdit && kind === 'own' ? place : null"
            :window-on="view.windowOn"
            :no-own-map="table.offerHidden.value"
            @move-window="framingHost = table.map.host.value"
            @reopen-offer="table.reopenOffer"
          />
        </template>
      </AtlasPhoneTopRow>
      <AtlasCrumbSlip v-else-if="crumb && crumbFits" class="pointer-events-auto" :class="crumbClass" :up="above" :name="place.name" :trail="trail" :borrowed-from="borrowedFrom" :pinned="markedHere" @up="table.up" />

      <div class="mt-auto flex min-h-0 max-w-full flex-col items-center gap-2 *:pointer-events-auto">
        <!-- Zoom keeps to the phone's right edge, above the other slips, where the bar has no room for it. -->
        <div v-if="phone" data-slip class="flex gap-1 self-end bg-card p-1" data-testid="phone-zoom" role="toolbar" aria-label="Zoom">
          <AtlasZoomButtons @zoom="frame?.zoomBy($event)" @fit="frame?.fit()" />
        </div>
        <!-- One thing at a time above the bar. -->
        <div v-if="framingHost" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
          <WindowFramer :location="place" :host="framingHost" @close="framingHost = null" />
        </div>
        <div v-else-if="table.openRoom.value && (phone || !roomCardStyle)" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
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
        <div v-else-if="table.levelsOpen.value && site" data-slip class="flex min-h-0 flex-col gap-2 overflow-y-auto bg-card p-3">
          <p v-if="table.stairs.value" class="flex items-center gap-1 text-caption text-muted-foreground">
            <IconStairs class="h-3 w-3 shrink-0" aria-hidden="true" />
            {{ table.stairs.value }} stair{{ table.stairs.value === 1 ? "" : "s" }} down
          </p>
          <SiteLevelsColumn :location="site" :index="index" :children="placeChildren" @select="table.selectLevel" />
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
          :phone="phone"
          :compact="compact"
          :edit-map="editsPlan"
          :explore="isSitePlace"
          :measure="canMeasure"
          :grid="canEdit && !!place?.map_url"
          :pins="canEdit"
          :menu-for="canEdit && kind === 'own' ? place : null"
          :window-on="view.windowOn"
          :show="hasRegionContent"
          :level-label="phone ? table.levelShort.value : table.levelLabel.value"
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
        <AtlasUnplacedChips v-if="hasStrip && !(phone && placingAll.active.value)" ref="strip" v-model="placingChildId" :candidates="candidates" :unplaced="unplaced" :busy="placingAll.reading.value" :touch="phone" @place-all="placingAll.start" />
      </div>
    </div>

    <!-- On the desk the room's card sits on the lit room, above it (frame 06), and follows pan and zoom. -->
    <div
      v-if="roomCardStyle && !phone"
      ref="roomCardEl"
      data-slip
      class="absolute z-50 bg-card p-3"
      :style="roomCardStyle"
      data-testid="room-card-anchor"
    >
      <SiteRoomCard :key="table.openRoom.value?.id" :room="table.openRoom.value!" @open="table.openSpace" @close="table.openRoomId.value = null" />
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
import { computed, nextTick, ref, useTemplateRef, watch } from "vue";
import { useElementBounding, useElementSize } from "@vueuse/core";
import compass from "@/assets/atlas/compass.svg";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import AtlasCrumbSlip from "@/components/locations/atlas/AtlasCrumbSlip.vue";
import AtlasGridLineUp from "@/components/locations/atlas/AtlasGridLineUp.vue";
import AtlasMapBar from "@/components/locations/atlas/AtlasMapBar.vue";
import AtlasMapMore from "@/components/locations/atlas/AtlasMapMore.vue";
import AtlasPhoneTopRow from "@/components/locations/atlas/AtlasPhoneTopRow.vue";
import AtlasZoomButtons from "@/components/locations/atlas/AtlasZoomButtons.vue";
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
import { useSheetWhile } from "@/composables/locations/useSheetWhile";
import { useBelow } from "@/composables/useBreakpoint";
import { usePasteFiles } from "@/composables/usePasteFiles";
import { IconRuler, IconStairs } from "@/lib/icons";
import { calibrationCellsWide } from "@/lib/locations/gridCalibration";
import { freeRect, type Insets } from "@/lib/locations/mapPose";
import { boxInFrame, roomBoxFraction, roomCardPosition } from "@/lib/locations/roomCardAnchor";
import { mapToolsFor } from "@/lib/locations/mapTools";
import { standInStack } from "@/lib/locations/standIn";
import { childrenOf, type AtlasIndex } from "@/lib/locations/tree";
import { landmarkSpots } from "@/mapwright/public/landmarkSpots";
import type { HostRow } from "@/mapwright/public/usePlaceMap";
import type { WindowHost } from "@/mapwright/public/window";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { GridCalibration, Location } from "@/types/location.types";

/** The free height (px) a phone needs for its top row and one row of slips over the map. */
const PHONE_SLIPS_MIN_HEIGHT = 160;
/** What the phone's zoom slip and bar row take above the sheet (px): a map shown whole rests above them. */
const PHONE_ROW_ROOM = 104;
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
  free: () => mapFree.value,
  frameSize: () => ({ width: width.value, height: height.value }),
  frameOrigin: () => root.value?.getBoundingClientRect(),
  frame,
  pinsLayer,
  select: (id) => emit("select", id),
  openDetails: () => emit("open-details"),
  aim: { active: () => newPlace.aiming.value, pick: (at, px) => newPlace.pick(at, px) },
});
const {
  place, view, row, kind, isPlan, isSitePlace, site, editsPlan, rest, focus, error, pins, candidates, editingPins, tool, measure,
  roadLines, regions, hasRegionContent, placing,
} = table;
const { siteDoors, preparedMarks, preparedCounts, roomState, hasRoomFacts, layerCounts } = table.layers;
/** Every room of a plan answers a click with its card (frame 06), not only a nested site. */
const roomIds = computed(() => new Set(table.spaces.value.map((s) => s.id)));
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
/** The "…" is drawn where there is something behind it. */
const phoneMore = computed(() => mapTools.value.length > 0 || (canEdit.value && kind.value === "own") || table.offerHidden.value);
const party = useAtlasParty({ pins, index: () => index, show: () => kind.value !== "standin" && !isPlan.value });
/** The route from the party's flag to the selected pin, where both stand on this map. */
const route = computed(() => atlasRoute(party.partyPlaceId.value, party.pin.value, ui.atlasPinSelectedId, pins.value));
/** The route's slip opens the details card on its Travel tab. */
function openTravel(): void {
  ui.placeTab = "travel";
  emit("open-details");
}
// Place all's ghosts take the whole map: the sheet steps down to its handle while they are there.
useSheetWhile(() => placingAll.active.value, () => phone.value);
/** Place all on a phone shows the whole picture, so every ghost can be reached without panning (frame 30). */
const frameRest = computed(() => (phone.value && placingAll.active.value ? "contain" : rest.value));
/** Where the map aims: with no slips over it the band they would take is map too, so the strip is aimed into whole. */
const mapFree = computed(() => {
  if (!slipsFit.value) return { ...free, top: 0 };
  // A plan or a blank grid is shown whole, so on a phone it rests above the zoom and the bar's row, not under them.
  return phone.value && frameRest.value === "contain" ? { ...free, bottom: free.bottom + PHONE_ROW_ROOM } : free;
});

/** The Here tab's button: with the sheet raised the strip is not on screen, so the sheet comes down to rest first. */
async function revealStrip(): Promise<void> {
  if (!slipsFit.value) {
    ui.atlasSheetHeight = "rest";
    await nextTick();
    await nextTick();
  }
  strip.value?.reveal();
}
useAtlasStripRequest({ placeId: () => place.value?.id, hasStrip, reveal: () => void revealStrip() });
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
  return view.value?.litExact === true || at?.kind === "plan";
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
/** The stand-in's compass: on a desk it sits in the free rect's bottom-left corner; on a phone the sheet and the offer slip
 *  take the bottom, so it sits top left under the Places button, as frame 23 draws it. */
const compassStyle = computed(() =>
  phone.value ? { left: "0.75rem", top: "4.25rem" } : { left: `${free.left}px`, bottom: `${free.bottom}px` },
);
const crumbFits = computed(() => !(width.value > 0 && width.value - free.left - free.right < ROOM_FOR_A_CRUMB));
/** The slips' layer is the free rect; on a phone its top is the band the top row sits in, above what the map aims into. */
const slipStyle = computed(() => ({
  left: `${free.left}px`,
  right: `${free.right}px`,
  top: phone.value ? "0.5rem" : `${free.top}px`,
  bottom: `${free.bottom}px`,
}));

function calibrationReadout(cal: GridCalibration): string {
  return `${calibrationCellsWide(cal)} cells · 5 ft · origin ${cal.origin_cell_x ?? 0},${cal.origin_cell_y ?? 0}`;
}

/** An image point on the table, in its own pixels: the map is placed at `tx`, `ty` at the zoom `scale`. */
function toFrame(at: { x: number; y: number }): { x: number; y: number } | null {
  const f = frame.value;
  if (!f || !f.imageNaturalWidth || !f.imageNaturalHeight) return null;
  return { x: f.tx + at.x * f.imageNaturalWidth * f.scale, y: f.ty + at.y * f.imageNaturalHeight * f.scale };
}
const frameBox = () => ({ width: width.value, height: height.value });
/** The part of the table the map aims into, in its own pixels: what the route chip stays inside. */
const keep = computed(() => freeRect(frameBox(), mapFree.value));
/**
 * Raised, the sheet leaves the map a strip (frame 18) with no room for a row of slips, which the frame draws none
 * of; the map alone is what is left on screen. Unmeasured (0, or no number yet) counts as fitting, so nothing flashes in on load.
 */
const slipsFit = computed(() => !phone.value || !(height.value > 0) || freeRect(frameBox(), free).height >= PHONE_SLIPS_MIN_HEIGHT);

// ── The room's card, anchored on the lit room (frame 06). ──
/** Before the card is measured it is about this big (px): a w-64 card and its padding. */
const ROOM_CARD_GUESS = { width: 280, height: 130 };
/** The air between the card and its room (px), and the band at the top the crumb slip keeps. */
const ROOM_CARD_GAP = 12;
const CRUMB_BAND = 64;
const roomCardEl = useTemplateRef<HTMLElement>("roomCardEl");
const roomCardSize = useElementBounding(roomCardEl);
const roomCardStyle = computed(() => {
  const room = table.openRoom.value;
  const f = frame.value;
  const calibration = view.value?.stack.frameCalibration;
  if (!room || !f || !calibration || !f.imageNaturalWidth || !f.imageNaturalHeight) return null;
  const region = regions.value.find((r) => r.space_location_id === room.id && r.cells.length > 0);
  const natural = { width: f.imageNaturalWidth, height: f.imageNaturalHeight };
  const box = region ? roomBoxFraction(region.cells, calibration, natural.width, natural.height) : null;
  if (!box) return null;
  const measured = roomCardSize.width.value > 0 && roomCardSize.height.value > 0;
  const card = measured ? { width: roomCardSize.width.value, height: roomCardSize.height.value } : ROOM_CARD_GUESS;
  const k = keep.value;
  const bounds = { x: k.x + ROOM_CARD_GAP / 2, y: k.y + CRUMB_BAND, width: Math.max(1, k.width - ROOM_CARD_GAP), height: Math.max(1, k.height - CRUMB_BAND) };
  const at = roomCardPosition(boxInFrame(box, natural, { tx: f.tx, ty: f.ty, scale: f.scale }), card, bounds, ROOM_CARD_GAP);
  return { left: `${at.x}px`, top: `${at.y}px` };
});

function toImageFraction(clientX: number, clientY: number): { x: number; y: number } | null {
  return frame.value?.toImageFraction(clientX, clientY) ?? null;
}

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
