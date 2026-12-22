import { describe, expect, it } from "vitest";
import { generateLand } from "@/mapwright/lib/land/generate";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { parseLandMapRecipe } from "@/mapwright/public/landRecipe";

/** A draft's lod: coarse, so a whole land grows in a moment. */
const DRAFT = 13;

describe("the terrain sliders at their default", () => {
  // Bug: a dial applied as a lerp (or read from a recipe field a stored land lacks, giving NaN) moves every land made
  // before the sliders existed: a saved map would come back as another land.
  it("roll a land whose grid, rivers and lakes equal those of a stored recipe that lacks the four fields", () => {
    const recipe = rolledLand({ seed: 7 });
    const { settled: _s, rugged: _r, wet: _w, wooded: _o, ...old } = recipe;
    const stored = parseLandMapRecipe({ maker: "land", land: old });
    expect(stored).not.toBeNull();
    const a = generateLand(recipe, DRAFT);
    const b = generateLand(stored!.land, DRAFT);
    expect(b.grid.height).toEqual(a.grid.height);
    expect(b.grid.biome).toEqual(a.grid.biome);
    expect(b.grid.cover).toEqual(a.grid.cover);
    expect(b.rivers).toEqual(a.rivers);
    expect(b.lakes).toEqual(a.lakes);
  });
});
