import { describe, expect, it } from "vitest";
import { cutTown } from "@/mapwright/lib/cut/cutTown";
import { MAX_SQUARES } from "@/mapwright/lib/cut/frame";
import { generateTown } from "@/mapwright/lib/town/generate";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { recipe } from "@/mapwright/lib/town/strokeKit";

describe("cutTown on a city", () => {
  it("cuts 400 ft of the market with all a street holds (bug: a layer of the real model missed, or culled away)", () => {
    const of = { ...recipe(1456), population: 30_000 };
    const model = generateTown(of);
    const market = model.squares[0].stages[model.squares[0].stages.length - 1];
    const [cx, cy] = ringCentroid(market.ring);
    const { cut, anchors, counts } = cutTown(model, 1, { cx, cy, squares: MAX_SQUARES }, { seed: of.seed, cornerJitter: 0.55, pins: [] });
    expect(counts.streets).toBeGreaterThan(0);
    expect(counts.buildings).toBeGreaterThan(20);
    expect(counts.yards).toBeGreaterThan(0);
    expect(anchors.length).toBeGreaterThan(0);
    expect(cut.buildings.filter((b) => b.door === null)).toEqual([]);
    expect(counts.bounds).toBeGreaterThan(0);
    expect(counts.names).toBeGreaterThan(0);
  }, 120_000);

  it("cuts the same town and frame the same way twice (bug: a die or a sort that does not follow the geometry)", () => {
    const of = { ...recipe(1456), population: 8_000 };
    const [cx, cy] = [0, 0];
    const cutOf = () => cutTown(generateTown(of), 1, { cx, cy, squares: MAX_SQUARES }, { seed: of.seed, cornerJitter: 0.55, pins: [] });
    expect(cutOf()).toEqual(cutOf());
  }, 120_000);
});
