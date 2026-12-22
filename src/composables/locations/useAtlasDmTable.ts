/**
 * What only the DM does on the Atlas table (#1460, frames 01, 06 to 10, 25 and 27): the pins written live, a site's
 * plan with its rooms, prepared marks and levels, the offer on a map that is not the place's own, and the tools that
 * edit. Built on `useAtlasTable`, which anyone's table is.
 */
import { computed, nextTick, ref, watch, type Ref } from "vue";
import { useRouter } from "vue-router";
import { useAtlasTable, type AtlasTableOptions } from "@/composables/locations/useAtlasTable";
import { useLocationMapRegions } from "@/composables/locations/useLocationMapRegions";
import { usePlaceMapPins } from "@/composables/locations/usePlaceMapPins";
import { useSiteMapLayers } from "@/composables/locations/useSiteMapLayers";
import { useSiteStructure } from "@/composables/locations/useSiteStructure";
import { useToast } from "@/composables/useToast";
import { verticalWays } from "@/lib/locations/doors";
import { levelOrdinal, levelsOf } from "@/lib/locations/levels";
import type { Point } from "@/lib/locations/mapPose";
import { planDescent, regionCentroid, regionOrigin } from "@/lib/locations/mapZoom";
import { exploreRoute, mapEditorRoute, type MapEditorLayer } from "@/lib/locations/placeRoute";
import { bindableSpaces, isSiteType } from "@/lib/locations/tiers";
import { childrenOf } from "@/lib/locations/tree";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { Location } from "@/types/location.types";

export function useAtlasDmTable(
  options: Omit<AtlasTableOptions, "usePins" | "tapMap" | "dismiss" | "toolTakesEscape"> & {
    /** Make sure the details card is showing. */
    openDetails: () => void;
    /** A new place waiting for a click on the map (frame 25): the next tap on the map is its spot. */
    aim?: { active: () => boolean; pick: (at: Point, px: Point) => void };
  },
) {
  const { frame } = options;
  const ui = useLocationsUiStore();
  const toast = useToast();
  const router = useRouter();

  // ── The offer on a map that is not this place's own (frames 07 to 10). ───
  /** The places whose offer was closed, by "Skip" or the ✕: not now, for that place only. */
  const closed = ref(new Set<string>());
  const movingPin = ref(false);
  const levelsOpen = ref(false);

  let candidates!: ReturnType<typeof usePlaceMapPins>["candidates"];
  const table = useAtlasTable({
    ...options,
    // ── Pins, written live while the Pins tool is on (#958). ───────────────
    usePins: (row, map, mapPlace) => {
      const written = usePlaceMapPins(
        () => row.value ?? { id: "", map_pins: [] },
        () => [...options.index().byId.values()],
        async (next) => {
          // Nothing is written on the stand-in, nor on a map that is on its way out.
          if (row.value && mapPlace.value?.id === row.value.id) await map.writePins(next);
        },
      );
      candidates = written.candidates;
      return written.pins;
    },
    tapMap: (clientX, clientY) => {
      if (options.aim?.active()) {
        const at = frame.value?.toImageFraction(clientX, clientY);
        if (!at || !onMap(clientX, clientY)) return true;
        frame.value?.swallowClick();
        const origin = options.frameOrigin();
        options.aim.pick(at, { x: clientX - (origin?.left ?? 0), y: clientY - (origin?.top ?? 0) });
        return true;
      }
      if (placing.value) {
        const at = frame.value?.toImageFraction(clientX, clientY);
        if (!at || !onMap(clientX, clientY)) return true;
        frame.value?.swallowClick();
        void placePin(at);
        return true;
      }
      return false;
    },
    dismiss: {
      active: () => movingPin.value || levelsOpen.value,
      run: () => {
        movingPin.value = false;
        levelsOpen.value = false;
      },
    },
    toolTakesEscape: (tool) => tool === "pins" || tool === "grid",
  });
  const { place, view, row, kind, isPlan, tool, pins, start, travelTo, putPin } = table;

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

  const editingPins = computed(() => tool.value === "pins");
  // Grid line-up works on a picture: if it goes, the tool has nothing to work on.
  watch(() => place.value?.map_url, (url) => {
    if (!url && tool.value === "grid") tool.value = null;
  });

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
  const { doors } = useSiteStructure(site);
  const stairs = computed(() => verticalWays(doors.value).length);

  function selectLevel(id: string): void {
    levelsOpen.value = false;
    if (id === site.value?.id) return;
    // Our own levels zoom like a pin; a sibling level is a plain move between maps that do not nest.
    if (levels.value?.container.id === site.value?.id) void travelTo(id);
    else options.select(id);
  }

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

  /** `toImageFraction` clamps to the picture, so a tap beside it has to be told apart here. */
  function onMap(clientX: number, clientY: number): boolean {
    const box = frame.value?.contentBox();
    const origin = options.frameOrigin();
    if (!box || !origin) return false;
    const x = clientX - origin.left;
    const y = clientY - origin.top;
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
  }

  // ── Leaving a place drops what was scratch on it. ────────────────────────
  watch(() => place.value?.id, () => {
    openRoomId.value = null;
    levelsOpen.value = false;
    movingPin.value = false;
  });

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

  return {
    table,
    candidates: candidates as Ref<ReturnType<typeof usePlaceMapPins>["candidates"]["value"]>,
    pins, editingPins, site, isSitePlace, editsPlan, litRoomId, roomReveal,
    regions, spaces, layers, hasRegionContent, openRoomId, openRoom, pickRoom, showPrepared, openSpace,
    levels, levelLabel, levelShort, levelsOpen, stairs, selectLevel,
    offer, offerHidden, movingPin, placing, closeOffer, reopenOffer, editMap, explore,
  };
}
