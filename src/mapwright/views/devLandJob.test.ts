import { describe, expect, it } from "vitest";
import { landJobOf } from "@/mapwright/views/devLandJob";
import { DEFAULT_STATE, parseDevQuery } from "@/mapwright/views/devQuery";

describe("the land job of the bench's address", () => {
  it("carries every land setting of the address into the recipe and the options", () => {
    // Bug: a bench control that writes the address but never reaches the renderer.
    const state = parseDevQuery({
      maker: "land",
      seed: "9",
      landmass: "0.3",
      broken: "0.8",
      climate: "hotSouth",
      growth: "0.4",
      zoning: "lines",
      pins: "capital:100:-200",
      strokes: '[{"kind":"range","radius":9000,"paths":[[[0,0],[5000,0]]]}]',
      hand: "monk",
      paint: "ink",
      culture: "dwarven",
      light: "night",
      units: "metres",
      labels: "0",
      furniture: "0",
      view: "1,2,60000",
    });
    const job = landJobOf(state, 2, "bitmap", "final");
    expect(job.recipe).toMatchObject({ seed: 9, landmass: 0.3, broken: 0.8, growth: 0.4, climate: { north: 0.52, south: 0.95 } });
    expect(job.recipe.pins).toMatchObject([{ kind: "capital", x: 100, y: -200 }]);
    expect(job.recipe.strokes).toMatchObject([{ kind: "range", radius: 9000 }]);
    expect(job.options).toMatchObject({ hand: "monk", paint: "ink", culture: "dwarven", zoning: "lines", units: "metres", labels: false, furniture: false });
    expect(job.options.mood.light).toBe("night");
    expect(job.view).toEqual({ cx: 1, cy: 2, width: 60000 });
  });

  it("draws a draft at one pixel to the unit", () => {
    // Bug: a slider drag drawn at the screen's full ratio.
    expect(landJobOf(DEFAULT_STATE, 2, "bitmap", "draft").pixelRatio).toBe(1);
    expect(landJobOf(DEFAULT_STATE, 2, "png", "final").pixelRatio).toBe(2);
  });

  it("carries the dials, the realm count and the decline to the renderer", () => {
    // Bug: a bench control that writes the address but whose value the job replaces with the default.
    const state = parseDevQuery({ maker: "land", settled: "0.2", rugged: "0.9", wet: "0.1", wooded: "0.7", realms: "5", decline: "ruined", cause: "frost" });
    const job = landJobOf(state, 2, "bitmap", "final");
    expect(job.recipe).toMatchObject({ settled: 0.2, rugged: 0.9, wet: 0.1, wooded: 0.7, realms: 5 });
    expect(job.options).toMatchObject({ decline: "ruined", cause: "frost" });
  });
});
