import { describe, expect, it } from "vitest";
import { paintOf, splitPaint } from "@/mapwright/lib/brush/scars";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

const at = (id: string, kind: string) => ({ id, kind, radius: 40, paths: [[[0, 0]]] });
const strokes = [at("w", "water"), at("f", "forest")];
const scars = [at("b", "burned"), at("d", "flooded")];

describe("a town's painted list", () => {
  it("goes back into the recipe as it came out (bug: a scar written among the strokes, or lost on Undo)", () => {
    const recipe = parsePlaceRecipe({ maker: "town", town: { seed: 1, strokes }, scars })!;
    expect(paintOf(recipe)).toEqual([...strokes, ...scars]);
    expect(splitPaint(paintOf(recipe))).toEqual({ strokes, scars });
  });

  it("is only the ground on a town with no harm (bug: reading a missing list throws)", () => {
    expect(paintOf(parsePlaceRecipe({ maker: "town", town: { seed: 1, strokes } })!)).toEqual(strokes);
  });
});
