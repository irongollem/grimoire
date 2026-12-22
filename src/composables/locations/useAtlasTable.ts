/**
 * What happens on the Atlas table (#1460, frames 01, 02, 05, 07, 08, 09 and 10): which map is up, the tools on it,
 * the offer on a borrowed map, the room card, the levels, and travelling between maps. `AtlasTable` only draws it.
 */
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch, type Ref } from "vue";
import { useRouter } from "vue-router";
import type MapFrame from "@/components/locations/map/MapFrame.vue";
import type MapPinsLayer from "@/components/locations/map/MapPinsLayer.vue";
import { useLocationMapRegions } from "@/composables/locations/useLocationMapRegions";
import { useLocationRoads } from "@/composables/locations/useLocationRoads";
import { useLocation } from "@/composables/locations/useLocations";
import { useMapMeasure } from "@/composables/locations/useMapMeasure";
import { usePlaceMapPins } from "@/composables/locations/usePlaceMapPins";
import { useResolvedMap } from "@/composables/locations/useResolvedMap";
import { useSiteMapLayers } from "@/composables/locations/useSiteMapLayers";
import { useSiteStructure } from "@/composables/locations/useSiteStructure";
import { useHotkeys } from "@/composables/useHotkeys";
import { useToast } from "@/composables/useToast";
import { verticalWays } from "@/lib/locations/doors";
import { levelOrdinal, levelsOf } from "@/lib/locations/levels";
import { boxOf, freeRect, restPose, type Insets, type MapRest, type Point, type Rect, type Size } from "@/lib/locations/mapPose";
import type { ResolvedMap } from "@/lib/locations/resolveMap";
import { parseMapScale } from "@/lib/locations/mapScale";
import type { MapStack } from "@/lib/locations/mapStack";
import type { MapTool } from "@/lib/locations/mapTool";
import { pinOrigin, planAscent, planDescent, regionCentroid, regionOrigin, type ZoomPlan } from "@/lib/locations/mapZoom";
import { exploreRoute, mapEditorRoute, type MapEditorLayer } from "@/lib/locations/placeRoute";
import { bindableSpaces, isSiteType } from "@/lib/locations/tiers";
import { childrenOf, type AtlasIndex } from "@/lib/locations/tree";
import { mapRoadLines } from "@/lib/travel/mapRoads";
import { peekWindow, shownView, windowZoom } from "@/mapwright/public/usePlaceMap";
import { parseWindow } from "@/mapwright/public/window";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

/** How long a picked pin waits before the map centres on it: the second tap of a double tap must still find it. */
const AIM_AFTER_PICK_MS = 420;
/** How long the zoom overlay stays to fade once the destination is mounted under it. */
const SETTLE_MS = 220;

/** The map on screen. Kept until the next one is ready, so travelling never flashes an empty table. */
interface OnTable {
  placeId: string;
  resolved: ResolvedMap;
  /** The row whose map is shown (a window's drawn map filled in); null on the stand-in. */
  row: Location | null;
  stack: MapStack;
  /** The ancestor the shown row is a window on. */
  windowOn: { name: string } | null;
  litPinId: string | null;
  litExact: boolean;
  /** The room of the site's plan this place is (frame 27). */
  litRoomId: string | null;
}

