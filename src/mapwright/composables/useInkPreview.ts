/**
 * What a town's picture and a land's picture share (#1456): the recipe being tried, one drawing at a time through
 * the ink client, painting the answer, and the kept PNG. The maker says how a job is built and keeps its own
 * framing; see `useTownPreview` and `useLandPreview`. Nothing here is stored.
 */
import { onBeforeUnmount, ref, shallowRef } from "vue";
import type { MapUnits, Mood } from "@/mapwright/public/ink";
import { createInkClient, InkSupersededError } from "@/mapwright/public/inkClient";
import type { View } from "@/mapwright/public/types";

export type InkQuality = "draft" | "final";
export type InkOutput = "bitmap" | "png";

/**
 * A window on this map (decision 7): what the screen looks at and letters. It changes nothing that is kept, so the
 * kept picture is framed and named as without it.
 */
export interface Lens {
  view: View;
  name: string;
  sentence: string;
}

const KEEP_PIXEL_RATIO = 2;

/** A draft is quick, the kept picture is sharp on any screen, and the rest matches this one. */
export function inkPixelRatio(output: string, quality: InkQuality): number {
  if (output === "png") return KEEP_PIXEL_RATIO;
  return quality === "draft" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
}

interface InkPicture {
  bitmap?: ImageBitmap;
  png?: Blob;
  view: View;
  printed: string[];
}

type InkClient = ReturnType<typeof createInkClient>;

/** Draws something on the canvas while the picture is still being made. Ignored once that picture is stale. */
export type Sketch = (draw: (canvas: HTMLCanvasElement) => void) => void;

export function useInkPreview<Recipe extends { mood: Mood }, Result extends InkPicture>(
  canvas: () => HTMLCanvasElement | null,
  render: (client: InkClient, of: Recipe, output: InkOutput, quality: InkQuality, sketch: Sketch) => Promise<Result>,
) {
  const client = createInkClient();
  const recipe = shallowRef<Recipe | null>(null);
  const units = ref<MapUnits>("feet");
  /** The last picture that landed; null until the first one. */
  const result = shallowRef<Result | null>(null);
  const busy = ref(false);
  /** The canvas holds a sketch of the map being made, not the picture in `result`. */
  const sketching = ref(false);
  const failure = ref<string | null>(null);
  let latest = 0;

  async function draw(quality: InkQuality = "final"): Promise<void> {
    const of = recipe.value;
    if (!of) return;
    const run = ++latest;
    busy.value = true;
    failure.value = null;
    const sketch: Sketch = (paint) => {
      const target = canvas();
      if (run !== latest || !target) return;
      paint(target);
      sketching.value = true;
    };
    try {
      const answer = await render(client, of, "bitmap", quality, sketch);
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
      sketching.value = false;
    } catch (error) {
      // A superseded drawing is replaced by one already on its way, which ends the busy state.
      if (error instanceof InkSupersededError || run !== latest) return;
      failure.value = error instanceof Error ? error.message : String(error);
      sketching.value = false;
    }
    busy.value = false;
  }

  /** Forgets the map; a reply still on its way is dropped. */
  function close() {
    latest += 1;
    recipe.value = null;
    result.value = null;
    busy.value = false;
    sketching.value = false;
    failure.value = null;
  }

  /** Draws a recipe newly opened; the maker closes first and sets its own framing. */
  function show(next: Recipe, shownIn: MapUnits) {
    units.value = shownIn;
    recipe.value = next;
    void draw();
  }

  /** A change of look: the recipe's own fields, and the mood field by field. */
  function restyle(patch: Partial<Omit<Recipe, "mood">> & { mood?: Partial<Mood> }) {
    if (!recipe.value) return;
    const { mood, ...rest } = patch;
    recipe.value = { ...recipe.value, ...rest, mood: { ...recipe.value.mood, ...mood } };
    void draw();
  }

  function setUnits(next: MapUnits) {
    units.value = next;
    void draw();
  }

  /** The sheet as it will be kept, with the recipe and view it was drawn from. `rendered` runs once it is in. */
  async function png(rendered?: () => void): Promise<{ png: Blob; view: View; recipe: Recipe }> {
    const of = recipe.value;
    if (!of) throw new Error("There is no map to keep yet.");
    const answer = await render(client, of, "png", "final", () => {});
    rendered?.();
    if (!answer.png) throw new Error("The map could not be saved as a picture.");
    // What the picture says is kept with it, so a place named on it can be told apart later (#1460).
    return { png: answer.png, view: answer.view, recipe: { ...of, printed: answer.printed } };
  }

  onBeforeUnmount(() => {
    latest += 1;
    client.dispose();
  });

  return { client, recipe, units, result, busy, sketching, failure, draw, close, show, restyle, setUnits, png };
}
