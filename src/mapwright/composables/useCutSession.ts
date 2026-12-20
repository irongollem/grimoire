/*
 * The "cut a battle map" tool's side of the Roll a map screen (#1456 story 17): what `MapCutBar` asks for (a name,
 * a close-up, whether the frame stands in a building, the parent) and the cuts waiting for Keep, which are made
 * places with a `cut` (`lib/place/madePlace.ts`). `useMapCut` holds the frame.
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import type { CutBuilding, CutPoint } from "@/cartographer/public/lib/siteCut.types";
import { useToast } from "@/composables/useToast";
import { cellsInsideRing } from "@/lib/map/polygon";
import { useMapCut } from "@/mapwright/composables/useMapCut";
import type { usePlacePins } from "@/mapwright/composables/usePlacePins";
import type { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { rollCutName } from "@/mapwright/lib/cut/cutNames";
import { frameRing, METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import type { CutRoom, MadePlaceType } from "@/mapwright/lib/place/madePlace";
import type { Point, View } from "@/mapwright/public/types";
import { parseCellKey } from "@/types/dungeonMap.types";

/** A building the DM may pick as a room, with where its number is written, in the cut's cells. */
export interface PickBuilding extends Pick<CutBuilding, "id" | "name" | "rings"> {
  at: CutPoint;
}

/** A cut the DM asked for, with the buildings picked to be its rooms. */
export interface CutRequest {
  name: string;
  location_type: MadePlaceType;
  frame: CutFrame;
  rooms: Pick<CutRoom, "buildingId" | "name">[];
}

/**
 * The buildings with a whole cell of ground inside the square; a sliver over the edge can hold no room. Landmarks
 * come first, in the town's order either side, and the pick numbers them as they come.
 */
function pickable(buildings: readonly CutBuilding[], size: number): PickBuilding[] {
  const landmarksFirst = [...buildings].sort((a, b) => Number(!!b.landmark) - Number(!!a.landmark));
  return landmarksFirst.flatMap(({ id, name, rings }) => {
    const centres = rings
      .flatMap((ring) => cellsInsideRing(ring))
      .map(parseCellKey)
      .filter(([x, y]) => x >= 0 && y >= 0 && x < size && y < size)
      .map(([x, y]): CutPoint => [x + 0.5, y + 0.5]);
    if (!centres.length) return [];
    const mean = [0, 1].map((axis) => centres.reduce((sum, c) => sum + c[axis], 0) / centres.length);
    // Squared, only to compare: the engine is left to round `hypot` as it likes.
    const off = (c: CutPoint) => (c[0] - mean[0]) * (c[0] - mean[0]) + (c[1] - mean[1]) * (c[1] - mean[1]);
    // A cell of the building nearest its middle, so that an L's number is not written in the yard.
    const at = centres.reduce((best, c) => (off(c) < off(best) ? c : best));
    return [{ id, name, rings, at }];
  });
}

export function useCutSession({
  preview,
  pins,
  parentAt,
  nameOf,
  newId,
}: {
  preview: Pick<ReturnType<typeof useTownPreview>, "result" | "cutAt" | "closeUp" | "hitAt">;
  pins: Pick<ReturnType<typeof usePlacePins<string>>, "made" | "make" | "chosen" | "remove">;
  /** The place a spot of the map belongs to. */
  parentAt: (at: Point) => string;
  nameOf: (placeId: string) => string;
  /** Minted by the screen: nothing in src/mapwright outside its views reads entropy. */
  newId: () => string;
}) {
  const toast = useToast();
  const cut = useMapCut();
  const failed = (error: unknown) => toast.error(toast.fromError(error));

  const centre = computed<Point | null>(() => (cut.frame.value ? [cut.frame.value.cx, cut.frame.value.cy] : null));
  const parentName = computed(() => (centre.value ? nameOf(parentAt(centre.value)) : ""));

  /** The close-up's picture. This owns the bitmap: the one it replaces is closed. */
  const picture = shallowRef<{ bitmap: ImageBitmap; view: View } | null>(null);
  let asked = 0;
  function show(next: { bitmap: ImageBitmap; view: View } | null) {
    picture.value?.bitmap.close();
    picture.value = next;
  }
  function dropPicture() {
    asked += 1;
    show(null);
  }
  async function drawCloseUp(view: View) {
    const mine = ++asked;
    try {
      // The whole of what the card shows, its margin round the frame included.
      const bitmap = await preview.closeUp({ cx: view.cx, cy: view.cy, squares: view.width / METRES_PER_SQUARE });
      if (!bitmap) return;
      // The card holds its picture still under a finger, so none is taken from under it; it asks again after.
      if (mine !== asked || cut.dragging.value) bitmap.close();
      else show({ bitmap, view });
    } catch (error) {
      if (mine === asked) failed(error);
    }
  }
  watch(() => !!cut.frame.value && cut.on.value, (framing) => !framing && dropPicture());
  onBeforeUnmount(dropPicture);

  const inBuilding = ref(false);
  let looked = 0;
  watch(
    [centre, () => cut.dragging.value, () => preview.result.value],
    async () => {
      const at = centre.value;
      const mine = ++looked;
      if (!at || cut.dragging.value) return;
      try {
        const hit = await preview.hitAt(at, 0);
        if (mine === looked) inBuilding.value = hit !== null;
      } catch (error) {
        failed(error);
      }
    },
  );

  async function nameFor(seed: number, frame: CutFrame): Promise<string> {
    const type: MadePlaceType = inBuilding.value ? "building" : "wilds";
    try {
      const answer = await preview.cutAt(frame);
      return rollCutName(answer?.anchors ?? [], seed, type);
    } catch (error) {
      failed(error);
      return rollCutName([], seed, type);
    }
  }

  /** What the DM may pick from in this square; null when it could not be read, so that nothing is cut. */
  async function buildingsAt(frame: CutFrame): Promise<PickBuilding[] | null> {
    try {
      const answer = await preview.cutAt(frame);
      return answer ? pickable(answer.cut.buildings, answer.cut.size) : null;
    } catch (error) {
      failed(error);
      return null;
    }
  }

  function make({ name, location_type, frame, rooms }: CutRequest) {
    const at: Point = [frame.cx, frame.cy];
    const mapId = newId();
    pins.make({
      id: newId(),
      name,
      location_type,
      era_start: null,
      parent_id: parentAt(at),
      target: { kind: "cut", id: mapId, landmark: null, name: null, at, rings: [frameRing(frame)] },
      cut: { squares: frame.squares, mapId, rooms: rooms.map((room) => ({ id: newId(), regionId: newId(), ...room })) },
    });
  }

  const cuts = computed(() =>
    pins.made.value.flatMap(({ id, name, cut: taken }) => (taken ? [{ id, name, squares: taken.squares, rooms: taken.rooms.length }] : [])),
  );

  function remove(id: string) {
    pins.chosen.value = id;
    pins.remove();
  }

  /** The frame belongs to the place as loaded. */
  function reset() {
    cut.reset();
    dropPicture();
    inBuilding.value = false;
  }

  return { cut, picture, parentName, inBuilding, cuts, nameFor, buildingsAt, drawCloseUp, make, remove, reset };
}
