/**
 * The picture on the Generate screen (#1456): holds the recipe being tried, draws it through the ink client and
 * paints the answer. Nothing here is stored; keeping is `useKeepMap`.
 */
import { onBeforeUnmount, ref, shallowRef } from "vue";
import { randomSeed } from "@/lib/utils";
import { SHEET_HEIGHT, SHEET_WIDTH, type Hand, type MapUnits, type Paint } from "@/mapwright/public/ink";
import { createInkClient, InkSupersededError, type RenderResult } from "@/mapwright/public/inkClient";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { TownLock, TownRecipe } from "@/mapwright/public/town";
import type { Point, View } from "@/mapwright/public/types";

type Quality = "draft" | "final";

const KEEP_PIXEL_RATIO = 2;

export interface PreviewOpening {
  /** The place's name: lettered on the map, never stored in the recipe. */
  name: string;
  /** The recipe came from the place, so its first picture shows the view the current map was drawn with. */
  stored: boolean;
  units: MapUnits;
}

export function useTownPreview(canvas: () => HTMLCanvasElement | null) {
  const client = createInkClient();
  const recipe = shallowRef<PlaceRecipe | null>(null);
  const units = ref<MapUnits>("feet");
  /** The last picture that landed; null until the first one. */
  const result = shallowRef<RenderResult | null>(null);
  const storedView = shallowRef<View | null>(null);
  const busy = ref(false);
  const failure = ref<string | null>(null);
  let name = "";
  let wantsStoredView = false;
  let latest = 0;
  /** The framing kept while the DM paints, so a stroke stays where it was drawn. Null frames on the town. */
  let held: View | null = null;

  function job(of: PlaceRecipe, output: "bitmap" | "png" | "lock", quality: Quality) {
    const screenRatio = Math.min(window.devicePixelRatio || 1, 2);
    return {
      recipe: { ...of.town, site: { ...of.town.site, name } },
      options: {
        hand: of.hand,
        paint: of.paint,
        units: units.value,
        labels: true,
        furniture: true,
        pins: [],
        title: { name },
      },
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: output === "png" ? KEEP_PIXEL_RATIO : quality === "draft" ? 1 : screenRatio,
      view: held,
      output,
      quality,
    };
  }

  async function draw(quality: Quality = "final"): Promise<void> {
    const of = recipe.value;
    if (!of) return;
    const run = ++latest;
    busy.value = true;
    failure.value = null;
    try {
      const answer = await client.render(job(of, "bitmap", quality));
      if (run !== latest) {
        answer.bitmap?.close();
        return;
      }
      const target = canvas();
      if (!answer.bitmap || !target) {
        answer.bitmap?.close();
        throw new Error("The map was drawn, but there was no picture to show.");
      }
      target.width = answer.bitmap.width;
      target.height = answer.bitmap.height;
      target.getContext("2d")?.drawImage(answer.bitmap, 0, 0);
      answer.bitmap.close();
      if (wantsStoredView) {
        storedView.value = answer.view;
        wantsStoredView = false;
      }
      result.value = answer;
    } catch (error) {
      if (error instanceof InkSupersededError || run !== latest) return;
      failure.value = error instanceof Error ? error.message : String(error);
    }
    busy.value = false;
  }

  /** Forgets the town; a reply still on its way is dropped. */
  function close() {
    latest += 1;
    held = null;
    recipe.value = null;
    result.value = null;
    storedView.value = null;
    busy.value = false;
    failure.value = null;
  }

  function open(next: PlaceRecipe, opening: PreviewOpening) {
    close();
    name = opening.name;
    wantsStoredView = opening.stored;
    units.value = opening.units;
    recipe.value = next;
    void draw();
  }

  function change(patch: Partial<TownRecipe>, quality: Quality = "final") {
    if (!recipe.value) return;
    // A mark on the map keeps the framing the DM is aiming at; anything else frames on the town again.
    const marked = "strokes" in patch || "locks" in patch || "pins" in patch;
    held = marked ? (held ?? result.value?.view ?? null) : null;
    recipe.value = { ...recipe.value, town: { ...recipe.value.town, ...patch } };
    void draw(quality);
  }

  function restyle(patch: { hand?: Hand; paint?: Paint }) {
    if (!recipe.value) return;
    recipe.value = { ...recipe.value, ...patch };
    void draw();
  }

  /** The tools are put away: the sheet frames on the town as it now stands. */
  function release() {
    if (!held) return;
    held = null;
    void draw();
  }

  function setUnits(next: MapUnits) {
    units.value = next;
    void draw();
  }

  function reroll() {
    // Drawn outside the slice: nothing in src/mapwright reads entropy (`lib/determinism.test.ts`).
    change({ seed: randomSeed() });
  }

  /** A lock on everything the town on screen has inside the ring. Nothing is drawn or changed. */
  async function takeLock(id: string, ring: Point[]): Promise<TownLock> {
    const of = recipe.value;
    if (!of) throw new Error("There is no map to lock yet.");
    const answer = await client.render({ ...job(of, "lock", "final"), lock: { id, ring } });
    if (!answer.lock) throw new Error("That part of the map could not be locked.");
    return answer.lock;
  }

  /** The sheet as it will be kept, with the recipe and view it was drawn from. */
  async function png(): Promise<{ png: Blob; view: View; recipe: PlaceRecipe }> {
    const of = recipe.value;
    if (!of) throw new Error("There is no map to keep yet.");
    // A reopened recipe frames on the town, so a kept picture never carries the frame held for painting.
    const painting = held !== null;
    held = null;
    const answer = await client.render(job(of, "png", "final"));
    if (painting) void draw();
    if (!answer.png) throw new Error("The map could not be saved as a picture.");
    return { png: answer.png, view: answer.view, recipe: of };
  }

  onBeforeUnmount(() => {
    latest += 1;
    client.dispose();
  });

  return { recipe, units, result, storedView, busy, failure, open, close, draw, change, restyle, release, setUnits, reroll, takeLock, png };
}
