/**
 * What happens on the Atlas table for anyone who reads it (#1460, frames 01, 02, 05, 07, 15 and 21): which map is up,
 * the pin picked on it, measuring, and travelling between maps. `AtlasTableView` only draws it. What only a DM does
 * on it (writing pins, a site's plan and levels, the offer on a borrowed map) is `useAtlasDmTable`, and the player's
 * own difference (a site is the composed plan of what was walked) comes in through `options`.
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from "vue";
import type MapFrame from "@/components/locations/map/MapFrame.vue";
import type MapPinsLayer from "@/components/locations/map/MapPinsLayer.vue";
import { useAtlasSource } from "@/composables/locations/atlasSource";
import { useMapMeasure } from "@/composables/locations/useMapMeasure";
import { useResolvedMap } from "@/composables/locations/useResolvedMap";
import type { PlayerSitePlan } from "@/composables/locations/usePlayerVisibleSiteState";
import { useHotkeys } from "@/composables/useHotkeys";
import { useToast } from "@/composables/useToast";
import { boxOf, freeRect, restPose, type Insets, type MapRest, type Point, type Rect, type Size } from "@/lib/locations/mapPose";
import type { ResolvedMap } from "@/lib/locations/resolveMap";
import { parseMapScale } from "@/lib/locations/mapScale";
import type { MapStack } from "@/lib/locations/mapStack";
import type { MapTool } from "@/lib/locations/mapTool";
import { pinOrigin, planAscent, planDescent, type ZoomPlan } from "@/lib/locations/mapZoom";
import { isSiteType } from "@/lib/locations/tiers";
import type { AtlasIndex } from "@/lib/locations/tree";
import { mapRoadLines } from "@/lib/travel/mapRoads";
import { peekWindow, shownView, windowZoom, type PlaceMap } from "@/mapwright/public/usePlaceMap";
import { parseWindow } from "@/mapwright/public/window";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location, MapPin } from "@/types/location.types";

/** How long a picked pin waits before the map centres on it: the second tap of a double tap must still find it. */
const AIM_AFTER_PICK_MS = 420;
/** How long the zoom overlay stays to fade once the destination is mounted under it. */
const SETTLE_MS = 220;

/** What goes on the frame in place of the resolved map's own stack. */
export interface ShownMap {
  stack: MapStack;
  /** A player's site: the composed plan drawn over `stack`'s blank ground. Null for a picture. */
  plan: PlayerSitePlan | null;
}

/** The map on screen. Kept until the next one is ready, so travelling never flashes an empty table. */
export interface OnTable extends ShownMap {
  placeId: string;
  resolved: ResolvedMap;
  /** The row whose map is shown (a window's drawn map filled in); null on the stand-in. */
  row: Location | null;
  /** The ancestor the shown row is a window on. */
  windowOn: { name: string } | null;
  litPinId: string | null;
  litExact: boolean;
  /** The room of the site's plan this place is (frame 27). */
  litRoomId: string | null;
}

export interface AtlasTableOptions {
  place: () => Location | null;
  index: () => AtlasIndex;
  free: () => Insets;
  /** The table's own size: the frame a travel zoom aims inside. */
  frameSize: () => Size;
  /** Where that frame sits on screen. */
  frameOrigin: () => { left: number; top: number } | undefined;
  frame: Ref<InstanceType<typeof MapFrame> | null>;
  pinsLayer: Ref<InstanceType<typeof MapPinsLayer> | null>;
  /** Go to another place: the screen changes `at`. */
  select: (id: string) => void;
  /** The pins on the shown map. */
  usePins: (row: Ref<Location | null>, map: PlaceMap, mapPlace: Ref<Location | null>) => Ref<MapPin[]>;
  /**
   * Replaces the stack the resolver chose. Called once; the returned ref is null while it is not known yet, and the
   * last map stays up until it is.
   */
  useShown?: (mapPlace: Ref<Location | null>, stack: Ref<MapStack>) => Ref<ShownMap | null>;
  /** Whether travelling between these two maps may zoom through their pictures. */
  canZoom?: (from: Location, to: Pick<Location, "location_type"> | undefined) => boolean;
  /** A clean tap that hit no pin, control or waypoint. True when it was used. */
  tapMap?: (clientX: number, clientY: number) => boolean;
  /** Something of the caller's own that Escape puts away before the picked pin. */
  dismiss?: { active: () => boolean; run: () => void };
  /** Escape also leaves these tools (Measure has its own). */
  toolTakesEscape?: (tool: MapTool) => boolean;
}

