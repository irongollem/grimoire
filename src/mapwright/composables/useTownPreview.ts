/**
 * The picture on the Generate screen (#1456): holds the recipe being tried, draws it through the ink client and
 * paints the answer. Nothing here is stored; keeping is `useKeepMap`.
 */
import { onBeforeUnmount, ref, shallowRef } from "vue";
import { randomSeed } from "@/lib/utils";
import { SHEET_HEIGHT, SHEET_WIDTH, type MapUnits, type Mood } from "@/mapwright/public/ink";
import { createInkClient, InkSupersededError, type RenderResult } from "@/mapwright/public/inkClient";
import type { Moment } from "@/mapwright/lib/townYears";
import type { PlaceTarget } from "@/mapwright/lib/place/madePlace";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { TownLock, TownRecipe } from "@/mapwright/public/town";
import type { Point, View } from "@/mapwright/public/types";

type Quality = "draft" | "final";

const KEEP_PIXEL_RATIO = 2;

/** What can change about a recipe without growing the town again. */
export type RecipeFinish = Partial<Pick<PlaceRecipe, "hand" | "paint" | "culture" | "decline" | "founded" | "growth" | "declineSince">> & {
  mood?: Partial<Mood>;
};

export interface PreviewOpening {
  /** The place's name: lettered on the map, never stored in the recipe. */
  name: string;
  units: MapUnits;
}

export function useTownPreview(canvas: () => HTMLCanvasElement | null) {
  const client = createInkClient();
  const recipe = shallowRef<PlaceRecipe | null>(null);
  const units = ref<MapUnits>("feet");
  /** The last picture that landed; null until the first one. */
  const result = shallowRef<RenderResult | null>(null);
  const busy = ref(false);
  const failure = ref<string | null>(null);
  let name = "";
  let latest = 0;
  /** The last look was a draft, so the same moment is drawn again when the slider is let go. */
  let drafted = false;
  /** The framing kept while the DM paints, so a stroke stays where it was drawn. Null frames on the town. */
  let held: View | null = null;
  /** The year being looked at, as the town stood then; null is today. Only the picture on screen shows it. */
  let past: Moment | null = null;

  function job(of: PlaceRecipe, output: "bitmap" | "png" | "lock" | "hit", quality: Quality) {
    const screenRatio = Math.min(window.devicePixelRatio || 1, 2);
    // Keep, Lock and Places always read today's town.
    const then = output === "bitmap" ? past : null;
    return {
      recipe: { ...of.town, ...(then && { population: then.population }), site: { ...of.town.site, name } },
      options: {
        hand: of.hand,
        paint: of.paint,
        mood: of.mood,
        culture: of.culture,
        decline: then?.decline ?? of.decline,
        units: units.value,
        labels: true,
        furniture: true,
        pins: [],
        title: { name },
      },
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: output === "png" ? KEEP_PIXEL_RATIO : quality === "draft" ? 1 : screenRatio,
      // A past town is framed on itself, as it was smaller.
      view: then ? null : held,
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
    past = null;
    recipe.value = null;
    result.value = null;
    busy.value = false;
    failure.value = null;
  }

  function open(next: PlaceRecipe, opening: PreviewOpening) {
    close();
    name = opening.name;
    units.value = opening.units;
    recipe.value = next;
    void draw();
  }

  function change(patch: Partial<TownRecipe>, quality: Quality = "final") {
    if (!recipe.value) return;
    // A mark on the map keeps the framing the DM is aiming at; anything else frames on the town again.
    const marked = "strokes" in patch || "locks" in patch || "pins" in patch || "drawn" in patch;
    held = marked ? (held ?? result.value?.view ?? null) : null;
    past = null;
    recipe.value = { ...recipe.value, town: { ...recipe.value.town, ...patch } };
    void draw(quality);
  }

  function restyle(patch: RecipeFinish) {
    if (!recipe.value) return;
    const { mood, ...rest } = patch;
    recipe.value = { ...recipe.value, ...rest, mood: { ...recipe.value.mood, ...mood } };
    void draw();
  }

  /** Shows the town as it stood at another time, or today's again. */
  function look(moment: Moment | null, quality: Quality = "final") {
    if (moment?.population === past?.population && moment?.decline === past?.decline && quality === "final" && !drafted) return;
    past = moment;
    drafted = quality === "draft";
    void draw(quality);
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

  /** The building or landmark standing at a point of the map on screen, or within `slopMetres` of it. */
  async function hitAt(point: Point, slopMetres: number): Promise<PlaceTarget | null> {
    const of = recipe.value;
    if (!of) return null;
    const answer = await client.render({ ...job(of, "hit", "final"), hit: { point, slopMetres } });
    return answer.hit ?? null;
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

  return { recipe, units, result, busy, failure, open, close, draw, change, restyle, look, release, setUnits, reroll, takeLock, hitAt, png };
}
