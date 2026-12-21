<template>
  <div class="flex flex-col gap-3">
    <div class="relative">
      <MapFrame
        ref="frameRef"
        :stack="stack"
        :compact="compact"
        @tap="onTap"
        @container-click="pinsLayerRef?.clearPinned()"
      >
        <!-- Regions render beneath pins: room shapes are a floor to stand on,
             pins are markers placed on top of it. -->
        <MapRegionsLayer
          v-if="showRegions && hasRegionContent"
          :regions="regions"
          :calibration="stack.frameCalibration"
          :image-natural-width="frameRef?.imageNaturalWidth ?? 0"
          :image-natural-height="frameRef?.imageNaturalHeight ?? 0"
          mode="run"
          :party-room-id="partyRoomId"
          :reachable-room-ids="reachableRoomIds"
          :room-state="roomState"
          :to-image-fraction="toImageFraction"
          :show-spaces="siteMapLayers.spaces"
          :show-zones="siteMapLayers.zones"
          :show-grid="siteMapLayers.grid"
          :show-ways="siteMapLayers.ways"
          :ways="siteDoors ?? []"
          :nested-site-ids="nestedSiteIds"
          :show-fog="showFog"
          :fog-glimpsed="fogGlimpsed"
          @move-party="emit('move-party', $event)"
        />
        <!-- Prepared marks sit above regions/doors, below pins — a token
             on the floor, not a pin above the whole map (#868, S8). -->
        <MapPreparedLayer
          v-if="showRegions && siteMapLayers.prepared"
          :marks="preparedMarks"
          :calibration="stack.frameCalibration"
          :image-natural-width="frameRef?.imageNaturalWidth ?? 0"
          :image-natural-height="frameRef?.imageNaturalHeight ?? 0"
        />
        <MapPinsLayer
          ref="pinsLayerRef"
          :pins="pins"
          :map-key="mapIdentity"
          :children="children"
          mode="view"
          :show-hidden-pins="showHiddenPins"
          :shared-child-ids="sharedChildIds"
          :scale="frameRef?.scale ?? 1"
          :to-image-fraction="toImageFraction"
          @pin-click="emit('pin-click', $event)"
          @pin-go="emit('pin-go', $event)"
          @pin-watch="emit('pin-watch', $event)"
        />
      </MapFrame>

      <!-- Outside MapFrame's zoomed slot, so it stays put while the map pans. -->
      <div
        v-if="showRegions && hasRegionContent && stack.frameCalibration"
        class="pointer-events-none absolute top-2 right-2 z-30"
      >
        <span class="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-card/90 px-2.5 py-1 text-caption-sm text-muted-foreground shadow-sm backdrop-blur-sm">
          <IconRuler class="h-3 w-3 shrink-0" aria-hidden="true" />
          {{ calibrationCellsWide(stack.frameCalibration) }} cells · 5 ft · origin {{ originCell(stack.frameCalibration).x }},{{ originCell(stack.frameCalibration).y }}
        </span>
      </div>
    </div>

    <SiteMapLegend
      v-if="showRegions && hasRegionContent"
      mode="run"
      :show-room-facts="hasRoomFacts"
      :show-prepared="siteMapLayers.prepared"
      :prepared-counts="preparedCounts"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * A place's map inside a page: the explore screen, a quest's site, the solo table and the player's place panel. It
 * reads the map and takes clicks on pins and rooms; the Atlas has its own full-screen table (`AtlasTable`, #1460).
 */
import { computed, ref } from "vue";
import { storeToRefs } from "pinia";
import { IconRuler } from "@/lib/icons";
import MapFrame from "@/components/locations/map/MapFrame.vue";
import MapPinsLayer from "@/components/locations/map/MapPinsLayer.vue";
import MapRegionsLayer from "@/components/locations/map/MapRegionsLayer.vue";
import SiteMapLegend from "@/components/locations/site/SiteMapLegend.vue";
import MapPreparedLayer from "@/components/locations/map/MapPreparedLayer.vue";
import { useSiteMapLayers } from "@/composables/locations/useSiteMapLayers";
import { calibrationCellsWide } from "@/lib/locations/gridCalibration";
import type { MapStack } from "@/lib/locations/mapStack";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { GridCalibration, LocationType, MapPin as MapPinType } from "@/types/location.types";
import type { BindableSpace, LocationMapRegion } from "@/types/locationMapRegion.types";
import type { PlayerSitePlanGlimpse } from "@/composables/locations/usePlayerVisibleSiteState";

const {
  pins,
  stack,
  children,
  showHiddenPins = false,
  compact,
  sharedChildIds,
  showRegions = false,
  regions = [],
  spaces = [],
  partyRoomId = null,
  reachableRoomIds = null,
  showFog = false,
  fogGlimpsed = [],
} = defineProps<{
  pins: MapPinType[];
  /** The site's map stack — Picture, Drawing, and/or a blank grid (#884).
   *  Callers build it with `buildMapStack()` and gate mounting this
   *  component on `hasAnyMapLayer()`. */
  stack: MapStack;
  /** The places a pin may point at. */
  children: Array<{
    id: string;
    name: string;
    location_type: LocationType;
    image_url?: string | null;
    parent_chain?: string[];
  }>;
  /** DM sees all pins; players only see visible_to_players ones (caller filters before passing). */
  showHiddenPins?: boolean;
  /** Cap map height at ~800px with scroll (useful for very tall portrait maps). */
  compact?: boolean;
  /** Player view only: IDs of child locations that are shared (gates the Go-there button). */
  sharedChildIds?: Set<string>;
  /** Whether this place has a floor plan and should render the rooms, where a click moves the party. */
  showRegions?: boolean;
  regions?: LocationMapRegion[];
  /** The direct children that can carry a shape on this map — a room, or a
   *  nested site (#818). Callers build it with `bindableSpaces()`. Only meaningful when `showRegions`. */
  spaces?: BindableSpace[];
  /** The room the party currently occupies. */
  partyRoomId?: string | null;
  /** Rooms reachable from `partyRoomId`. */
  reachableRoomIds?: ReadonlySet<string> | null;
  /** The DM's own site-fog hint (#884 S11) — the explore screen's fog
   *  and its `buildDmFogPlan(...).glimpsed` footprints, forwarded straight to
   *  `MapRegionsLayer`. Off/empty for every other caller. */
  showFog?: boolean;
  fogGlimpsed?: readonly PlayerSitePlanGlimpse[];
}>();

const emit = defineEmits<{
  "pin-click": [childId: string];
  "pin-go": [childId: string];
  "pin-watch": [childId: string];
  "move-party": [roomId: string];
}>();

const locationsUi = useLocationsUiStore();
const { siteMapLayers } = storeToRefs(locationsUi);

const frameRef = ref<InstanceType<typeof MapFrame> | null>(null);
const pinsLayerRef = ref<InstanceType<typeof MapPinsLayer> | null>(null);

/**
 * The frame recognises a clean tap and hands back the pointerdown's original
 * target — see `MapFrame.vue`'s `tap` event. Only the pins layer knows what
 * `data-pin-id` means, so the lookup lives there; when the layer consumed the
 * tap, the frame swallows the synthetic click pointer capture redirects here.
 *
 * `MapRegionsLayer` doesn't go through this — its own pointer tracking
 * survives the frame's capture via `window` listeners instead.
 */
function onTap(target: EventTarget | null) {
  if (pinsLayerRef.value?.handleTap(target)) frameRef.value?.swallowClick();
}

/** Passed down to the pins layer and the regions layer so both share the
 *  frame's one implementation of client-coords → image-fraction. */
function toImageFraction(clientX: number, clientY: number): { x: number; y: number } | null {
  return frameRef.value?.toImageFraction(clientX, clientY) ?? null;
}

/** A stable identity for "which map is this" — the pins layer's own cue to
 *  drop hover/pinned pin state when the underlying map changes (a blank grid has no url to key on). */
const mapIdentity = computed(() =>
  stack.primary?.url ?? (stack.blank ? `blank:${stack.blank.cols}x${stack.blank.rows}` : null),
);

// Gated on presence, not on tier: most stores, taverns and inns never hold a traced room.
const hasRegionContent = computed(() => spaces.length > 0 || regions.length > 0);

const { siteDoors, preparedMarks, preparedCounts, roomState, hasRoomFacts, nestedSiteIds } =
  useSiteMapLayers(() => spaces, () => regions);

/** `origin_cell_x/y` default to (0, 0) per `GridCalibration`'s documented default. */
function originCell(cal: GridCalibration): { x: number; y: number } {
  return { x: cal.origin_cell_x ?? 0, y: cal.origin_cell_y ?? 0 };
}
</script>
