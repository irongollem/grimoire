/**
 * The picture of a land on screen (#1456, story 10): holds the recipe being tried, draws it through the ink
 * client and paints the answer, like `useTownPreview` for a town. Nothing here is stored. This is the part of the
 * roll screen that is not a screen: restyling without regenerating, the
 * superseded drawing, and the framing. A land is framed by the DM (a window on the sheet) and stays framed until
 * they say otherwise, so no change but `close` reframes it. A year looked at is drawn over the recipe and never
 * part of it, so the kept picture is always today's.
 */
import { randomSeed } from "@/lib/utils";
import type { LandRestyle } from "@/mapwright/components/LandMapPanel.vue";
import { inkPixelRatio, useInkPreview, type InkQuality, type Lens } from "@/mapwright/composables/useInkPreview";
import { SHEET_HEIGHT, SHEET_WIDTH, type MapUnits } from "@/mapwright/public/ink";
import { landOptions } from "@/mapwright/lib/place/inkOptions";
import type { LandRenderJob, LandRenderResult } from "@/mapwright/public/inkClient";
import type { LandMapRecipe } from "@/mapwright/public/landRecipe";
import type { LandHold, LandRecipe } from "@/mapwright/public/land";
import type { Point, View } from "@/mapwright/public/types";

export interface LandOpening {
  /** The land's name as lettered on the map; null letters the one the generator gave it. */
  name: string | null;
  units: MapUnits;
  lens?: Lens | null;
}

/** `unlettered`: the names of the map's child places, which no drawing letters (`InkOptions.unlettered`). */
export function useLandPreview(canvas: () => HTMLCanvasElement | null, unlettered: () => readonly string[] = () => []) {
  let name: string | null = null;
  let lens: Lens | null = null;
  /** The window on the sheet; null shows the whole land. */
  let framed: View | null = null;
  /** The growth of the year being looked at; null is the recipe's own. Only the picture on screen shows it. */
  let past: number | null = null;
  /** The last look was a draft, so the same year is drawn again when the slider is let go. */
  let drafted = false;

  const ink = useInkPreview<LandMapRecipe, LandRenderResult>(canvas, (client, of, output, quality): Promise<LandRenderResult> =>
    client.renderLand(job(of, output, quality)),
  );
  const { client, recipe, units, result, busy, failure, draw, setUnits } = ink;

  function job(of: LandMapRecipe, output: LandRenderJob["output"], quality: InkQuality) {
    // Keep always keeps today's land.
    const then = output === "bitmap" ? past : null;
    const through = output === "png" ? null : lens;
    return {
      recipe: then === null ? of.land : { ...of.land, growth: then },
      options: { ...landOptions(of, { units: units.value, name: through?.name ?? name, sentence: through?.sentence }), unlettered: unlettered() },
      size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
      pixelRatio: inkPixelRatio(output, quality),
      view: through?.view ?? framed,
      output,
      quality,
    };
  }

  /** Forgets the land; a reply still on its way is dropped. */
  function close() {
    framed = null;
    past = null;
    drafted = false;
    ink.close();
  }

  function open(next: LandMapRecipe, opening: LandOpening) {
    close();
    name = opening.name;
    lens = opening.lens ?? null;
    framed = next.keptView ?? null;
    ink.show(next, opening.units);
  }

  /** A change to what the land is made of; a drag draws a draft. It is a change to today's land. */
  function change(patch: Partial<LandRecipe>, quality: InkQuality = "final") {
    if (!recipe.value) return;
    past = null;
    drafted = false;
    recipe.value = { ...recipe.value, land: { ...recipe.value.land, ...patch } };
    void draw(quality);
  }

  /** A change of look, of border drawing or of fall: drawn again, never generated again. */
  const restyle: (patch: LandRestyle) => void = ink.restyle;

  /** Looks at a window of the sheet; null shows the whole land again. */
  function frame(view: View | null, quality: InkQuality = "final") {
    framed = view;
    void draw(quality);
  }

  /** Shows the land as it stood at another time, or today's again. The year alone never regenerates. */
  function look(growth: number | null, quality: InkQuality = "final") {
    if (growth === past && quality === "final" && !drafted) return;
    past = growth;
    drafted = quality === "draft";
    void draw(quality);
  }

  function reroll() {
    // A held stretch names a border of the old land, so none of them is carried.
    // A removal is keyed to the old land: on the new seed its id names another place. What the DM kept (a name, a move)
    // is a snapshot and is carried to the new land.
    const edits = recipe.value?.land.edits.filter((edit) => edit.gone !== true);
    // Drawn outside the slice: nothing in src/mapwright reads entropy (`lib/determinism.test.ts`).
    change({ seed: randomSeed(), holds: [], ...(edits && { edits }) });
  }

  /** A hold on the border of today's land inside the ring; null when none runs there. Nothing is drawn or changed. */
  async function takeHold(id: string, ring: Point[]): Promise<LandHold | null> {
    const of = recipe.value;
    if (!of) throw new Error("There is no map to lock yet.");
    const answer = await client.renderLand({ ...job(of, "hold", "final"), hold: { id, ring } });
    if (!answer.hold) throw new Error("That stretch of border could not be held.");
    return answer.hold.found ? { id, ring } : null;
  }

  /** The sheet as it will be kept, with the recipe and the window it was drawn from. */
  const png = () => ink.png();

  return { recipe, units, result, busy, failure, open, close, draw, change, restyle, frame, look, setUnits, reroll, takeHold, png };
}
