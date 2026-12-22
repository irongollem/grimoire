/**
 * The picture on the Generate screen (#1456): holds the recipe being tried, draws it through the ink client and
 * paints the answer. Nothing here is stored; keeping is `useKeepMap`.
 */
import { randomSeed } from "@/lib/utils";
import { inkPixelRatio, useInkPreview, type InkQuality, type Lens } from "@/mapwright/composables/useInkPreview";
import type { CutAnswer } from "@/mapwright/lib/cut/cutTown";
import { METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import { blankSheet, drawSketch } from "@/mapwright/lib/ink/sketch";
import { SHEET_HEIGHT, SHEET_WIDTH, type MapUnits, type Mood } from "@/mapwright/public/ink";
import type { RenderResult } from "@/mapwright/public/inkClient";
import { townOptions } from "@/mapwright/lib/place/inkOptions";
import type { Moment } from "@/mapwright/lib/townYears";
import type { PlaceTarget } from "@/mapwright/lib/place/madePlace";
import type { PlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { TownLock, TownRecipe } from "@/mapwright/public/town";
import type { Point, Scar, Stroke, TownStrokeKind, View } from "@/mapwright/public/types";

/** What can change about a recipe without growing the town again. */
export type RecipeFinish = Partial<Pick<PlaceRecipe, "hand" | "paint" | "culture" | "decline" | "declineCause" | "founded" | "growth" | "declineSince">> & {
  mood?: Partial<Mood>;
};

export interface PreviewOpening {
  /** The place's name: lettered on the map, never stored in the recipe. */
  name: string;
  units: MapUnits;
  lens?: Lens | null;
}

/** Sheet units a side of a close-up. */
const CLOSE_UP_SIDE = 800;

/** `unlettered`: the names of the map's child places, which no drawing letters (`InkOptions.unlettered`). */
export function useTownPreview(canvas: () => HTMLCanvasElement | null, unlettered: () => readonly string[] = () => []) {
  let name = "";
  let lens: Lens | null = null;
  /** The last look was a draft, so the same moment is drawn again when the slider is let go. */
  let drafted = false;
  /** The framing kept while the DM paints, so a stroke stays where it was drawn. Null frames on the town. */
  let held: View | null = null;
  /** The year being looked at, as the town stood then; null is today. Only the picture on screen shows it. */
  let past: Moment | null = null;

  /** The next picture for the screen grows a town anew, and shows it growing (a first open, a reroll). */
  let watched = false;

  const ink = useInkPreview<PlaceRecipe, RenderResult>(canvas, (client, of, output, quality, sketch): Promise<RenderResult> => {
    const asked = job(of, output, quality);
    // A window shows its host's map as it is, and keeping or looking is not growing.
    if (!watched || output !== "bitmap" || lens) return client.render(asked);
    watched = false;
    const souls = asked.recipe.population;
    // A first open has no old map to hold on to: the sheet is there at once, not a spinner over nothing.
    if (!result.value) sketch((target) => blankSheet(target, of.hand));
    return client.render(asked, undefined, (snapshot) => sketch((target) => drawSketch(target, snapshot, { souls, hand: of.hand })));
  });
  const { client, recipe, units, result, busy, sketching, failure, draw, setUnits } = ink;

  function job(of: PlaceRecipe, output: "bitmap" | "png" | "closeup" | "lock" | "hit" | "cut", quality: InkQuality) {
    // Keep, Lock, Places and a cut always read today's town.
    const then = output === "bitmap" ? past : null;
    const through = output === "png" ? null : lens;
    const lettered = through?.name ?? name;
    return {
      recipe: { ...of.town, ...(then && { population: then.population }), site: { ...of.town.site, name: lettered } },
      options: { ...townOptions(of, { units: units.value, name: lettered, sentence: through?.sentence, past: then }), unlettered: unlettered() },
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: inkPixelRatio(output, quality),
      // A past town is framed on itself, as it was smaller.
      view: through?.view ?? (then ? null : held),
      output,
      quality,
    };
  }

  /** Forgets the town; a reply still on its way is dropped. */
  function close() {
    held = null;
    past = null;
    ink.close();
  }

  function open(next: PlaceRecipe, opening: PreviewOpening) {
    close();
    name = opening.name;
    lens = opening.lens ?? null;
    watched = true;
    ink.show(next, opening.units);
  }

  function change(patch: Partial<TownRecipe>, quality: InkQuality = "final") {
    if (!recipe.value) return;
    // A mark on the map keeps the framing the DM is aiming at; anything else frames on the town again.
    if ("locks" in patch || "pins" in patch || "drawn" in patch) holdFrame();
    else held = null;
    past = null;
    recipe.value = { ...recipe.value, town: { ...recipe.value.town, ...patch } };
    void draw(quality);
  }

  /** A mark on the map keeps the framing the DM is aiming at. */
  function holdFrame() {
    held ??= result.value?.view ?? null;
  }

  /**
   * What the brush leaves behind: the ground, which grows the town, and the harm over it, which only the ink reads.
   * With the same ground `town` stays the object it was, so a painted harm is a redraw and never a regrowth.
   */
  function paint({ strokes, scars }: { strokes: Stroke<TownStrokeKind>[]; scars: Scar[] }) {
    const of = recipe.value;
    if (!of) return;
    holdFrame();
    past = null;
    const same = strokes.length === of.town.strokes.length && strokes.every((stroke, i) => stroke === of.town.strokes[i]);
    const next: PlaceRecipe = { ...of, town: same ? of.town : { ...of.town, strokes }, scars };
    // No harm is no field, as the parser reads it back: an empty list would read as an unkept change.
    if (scars.length === 0) delete next.scars;
    recipe.value = next;
    void draw("final");
  }

  /** Puts another recipe in place of the one being tried (the ground it stands on changed), framed on the town. */
  function reshape(next: PlaceRecipe) {
    held = null;
    past = null;
    recipe.value = next;
    void draw("final");
  }

  const restyle: (patch: RecipeFinish) => void = ink.restyle;

  /** Shows the town as it stood at another time, or today's again. */
  function look(moment: Moment | null, quality: InkQuality = "final") {
    if (moment?.population === past?.population && moment?.decline === past?.decline && moment?.cause === past?.cause && quality === "final" && !drafted) return;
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

  function reroll() {
    // Drawn outside the slice: nothing in src/mapwright reads entropy (`lib/determinism.test.ts`).
    watched = true;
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

  /** The square of the town a battle map would be cut from, as it stands today. */
  async function cutAt(frame: CutFrame): Promise<CutAnswer | null> {
    const of = recipe.value;
    if (!of) return null;
    const answer = await client.render({ ...job(of, "cut", "final"), cut: frame });
    return answer.cutting ?? null;
  }

  /**
   * A square picture of the frame, unlettered. It leaves the map on screen as it is; the caller closes the bitmap.
   * Always in Quill: it draws houses on their footprints, which is what the cut takes, where Monk draws little
   * pictures of houses.
   */
  async function closeUp(frame: CutFrame): Promise<ImageBitmap | null> {
    const of = recipe.value;
    if (!of) return null;
    const asked = job(of, "closeup", "final");
    const answer = await client.render({
      ...asked,
      options: { ...asked.options, hand: "quill", labels: false, furniture: false, pins: [] },
      size: { width: CLOSE_UP_SIDE, height: CLOSE_UP_SIDE },
      pixelRatio: inkPixelRatio("closeup", "final"),
      view: { cx: frame.cx, cy: frame.cy, width: frame.squares * METRES_PER_SQUARE },
    });
    return answer.bitmap ?? null;
  }

  /** The sheet as it will be kept, with the recipe and view it was drawn from. */
  function png() {
    // A reopened recipe frames on the town, so a kept picture never carries the frame held for painting.
    const painting = held !== null;
    held = null;
    return ink.png(() => {
      if (painting) void draw();
    });
  }

  return { recipe, units, result, busy, sketching, failure, open, close, draw, change, paint, reshape, restyle, look, release, setUnits, reroll, takeLock, hitAt, cutAt, closeUp, png };
}
