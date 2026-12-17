import { describe, expect, it } from "vitest";
import { MAX_SOULS, MIN_SOULS } from "@/mapwright/lib/town/params";
import { SLIDER_STEPS, sliderAtSouls, soulsAtSlider } from "@/mapwright/lib/town/populationScale";

describe("the population slider", () => {
  it("spans the founding to the cap and keeps a preset near its place", () => {
    // Bug: a linear slider, or an inverse that disagrees with the mapping, so the thumb jumps on release.
    expect(soulsAtSlider(0)).toBe(MIN_SOULS);
    expect(soulsAtSlider(SLIDER_STEPS)).toBe(MAX_SOULS);
    expect(soulsAtSlider(SLIDER_STEPS / 2)).toBeLessThan(MAX_SOULS / 10);
    expect(Math.abs(soulsAtSlider(sliderAtSouls(2800)) - 2800)).toBeLessThanOrEqual(50);
  });
});
