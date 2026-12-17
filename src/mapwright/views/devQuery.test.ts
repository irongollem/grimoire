import { describe, expect, it } from "vitest";
import { MAX_SOULS, MIN_SOULS } from "@/mapwright/lib/town/params";
import {
  DEFAULT_STATE,
  SLIDER_STEPS,
  parseDevQuery,
  serialiseDevQuery,
  sliderAtSouls,
  soulsAtSlider,
  type DevState,
} from "@/mapwright/views/devQuery";

describe("the dev page's address", () => {
  it("reads back everything it writes", () => {
    // Bug: a control that writes a parameter the parser ignores or spells differently.
    const state: DevState = {
      seed: 0,
      pop: 90,
      order: 0,
      sprawl: 0,
      fort: 1,
      green: 0.25,
      hand: "monk",
      paint: "ink",
      units: "metres",
      ratio: 2,
      labels: false,
      furniture: false,
      bare: true,
      grid: "sizes",
    };
    expect(parseDevQuery(serialiseDevQuery(state))).toEqual(state);
    expect(serialiseDevQuery(DEFAULT_STATE)).toEqual({});
  });

  it("falls back to the default for a value it cannot read", () => {
    // Bug: NaN, a negative seed or an unknown hand reaching the generator or the renderer.
    const bad = {
      seed: "-4",
      pop: "lots",
      order: "crooked",
      sprawl: "",
      fort: null,
      hand: "scribe",
      paint: "oil",
      units: "cubits",
      ratio: "0",
      labels: "yes",
      grid: "paints",
    };
    expect(parseDevQuery(bad)).toEqual(DEFAULT_STATE);
  });

  it("keeps the population within what a town can hold", () => {
    // Bug: a hand-typed address asking for a town below the founding or past the cap.
    expect(parseDevQuery({ pop: "1" }).pop).toBe(MIN_SOULS);
    expect(parseDevQuery({ pop: "9999999" }).pop).toBe(MAX_SOULS);
  });

  it("takes order=auto as the generator's choice", () => {
    // Bug: "auto" read as a number, which would rule every street by 0.
    expect(parseDevQuery({ order: "auto" }).order).toBeNull();
    expect(parseDevQuery({ order: "0" }).order).toBe(0);
  });
});

describe("the population slider", () => {
  it("spans the founding to the cap and keeps a preset near its place", () => {
    // Bug: a linear slider, or an inverse that disagrees with the mapping, so the thumb jumps on release.
    expect(soulsAtSlider(0)).toBe(MIN_SOULS);
    expect(soulsAtSlider(SLIDER_STEPS)).toBe(MAX_SOULS);
    expect(soulsAtSlider(SLIDER_STEPS / 2)).toBeLessThan(MAX_SOULS / 10);
    expect(Math.abs(soulsAtSlider(sliderAtSouls(2800)) - 2800)).toBeLessThanOrEqual(50);
  });
});
