<template>
  <!--
    The Atlas table as anyone reads it (#1460): one map edge to edge, its slips floating over the part the cards leave
    free. Frames 01 and 02 (own map), 05 (aim), 07 and 08 (borrowed), 15 and 21 (player). The state is `useAtlasTable`;
    the card cut-outs come in as `free`. What only the DM has on it comes in through the slots (`AtlasTable`), so a
    player's bundle does not carry it.
  -->
  <div ref="root" class="relative isolate size-full overflow-clip bg-muted/30">
    <div v-if="!view" class="flex size-full flex-col items-center justify-center gap-3">
      <template v-if="place || loading">
        <p v-if="error" role="alert" class="text-body text-destructive">Could not open this place's map.</p>
        <LoadingSpinner v-else />
      </template>
      <template v-else>
        <MapFrame :stack="emptyMap" fill :free="mapFree" :controls="false" :class="dimStandIn ? 'saturate-85' : ''" />
        <div class="absolute z-50" data-testid="empty-slot"><slot name="empty" /></div>
      </template>
    </div>

    <!-- Something of the DM's takes the map's own spot (lining the grid up); the bar stays, so it can be left there. -->
    <div v-else-if="replaced" class="absolute inset-0 overflow-y-auto" :style="freeStyle">
      <slot name="replace" />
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
      :reveal="reveal"
      :controls="false"
      :placing="!!placingChildId"
      :class="[kind === 'standin' && dimStandIn ? 'saturate-85' : '', measure.measuring.value || crosshair ? 'cursor-crosshair!' : '']"
      @tap="table.onTap"
      @container-click="pinsLayer?.clearPinned()"
    >
      <slot name="layers" />
      <MapRoadsLayer :lines="roadLines" :scale="frame?.scale ?? 1" />
      <MapMeasureLayer :points="measure.points.value" :scale="frame?.scale ?? 1" />
      <MapPinsLayer
        v-if="kind !== 'standin'"
        ref="pinsLayer"
        v-model:pins="pins"
        v-model:placing-child-id="placingChildId"
        :map-key="row?.id ?? null"
        :children="candidates"
        :mode="pinMode"
        interaction="select"
        :selected-id="ui.atlasPinSelectedId"
        :lit-id="view.litPinId"
        :show-hidden-pins="showHiddenPins"
        :offer-peek="false"
        :suppress-actions="measure.measuring.value"
        :scale="frame?.scale ?? 1"
        :to-image-fraction="toImageFraction"
        @pin-select="ui.atlasPinSelectedId = $event || null"
        @pin-go="table.travelTo"
      />
      <MapPartyMarker v-if="party.pin.value" :pin="party.pin.value" :name="party.pin.value.child_name" :scale="frame?.scale ?? 1" :to-frame="toFrame" :keep="keep" :passive="pinMode === 'edit'" @select="ui.atlasPinSelectedId = party.partyPlaceId.value" />
      <MapRouteLine v-if="route" :from="route.from" :to="route.to" :party-place-id="route.partyPlaceId" :destination-id="route.destinationId" :scale="frame?.scale ?? 1" :to-frame="toFrame" :keep="keep" @open="openTravel" />
      <slot name="top-layers" />
    </MapFrame>

    <img
      v-if="kind === 'standin' && compass"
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
        <template v-if="hasMore" #more>
          <slot name="more">
            <AtlasMapMore v-model:tool="tool" :tools="mapTools" />
          </slot>
        </template>
      </AtlasPhoneTopRow>
      <AtlasCrumbSlip v-else-if="crumb && crumbFits" class="pointer-events-auto" :class="crumbClass" :up="above" :name="place.name" :trail="trail" :borrowed-from="borrowedFrom" :pinned="markedHere" @up="table.up" />

      <div class="mt-auto flex min-h-0 max-w-full flex-col items-center gap-2 *:pointer-events-auto">
        <!-- Zoom keeps to the phone's right edge, above the other slips, where the bar has no room for it. -->
        <div v-if="phone && controls" data-slip class="flex gap-1 self-end bg-card p-1" data-testid="phone-zoom" role="toolbar" aria-label="Zoom">
          <AtlasZoomButtons @zoom="frame?.zoomBy($event)" @fit="frame?.fit()" />
        </div>
        <!-- One thing at a time above the bar. -->
        <slot v-if="topSlip" name="top-slip" />
        <div v-else-if="measure.measuring.value && row" data-slip class="min-h-0 overflow-y-auto bg-card p-1">
          <slot name="measure">
            <MapMeasurePanel
              v-model:pace="measure.paceId.value"
              :scale="table.measureScale.value"
              :fixed-scale="!!view.windowOn"
              :points="measure.points.value"
              :summary="measure.summary.value"
              @undo="measure.undo()"
              @clear="measure.clear()"
              @close="measure.stop()"
            />
          </slot>
        </div>
        <slot v-else name="slips" />

        <slot v-if="controls" name="bar" :compact="compact">
          <AtlasMapBar
            v-model:tool="tool"
            :phone="phone"
            :compact="compact"
            :measure="canMeasure"
            @zoom="frame?.zoomBy($event)"
            @fit="frame?.fit()"
          />
        </slot>

        <slot name="under-bar" />
      </div>
    </div>

    <slot name="overlay" />

    <AtlasMapZoom v-if="table.zoomPlan.value" :plan="table.zoomPlan.value" :settling="table.zoomSettling.value" :fill="table.zoomFill.value" @done="table.finishZoom" />
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import { useElementSize } from "@vueuse/core";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import AtlasCrumbSlip from "@/components/locations/atlas/AtlasCrumbSlip.vue";
import AtlasMapBar from "@/components/locations/atlas/AtlasMapBar.vue";
import AtlasMapMore from "@/components/locations/atlas/AtlasMapMore.vue";
import AtlasMapZoom from "@/components/locations/atlas/AtlasMapZoom.vue";
import AtlasPhoneTopRow from "@/components/locations/atlas/AtlasPhoneTopRow.vue";
import AtlasZoomButtons from "@/components/locations/atlas/AtlasZoomButtons.vue";
import MapFrame from "@/components/locations/map/MapFrame.vue";
import MapMeasureLayer from "@/components/locations/map/MapMeasureLayer.vue";
import MapMeasurePanel from "@/components/locations/map/MapMeasurePanel.vue";
import MapPartyMarker from "@/components/locations/map/MapPartyMarker.vue";
import MapPinsLayer from "@/components/locations/map/MapPinsLayer.vue";
import MapRoadsLayer from "@/components/locations/map/MapRoadsLayer.vue";
import MapRouteLine from "@/components/locations/map/MapRouteLine.vue";
import { useAtlasParty } from "@/composables/locations/useAtlasParty";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import type { AtlasTableState } from "@/composables/locations/useAtlasTable";
import { useBelow } from "@/composables/useBreakpoint";
import { atlasRoute } from "@/lib/locations/atlasRoute";
import { freeRect, type Insets, type MapRest, type Point } from "@/lib/locations/mapPose";
import { mapToolsFor } from "@/lib/locations/mapTools";
import type { AtlasIndex } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { LocationType } from "@/types/location.types";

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

const {
  table,
  index,
  free,
  loading = false,
  crumb = true,
  controls = true,
  replaced = false,
  rest: restOverride = null,
  reveal = null,
  crosshair = false,
  topSlip = false,
  siteBar = false,
  moreTools = false,
  candidates = [],
  pinMode = "view",
  showHiddenPins = false,
  compass = null,
  dimStandIn = false,
} = defineProps<{
  table: AtlasTableState;
  index: AtlasIndex;
  free: Insets;
  loading?: boolean;
  crumb?: boolean;
  /** The bar and the zoom buttons. Off on a chart that is nobody's map (frames 21 and 22). */
  controls?: boolean;
  /** The `replace` slot stands where the map would. */
  replaced?: boolean;
  /** How the map rests, where the caller knows better than the map itself. */
  rest?: MapRest | null;
  /** A point for the map to bring into sight. */
  reveal?: Point | null;
  crosshair?: boolean;
  /** The `top-slip` slot is up: it outranks the measure panel. */
  topSlip?: boolean;
  /** The bar carries a site's own buttons, so it folds earlier. */
  siteBar?: boolean;
  /** There is something behind the phone's "…" beyond this map's tools. */
  moreTools?: boolean;
  /** Places the pins layer can offer. */
  candidates?: { id: string; name: string; location_type: LocationType; image_url?: string | null; parent_chain?: string[] }[];
  pinMode?: "edit" | "view";
  showHiddenPins?: boolean;
  compass?: string | null;
  /** The DM's stand-in is drawn a little washed out (frame 09); the players' chart is as it is. */
  dimStandIn?: boolean;
}>();

defineSlots<{
  empty?: () => unknown;
  replace?: () => unknown;
  layers?: () => unknown;
  "top-layers"?: () => unknown;
  more?: () => unknown;
  "top-slip"?: () => unknown;
  measure?: () => unknown;
  slips?: () => unknown;
  bar?: (props: { compact: boolean }) => unknown;
  "under-bar"?: () => unknown;
  overlay?: () => unknown;
}>();

const emit = defineEmits<{ "open-details": [] }>();
/** The child being placed by the next click (the DM's pins). */
const placingChildId = defineModel<string | null>("placingChildId", { default: null });

const { place, view, row, kind, isPlan, pins, tool, measure, roadLines, focus, error } = table;

const ui = useLocationsUiStore();
const root = useTemplateRef<HTMLElement>("root");
const frame = useTemplateRef<InstanceType<typeof MapFrame>>("frame");
const pinsLayer = useTemplateRef<InstanceType<typeof MapPinsLayer>>("pinsLayer");
const { width, height } = useElementSize(root);
const emptyMap = useAtlasSource().standInStack();
/** Below `lg` the screen is the phone's: the map fills it, with the details as a sheet (frames 17 and 18). */
const phone = useBelow("lg");

const canMeasure = computed(() => kind.value !== "standin" && !isPlan.value);
const mapTools = computed(() => mapToolsFor({ measure: canMeasure.value, grid: false, pins: false }));
/** The "…" is drawn where there is something behind it. */
const hasMore = computed(() => controls && (mapTools.value.length > 0 || moreTools));

const party = useAtlasParty({ pins: () => pins.value, index: () => index, show: () => kind.value !== "standin" && !isPlan.value });
/** The route from the party's flag to the selected pin, where both stand on this map. */
const route = computed(() => atlasRoute(party.partyPlaceId.value, party.pin.value, ui.atlasPinSelectedId, pins.value));
/** The route's slip opens the details card on its Travel tab. */
function openTravel(): void {
  ui.placeTab = "travel";
  emit("open-details");
}

const frameRest = computed(() => restOverride ?? table.rest.value);
/** Where the map aims: with no slips over it the band they would take is map too, so the strip is aimed into whole. */
const mapFree = computed(() => {
  if (!slipsFit.value) return { ...free, top: 0 };
  // A plan or a blank grid is shown whole, so on a phone it rests above the zoom and the bar's row, not under them.
  return phone.value && frameRest.value === "contain" ? { ...free, bottom: free.bottom + PHONE_ROW_ROOM } : free;
});

const compact = computed(
  () => width.value > 0 && width.value - free.left - free.right < (isPlan.value || siteBar ? NARROW_PLAN_BAR : NARROW_BAR),
);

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
const markedHere = computed(() => view.value?.litExact === true || view.value?.resolved.kind === "plan");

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

function toImageFraction(clientX: number, clientY: number): { x: number; y: number } | null {
  return frame.value?.toImageFraction(clientX, clientY) ?? null;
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

defineExpose({ root, frame, pinsLayer, width, height, mapFree, keep, slipsFit, toImageFraction });
</script>