export function useAtlasTable(options: {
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
  /** Make sure the details card is showing. */
  openDetails: () => void;
  /** A new place waiting for a click on the map (frame 25): the next tap on the map is its spot. */
  aim?: { active: () => boolean; pick: (at: Point, px: Point) => void };
}) {
  const { frame, pinsLayer } = options;
  const ui = useLocationsUiStore();
  const toast = useToast();
  const router = useRouter();

  // The screen reads the next place's row while the old one is still up.
  const place = shallowRef<Location | null>(options.place());
  watch(options.place, (next) => {
    if (next) place.value = next;
  });

  const { resolved, mapPlace, map, stack, lit, litRoomId: placeRoomId, putPin, error } = useResolvedMap(place);

  const live = computed<OnTable | null>(() => {
    const of = place.value;
    const at = resolved.value;
    if (!of || !at || (at.kind !== "standin" && !mapPlace.value)) return null;
    const mark = lit.value;
    return {
      placeId: of.id,
      resolved: at,
      row: at.kind === "standin" ? null : map.shown.value,
      stack: stack.value,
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
  /**
   * The site the bar speaks for: the place itself when it is one (its plan, own or borrowed), or the site a room
   * belongs to, whose plan is on the table with the room lit (frame 27: the room carries the site's tools).
   */
  const site = computed<Location | null>(() => {
    if (place.value && isSiteType(place.value.location_type)) return place.value;
    return view.value?.resolved.kind === "plan" ? row.value : null;
  });
  /** The map on the table is a site's plan that its tools (Edit map) work on: its own, or the room's site's. */
  const editsPlan = computed(() => (kind.value === "own" || kind.value === "plan") && isPlan.value);
  const isSitePlace = computed(() => !!site.value);
  const mapName = computed(() => row.value?.name ?? null);

  function restFor(of: { location_type: Location["location_type"] } | null | undefined, on: MapStack): MapRest {
    return (of && isSiteType(of.location_type)) || (!on.primary && on.blank) ? "contain" : "cover";
  }
  const rest = computed<MapRest>(() => (view.value ? restFor(row.value, view.value.stack) : "cover"));

  // ── Pins, written live while the Pins tool is on (#958). ─────────────────
  const { pins, candidates } = usePlaceMapPins(
    () => row.value ?? { id: "", map_pins: [] },
    () => [...options.index().byId.values()],
    async (next) => {
      // Nothing is written on the stand-in, nor on a map that is on its way out.
      if (row.value && mapPlace.value?.id === row.value.id) await map.writePins(next);
    },
  );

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
  const editingPins = computed(() => tool.value === "pins");
  // Grid line-up works on a picture: if it goes, the tool has nothing to work on.
  watch(() => place.value?.map_url, (url) => {
    if (!url && tool.value === "grid") tool.value = null;
  });

  // ── Roads the map knows (#1222). A site has rooms, not towns, so none there. ──
  const { data: allRoads } = useLocationRoads();
  const roadLines = computed(() =>
    !row.value || isPlan.value || !allRoads.value
      ? []
      : mapRoadLines({ pins: pins.value, roads: allRoads.value, parentOf: (id) => options.index().byId.get(id)?.parent_id ?? null }),
  );

  // ── A site's plan: regions, rooms, prepared marks (#807, #868). ──────────
  const regionsQuery = useLocationMapRegions(computed(() => (row.value && isPlan.value ? row.value.id : "")));
  const regions = computed(() => regionsQuery.data.value ?? []);
  const spaces = computed(() =>
    row.value && isPlan.value ? bindableSpaces(childrenOf(options.index(), row.value.id)) : [],
  );
  const layers = useSiteMapLayers(spaces, regions);
  const hasRegionContent = computed(() => isPlan.value && (spaces.value.length > 0 || regions.value.length > 0));

  const openRoomId = ref<string | null>(null);
  const openRoom = computed(() => spaces.value.find((s) => s.id === openRoomId.value) ?? null);

  /**
   * The room lit on the plan: the one whose card is open, else the one this place is, else the one picked on it (a
   * Prepared mark, frame 06).
   */
  const litRoomId = computed(() => {
    if (openRoom.value) return openRoom.value.id;
    if (view.value?.litRoomId) return view.value.litRoomId;
    const picked = ui.atlasPinSelectedId;
    return isPlan.value && picked && spaces.value.some((s) => s.id === picked) ? picked : null;
  });

  /** A click on a room of the plan: the first opens its card and lights it, a second on the same room goes in. */
  function pickRoom(spaceId: string): void {
    if (openRoomId.value === spaceId) openSpace(spaceId);
    else openRoomId.value = spaceId;
  }

  /** A Prepared mark selects its room and opens Here at what is prepared there. */
  async function showPrepared(spaceId: string): Promise<void> {
    openRoomId.value = null;
    ui.atlasPinSelectedId = spaceId;
    options.openDetails();
    // The details card shuts its drawers when its place changes; this opens one after that.
    await nextTick();
    ui.placeTab = "here";
    ui.placeDrawerOpen = { ...ui.placeDrawerOpen, here: "prepared" };
  }

  // ── Levels (#868, frame 06): a site's floors, in its own map bar. ────────
  const levels = computed(() => (site.value ? levelsOf(options.index(), site.value) : null));
  /** Which of the site's levels this is, 1-based; "Levels" (null) where this one is not among them. */
  const levelAt = computed(() => {
    const info = levels.value;
    if (!info?.levels.length || !site.value) return undefined;
    return levelOrdinal(info.levels, site.value.id);
  });
  const levelLabel = computed(() => {
    if (levelAt.value === undefined) return null;
    return levelAt.value === null ? "Levels" : `Level ${levelAt.value} of ${levels.value?.levels.length}`;
  });
  /** The phone's bar has no room for "of 2" (frame 28: "Level 1"). */
  const levelShort = computed(() => (levelAt.value === undefined ? null : levelAt.value === null ? "Levels" : `Level ${levelAt.value}`));
  const levelsOpen = ref(false);
  const { doors } = useSiteStructure(site);
  const stairs = computed(() => verticalWays(doors.value).length);

  // ── The offer on a map that is not this place's own (frames 07 to 10). ───
  /** The places whose offer was closed, by "Skip" or the ✕: not now, for that place only. */
  const closed = ref(new Set<string>());
  const movingPin = ref(false);
  const offerHidden = computed(
    () => kind.value === "borrowed" && closed.value.has(view.value?.placeId ?? ""),
  );
  const offer = computed<"unpinned" | "pinned" | "standin" | null>(() => {
    const on = view.value;
    if (!on) return null;
    if (on.resolved.kind === "standin") return "standin";
    if (on.resolved.kind !== "borrowed" || offerHidden.value) return null;
    return on.resolved.canPin && !on.litExact ? "unpinned" : "pinned";
  });
  /** The next tap on the map puts this place's pin there. */
  const placing = computed(() => !tool.value && (movingPin.value || offer.value === "unpinned"));

  function closeOffer(): void {
    movingPin.value = false;
    if (view.value) closed.value = new Set(closed.value).add(view.value.placeId);
  }
  function reopenOffer(): void {
    const next = new Set(closed.value);
    next.delete(view.value?.placeId ?? "");
    closed.value = next;
  }

  async function placePin(at: Point): Promise<void> {
    // The map still up may be the last place's; its pin must not be written.
    if (!placing.value || view.value?.placeId !== place.value?.id) return;
    movingPin.value = false;
    try {
      await putPin(at);
    } catch (e) {
      toast.error(toast.fromError(e));
    }
  }

  // ── Where the map is aimed (frame 05): the picked pin, else the lit one. ─
  const aimedPick = ref<string | null>(ui.atlasPinSelectedId);
  let aimTimer: ReturnType<typeof setTimeout> | undefined;
  watch(() => ui.atlasPinSelectedId, (id) => {
    clearTimeout(aimTimer);
    if (id === null) aimedPick.value = null;
    else aimTimer = setTimeout(() => { aimedPick.value = id; }, AIM_AFTER_PICK_MS);
  });
  /** The lit room's centre, for the map to bring into sight (frame 06): a plan that fits is not moved for it. */
  const roomReveal = computed<Point | null>(() => {
    const id = litRoomId.value;
    const calibration = view.value?.stack.frameCalibration;
    const width = frame.value?.imageNaturalWidth ?? 0;
    const height = frame.value?.imageNaturalHeight ?? 0;
    if (!id || !calibration || !width || !height) return null;
    const region = regions.value.find((r) => r.space_location_id === id && r.cells.length > 0);
    return region ? regionCentroid(region.cells, calibration, width, height) : null;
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
  const { data: parentRow } = useLocation(() => place.value?.parent_id ?? null);

  /** Rising out of a window retraces the zoom into it: its own ground, at its own ratio. */
  function rise(parent: Location): ZoomPlan | null {
    const on = row.value;
    if (!on) return null;
    const window = parseWindow(on.map_recipe);
    const outer = window ? shownView(parent) : null;
    if (!window || !outer) return planAscent(on, parent);
    const { at, scale } = windowZoom(outer, window);
    return planAscent(on, parent, pinOrigin(at), scale);
  }

  function up(): void {
    const id = place.value?.parent_id;
    if (!id) return;
    const parent = parentRow.value;
    // Only a map of the place's own rises into its parent's; a borrowed one is already the parent's, and pans.
    start(parent && kind.value === "own" ? rise(parent) : null, id);
  }

  /** Go there: a pin, a double tap, a tree pick, a level. */
  async function travelTo(childId: string): Promise<void> {
    const on = row.value;
    const child = options.index().byId.get(childId);
    if (!on || !child) {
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

  /** "Open the room": the same zoom a pin gives, anchored on the region's own centroid (#868, frame 06). */
  function openSpace(spaceId: string): void {
    openRoomId.value = null;
    const on = row.value;
    const region = regions.value.find((r) => r.space_location_id === spaceId && r.cells.length > 0);
    const calibration = view.value?.stack.frameCalibration;
    if (on && region && calibration) {
      const width = frame.value?.imageNaturalWidth ?? 0;
      const height = frame.value?.imageNaturalHeight ?? 0;
      const origin = regionOrigin(region.cells, calibration, width, height);
      start(planDescent(on, options.index().byId.get(spaceId), origin), spaceId);
      return;
    }
    void travelTo(spaceId);
  }

  function selectLevel(id: string): void {
    levelsOpen.value = false;
    if (id === site.value?.id) return;
    // Our own levels zoom like a pin; a sibling level is a plain move between maps that do not nest.
    if (levels.value?.container.id === site.value?.id) void travelTo(id);
    else options.select(id);
  }

  // ── Leaving a place drops what was scratch on it. ────────────────────────
  watch(() => place.value?.id, () => {
    ui.atlasLitWayId = null;
    tool.value = null;
    measure.stop();
    openRoomId.value = null;
    levelsOpen.value = false;
    movingPin.value = false;
  });

  /** A tap the frame recognised: a waypoint, a pin, this place's new pin, or nothing (which drops the pick). */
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
    if (options.aim?.active()) {
      const at = frame.value?.toImageFraction(clientX, clientY);
      if (!at || !onMap(clientX, clientY)) return;
      frame.value?.swallowClick();
      const origin = options.frameOrigin();
      options.aim.pick(at, { x: clientX - (origin?.left ?? 0), y: clientY - (origin?.top ?? 0) });
      return;
    }
    if (placing.value) {
      const at = frame.value?.toImageFraction(clientX, clientY);
      if (!at || !onMap(clientX, clientY)) return;
      frame.value?.swallowClick();
      void placePin(at);
      return;
    }
    ui.atlasPinSelectedId = null;
  }

  /** `toImageFraction` clamps to the picture, so a tap beside it has to be told apart here. */
  function onMap(clientX: number, clientY: number): boolean {
    const box = frame.value?.contentBox();
    const origin = options.frameOrigin();
    if (!box || !origin) return false;
    const x = clientX - origin.left;
    const y = clientY - origin.top;
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
  }

  const editorLayer = computed<MapEditorLayer>(() => {
    if (view.value?.stack.drawing) return "drawing";
    return view.value?.stack.picture ? "base" : "zoning";
  });
  function editMap(): void {
    if (row.value) void router.push(mapEditorRoute(row.value.id, editorLayer.value));
  }
  function explore(): void {
    if (site.value) void router.push(exploreRoute(site.value.id));
  }

  useHotkeys(
    [{
      combo: "escape",
      description: "Leave the map tool",
      hidden: true,
      handler: () => {
        if (tool.value) tool.value = null;
        else if (movingPin.value || levelsOpen.value) {
          movingPin.value = false;
          levelsOpen.value = false;
        } else ui.atlasPinSelectedId = null;
      },
    }],
    {
      layer: "overlay",
      // Measure has its own Escape.
      enabled: () =>
        tool.value === "pins" || tool.value === "grid" || (!tool.value && (movingPin.value || levelsOpen.value || !!ui.atlasPinSelectedId)),
    },
  );

  onBeforeUnmount(() => {
    clearTimeout(aimTimer);
    clearZoom();
  });

  return {
    place, view, row, kind, isPlan, isSitePlace, site, editsPlan, litRoomId, mapName, rest, focus, error, map,
    pins, candidates, editingPins, tool, measure, measureScale, roadLines, roomReveal,
    regions, spaces, layers, hasRegionContent, openRoomId, openRoom, pickRoom, showPrepared,
    levels, levelLabel, levelShort, levelsOpen, stairs, selectLevel,
    offer, offerHidden, movingPin, placing, closeOffer, reopenOffer,
    zoomPlan, zoomSettling, zoomFill, finishZoom, travelTo, up, openSpace,
    onTap, editMap, explore,
  };
}