export function useAtlasTable(options: AtlasTableOptions) {
  const { frame, pinsLayer } = options;
  const ui = useLocationsUiStore();
  const toast = useToast();
  const source = useAtlasSource();

  // The screen reads the next place's row while the old one is still up.
  const place = shallowRef<Location | null>(options.place());
  watch(options.place, (next) => {
    if (next) place.value = next;
  });

  const { resolved, mapPlace, map, stack, lit, litRoomId: placeRoomId, putPin, error } = useResolvedMap(place);

  const shownMap = options.useShown?.(mapPlace, stack) ?? computed<ShownMap>(() => ({ stack: stack.value, plan: null }));

  const live = computed<OnTable | null>(() => {
    const of = place.value;
    const at = resolved.value;
    const drawn = shownMap.value;
    if (!of || !at || !drawn || (at.kind !== "standin" && !mapPlace.value)) return null;
    const mark = lit.value;
    return {
      placeId: of.id,
      resolved: at,
      row: at.kind === "standin" ? null : map.shown.value,
      stack: drawn.stack,
      plan: drawn.plan,
      windowOn: map.isWindow.value ? (map.host.value?.place ?? null) : null,
      litPinId: mark?.kind === "pin" ? mark.pin.child_location_id : null,
      litExact: mark?.kind === "pin" && mark.exact,
      litRoomId: placeRoomId.value,
    };
  });
  const view = shallowRef<OnTable | null>(null);
  watch(live, (next) => {
    if (next) view.value = next;
  }, { immediate: true });

  const row = computed(() => view.value?.row ?? null);
  const kind = computed(() => view.value?.resolved.kind ?? null);
  /** The shown map is a site's plan. */
  const isPlan = computed(() => !!row.value && isSiteType(row.value.location_type));
  const mapName = computed(() => row.value?.name ?? null);

  function restFor(of: { location_type: Location["location_type"] } | null | undefined, on: MapStack): MapRest {
    return (of && isSiteType(of.location_type)) || (!on.primary && on.blank) ? "contain" : "cover";
  }
  const rest = computed<MapRest>(() => (view.value ? restFor(row.value, view.value.stack) : "cover"));

  const pins = options.usePins(row, map, mapPlace);

  // ── The map's tools: one on at a time, none by default. ──────────────────
  const tool = ref<MapTool | null>(null);
  const measureScale = computed(() => parseMapScale(row.value?.map_scale));
  const measure = useMapMeasure({
    scale: measureScale,
    size: () => {
      const width = frame.value?.imageNaturalWidth ?? 0;
      const height = frame.value?.imageNaturalHeight ?? 0;
      return width > 0 && height > 0 ? { width, height } : null;
    },
  });
  // The measure tool keeps its own state and Esc, so the two are held in step from both sides.
  watch(tool, (next) => {
    if (next === "measure") measure.start();
    else if (measure.measuring.value) measure.stop();
  });
  watch(measure.measuring, (on) => {
    if (!on && tool.value === "measure") tool.value = null;
  });

  // ── Roads the map knows (#1222). A site has rooms, not towns, so none there. ──
  const { data: allRoads } = source.useRoads();
  const roadLines = computed(() =>
    !row.value || isPlan.value || !allRoads.value
      ? []
      : mapRoadLines({ pins: pins.value, roads: allRoads.value, parentOf: (id) => options.index().byId.get(id)?.parent_id ?? null }),
  );

  // ── Where the map is aimed (frame 05): the picked pin, else the lit one. ─
  const aimedPick = ref<string | null>(ui.atlasPinSelectedId);
  let aimTimer: ReturnType<typeof setTimeout> | undefined;
  watch(() => ui.atlasPinSelectedId, (id) => {
    clearTimeout(aimTimer);
    if (id === null) aimedPick.value = null;
    else aimTimer = setTimeout(() => { aimedPick.value = id; }, AIM_AFTER_PICK_MS);
  });
  const focus = computed<Point | null>(() => {
    const find = (id: string | null | undefined) => (id ? pins.value.find((p) => p.child_location_id === id) : undefined);
    const pin = find(aimedPick.value) ?? find(view.value?.litPinId);
    return pin ? { x: pin.x, y: pin.y } : null;
  });

  // ── Travel: a continued zoom where both maps can be shown, else a plain move. ──
  const zoomPlan = ref<ZoomPlan | null>(null);
  const zoomSettling = ref(false);
  const zoomFill = shallowRef<{ fromBox: Rect; toBoxFor: (natural: Size) => Rect }>();
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const canZoom = options.canZoom ?? (() => true);

  function start(plan: ZoomPlan | null, fallbackId: string): void {
    clearTimeout(aimTimer);
    const from = frame.value?.contentBox();
    if (!plan || !from) {
      options.select(fallbackId);
      return;
    }
    const size = options.frameSize();
    const free = freeRect(size, options.free());
    const target = options.index().byId.get(plan.targetId);
    const towards = restFor(target, plan.to);
    zoomFill.value = { fromBox: from, toBoxFor: (natural) => boxOf(restPose(natural, size, free, towards), natural) };
    zoomSettling.value = false;
    zoomPlan.value = plan;
  }

  /** The motion has landed. Select, and leave the overlay up until the new map is under it. */
  function finishZoom(): void {
    if (zoomPlan.value) options.select(zoomPlan.value.targetId);
  }

  function clearZoom(): void {
    clearTimeout(settleTimer);
    zoomPlan.value = null;
    zoomSettling.value = false;
  }

  // The hold above is for a place that is still loading. One this reader can no longer have (hidden from them, deleted,
  // another campaign's) leaves the table with its picture, pins and name.
  const held = source.usePlace(() => place.value?.id ?? null);
  watch(() => held.isError.value && options.place()?.id !== place.value?.id, (gone) => {
    if (!gone) return;
    clearZoom();
    place.value = null;
    view.value = null;
  }, { immediate: true });

  // Navigated somewhere else mid-flight (tree, breadcrumb, Back): drop the zoom.
  watch(() => options.place()?.id, (id) => {
    if (zoomPlan.value && id && id !== zoomPlan.value.targetId) clearZoom();
  });
  // A cut would show: two maps of different shapes do not fill the same box, so fade once the destination is up.
  watch(() => view.value?.placeId, (id) => {
    if (!zoomPlan.value || id !== zoomPlan.value.targetId) return;
    zoomSettling.value = true;
    settleTimer = setTimeout(clearZoom, SETTLE_MS);
  });

  /** The parent's full row: the ascent anchors on its pin, and `map_pins` is not on the slim list (#972). */
  const { data: parentRow } = source.usePlace(() => place.value?.parent_id ?? null);

  /** Rising out of a window retraces the zoom into it: its own ground, at its own ratio. */
  function rise(parent: Location): ZoomPlan | null {
    const on = row.value;
    if (!on || !canZoom(on, parent)) return null;
    const window = parseWindow(on.map_recipe);
    const outer = window ? shownView(parent) : null;
    if (!window || !outer) return planAscent(on, parent);
    const { at, scale } = windowZoom(outer, window);
    return planAscent(on, parent, pinOrigin(at), scale);
  }

  function up(): void {
    const id = place.value?.parent_id;
    // A parent that is not among the places this reader has is not somewhere they can go.
    if (!id || !options.index().byId.has(id)) return;
    const parent = parentRow.value;
    // Only a map of the place's own rises into its parent's; a borrowed one is already the parent's, and pans.
    start(parent && kind.value === "own" ? rise(parent) : null, id);
  }

  /** Go there: a pin, a double tap, a tree pick, a level. */
  async function travelTo(childId: string): Promise<void> {
    const on = row.value;
    const child = options.index().byId.get(childId);
    if (!on || !child || !canZoom(on, child)) {
      start(null, childId);
      return;
    }
    const plan = planDescent(on, child);
    // A child with no picture of its own may be a window on this map, which is drawn before the zoom into it.
    if (plan || !shownView(on)) {
      start(plan, childId);
      return;
    }
    const from = place.value?.id;
    try {
      const peek = await peekWindow(childId, on, view.value?.windowOn ? (map.host.value?.place ?? null) : null);
      if (place.value?.id !== from) return;
      const drawn = peek && { ...child, map_url: peek.url };
      start(peek && drawn ? planDescent(on, drawn, pinOrigin(peek.at), peek.scale) : null, childId);
    } catch (e) {
      toast.error(toast.fromError(e));
    }
  }

  // ── Leaving a place drops what was scratch on it. ────────────────────────
  watch(() => place.value?.id, () => {
    ui.atlasLitWayId = null;
    tool.value = null;
    measure.stop();
  });

  /** A tap the frame recognised: a waypoint, a pin, the caller's own, or nothing (which drops the pick). */
  function onTap(target: EventTarget | null, clientX: number, clientY: number): void {
    const el = target as HTMLElement | null;
    if (measure.measuring.value) {
      const pinId = el?.closest?.("[data-pin-id]")?.getAttribute("data-pin-id") ?? null;
      if (!pinId && el?.closest?.("button")) return;
      const pin = pinId ? pins.value.find((p) => p.child_location_id === pinId) : undefined;
      if (pin) measure.addPoint({ x: pin.x, y: pin.y, pin: { id: pin.child_location_id, name: pin.child_name } });
      else {
        const at = frame.value?.toImageFraction(clientX, clientY);
        if (at) measure.addPoint({ ...at, pin: null });
      }
      frame.value?.swallowClick();
      return;
    }
    if (pinsLayer.value?.handleTap(target)) {
      frame.value?.swallowClick();
      return;
    }
    if (el?.closest?.("button")) return;
    if (options.tapMap?.(clientX, clientY)) return;
    ui.atlasPinSelectedId = null;
  }

  const takesEscape = options.toolTakesEscape ?? (() => false);
  useHotkeys(
    [{
      combo: "escape",
      description: "Leave the map tool",
      hidden: true,
      handler: () => {
        if (tool.value) tool.value = null;
        else if (options.dismiss?.active()) options.dismiss.run();
        else ui.atlasPinSelectedId = null;
      },
    }],
    {
      layer: "overlay",
      // Measure has its own Escape.
      enabled: () =>
        tool.value ? takesEscape(tool.value) : !!options.dismiss?.active() || !!ui.atlasPinSelectedId,
    },
  );

  onBeforeUnmount(() => {
    clearTimeout(aimTimer);
    clearZoom();
  });

  return {
    place, view, row, kind, isPlan, mapName, mapPlace, rest, focus, error, map, putPin, pins, tool, measure,
    measureScale, roadLines, zoomPlan, zoomSettling, zoomFill, start, finishZoom, travelTo, up, onTap,
  };
}

export type AtlasTableState = ReturnType<typeof useAtlasTable>;
