/*
 * The "cut a battle map" tool's side of the Roll a map screen (#1456 story 17): what `MapCutBar` asks for (a name,
 * a close-up, whether the frame stands in a building, the parent) and the cuts waiting for Keep, which are made
 * places with a `cut` (`lib/place/madePlace.ts`). `useMapCut` holds the frame.
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useToast } from "@/composables/useToast";
import { useMapCut } from "@/mapwright/composables/useMapCut";
import type { usePlacePins } from "@/mapwright/composables/usePlacePins";
import type { useTownPreview } from "@/mapwright/composables/useTownPreview";
import { rollCutName } from "@/mapwright/lib/cut/cutNames";
import { frameRing, METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import type { MadePlaceType } from "@/mapwright/lib/place/madePlace";
import type { Point, View } from "@/mapwright/public/types";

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

  function make({ name, location_type, frame }: { name: string; location_type: MadePlaceType; frame: CutFrame }) {
    const at: Point = [frame.cx, frame.cy];
    const mapId = newId();
    pins.make({
      id: newId(),
      name,
      location_type,
      era_start: null,
      parent_id: parentAt(at),
      target: { kind: "cut", id: mapId, landmark: null, name: null, at, rings: [frameRing(frame)] },
      cut: { squares: frame.squares, mapId },
    });
  }

  const cuts = computed(() =>
    pins.made.value.flatMap(({ id, name, cut: taken }) => (taken ? [{ id, name, squares: taken.squares }] : [])),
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

  return { cut, picture, parentName, inBuilding, cuts, nameFor, drawCloseUp, make, remove, reset };
}
