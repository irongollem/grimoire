import { describe, expect, it } from "vitest";
import { biomeOf, coverClassOf, woodiness } from "@/mapwright/lib/land/biome";
import { BIOMES } from "@/mapwright/public/land";

describe("biomeOf", () => {
  it.each([
    [0.05, 0.5, "ice"],
    [0.25, 0.3, "tundra"],
    [0.25, 0.7, "taiga"],
    [0.5, 0.2, "steppe"],
    [0.5, 0.6, "grass"],
    [0.8, 0.2, "sand"],
    [0.8, 0.52, "savanna"],
    [0.8, 0.8, "jungle"],
  ])("warmth %f, wetness %f is %s", (warmth, wetness, biome) => {
    // Bug: a band of the canvas's ground() blends moved or lost, so a climate loses a biome.
    expect(biomeOf(warmth, wetness, 0, 0, 0)).toBe(biome);
  });

  it("reaches every biome the grid can name", () => {
    // Bug: a biome that nothing can produce, so the ink's table for it is never drawn.
    const seen = new Set<string>();
    for (let w = 0; w <= 1; w += 0.05) for (let h = 0; h <= 1; h += 0.05) seen.add(biomeOf(w, h, 0, 0, 0));
    expect([...seen].sort()).toEqual([...BIOMES].sort());
  });

  it("lets the brush's desert and ice decide over the climate, whatever the climate", () => {
    // Bug: the brush read after the climate, so a desert stroke on a taiga stays taiga.
    expect(biomeOf(0.3, 0.8, 0, 1, 0)).toBe("sand");
    expect(biomeOf(0.05, 0.8, 0, 1, 0)).toBe("sand");
    expect(biomeOf(0.8, 0.8, 0, 0, 1)).toBe("ice");
    // Half a stroke is a stroke; less than half leaves the climate.
    expect(biomeOf(0.5, 0.6, 0, 0.5, 0)).toBe("sand");
    expect(biomeOf(0.5, 0.6, 0, 0.49, 0.49)).toBe("grass");
  });

  it("bares the high mountains above the tree line, except in a desert", () => {
    // Bug: a jungle drawn on a mountain top, or a sand dune turned into tundra.
    expect(biomeOf(0.8, 0.8, 0.9, 0, 0)).toBe("tundra");
    expect(biomeOf(0.8, 0.2, 0.9, 0, 0)).toBe("sand");
    expect(biomeOf(0.8, 0.8, 0.5, 0, 0)).toBe("jungle");
  });
});

describe("woods", () => {
  it("grows only where warm enough, wet enough and not mountainous", () => {
    // Bug: a wood on the ice, in a desert, or on a mountain.
    expect(woodiness(0.5, 0.8, 0, 200)).toBe(1);
    expect(woodiness(0.15, 0.8, 0, 200)).toBe(0);
    expect(woodiness(0.5, 0.2, 0, 200)).toBe(0);
    expect(woodiness(0.5, 0.8, 0.4, 200)).toBe(0);
    expect(woodiness(0.5, 0.8, 0, 10)).toBe(0);
  });

  it("is firs in the cold, jungle in the hot wet and broadleaf between, and nothing in the open", () => {
    // Bug: the same wood everywhere, or a wood that is not one.
    expect(coverClassOf(1, 0.25, 0.7)).toBe(2);
    expect(coverClassOf(1, 0.8, 0.8)).toBe(3);
    expect(coverClassOf(1, 0.8, 0.5)).toBe(1);
    expect(coverClassOf(1, 0.5, 0.7)).toBe(1);
    expect(coverClassOf(0.49, 0.5, 0.7)).toBe(0);
  });
});
