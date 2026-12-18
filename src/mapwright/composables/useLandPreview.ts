/**
 * The picture of a land on screen (#1456, story 10): holds the recipe being tried, draws it through the ink
 * client and paints the answer, like `useTownPreview` for a town. Nothing here is stored. The roll screen for a
 * land is a later story; this is the part of it that is not a screen: restyling without regenerating, the
 * superseded drawing, and the framing. A land is framed by the DM (a window on the sheet) and stays framed until
 * they say otherwise, so no change but `close` reframes it.
 */
import { onBeforeUnmount, ref, shallowRef } from "vue";
import { randomSeed } from "@/lib/utils";
import { SHEET_HEIGHT, SHEET_WIDTH, type Culture, type Hand, type MapUnits, type Mood, type Paint } from "@/mapwright/public/ink";
import { createInkClient, InkSupersededError, type LandRenderResult } from "@/mapwright/public/inkClient";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";
import type { LandRecipe, Zoning } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";

type Quality = "draft" | "final";

const KEEP_PIXEL_RATIO = 2;

export interface LandOpening {
  /** The land's name as lettered on the map; null letters the one the generator gave it. */
  name: string | null;
  units: MapUnits;
}

export function useLandPreview(canvas: () => HTMLCanvasElement | null) {
  const client = createInkClient();
  const recipe = shallowRef<LandMapRecipe | null>(null);
  const units = ref<MapUnits>("feet");
  /** The last picture that landed; null until the first one. */
  const result = shallowRef<LandRenderResult | null>(null);
  const busy = ref(false);
  const failure = ref<string | null>(null);
  let name: string | null = null;
  let latest = 0;
  /** The window on the sheet; null shows the whole land. */
  let framed: View | null = null;

  function job(of: LandMapRecipe, output: "bitmap" | "png", quality: Quality) {
    const screenRatio = Math.min(window.devicePixelRatio || 1, 2);
    return {
      recipe: of.land,
      options: {
        hand: of.hand,
        paint: of.paint,
        mood: of.mood,
        culture: of.culture,
        zoning: of.zoning,
        units: units.value,
        labels: true,
        furniture: true,
        pins: [],
        title: name === null ? {} : { name },
      },
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: output === "png" ? KEEP_PIXEL_RATIO : quality === "draft" ? 1 : screenRatio,
      view: framed,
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
      const answer = await client.renderLand(job(of, "bitmap", quality));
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
      // A superseded drawing is replaced by one already on its way, which ends the busy state.
      if (error instanceof InkSupersededError || run !== latest) return;
      failure.value = error instanceof Error ? error.message : String(error);
    }
    busy.value = false;
  }

  /** Forgets the land; a reply still on its way is dropped. */
  function close() {
    latest += 1;
    framed = null;
    recipe.value = null;
    result.value = null;
    busy.value = false;
    failure.value = null;
  }

  function open(next: LandMapRecipe, opening: LandOpening) {
    close();
    name = opening.name;
    units.value = opening.units;
    framed = next.keptView ?? null;
    recipe.value = next;
    void draw();
  }

  /** A change to what the land is made of or the year; a drag draws a draft. The year alone never regenerates. */
  function change(patch: Partial<LandRecipe>, quality: Quality = "final") {
    if (!recipe.value) return;
    recipe.value = { ...recipe.value, land: { ...recipe.value.land, ...patch } };
    void draw(quality);
  }

  function restyle(patch: { hand?: Hand; paint?: Paint; culture?: Culture; zoning?: Zoning; mood?: Partial<Mood> }) {
    if (!recipe.value) return;
    const { mood, ...rest } = patch;
    recipe.value = { ...recipe.value, ...rest, mood: { ...recipe.value.mood, ...mood } };
    void draw();
  }

  /** Looks at a window of the sheet; null shows the whole land again. */
  function frame(view: View | null, quality: Quality = "final") {
    framed = view;
    void draw(quality);
  }

  function setUnits(next: MapUnits) {
    units.value = next;
    void draw();
  }

  function reroll() {
    // Drawn outside the slice: nothing in src/mapwright reads entropy (`lib/determinism.test.ts`).
    change({ seed: randomSeed() });
  }

  /** The sheet as it will be kept, with the recipe and the window it was drawn from. */
  async function png(): Promise<{ png: Blob; view: View; recipe: LandMapRecipe }> {
    const of = recipe.value;
    if (!of) throw new Error("There is no map to keep yet.");
    const answer = await client.renderLand(job(of, "png", "final"));
    if (!answer.png) throw new Error("The map could not be saved as a picture.");
    return { png: answer.png, view: answer.view, recipe: of };
  }

  onBeforeUnmount(() => {
    latest += 1;
    client.dispose();
  });

  return { recipe, units, result, busy, failure, open, close, draw, change, restyle, frame, setUnits, reroll, png };
}
