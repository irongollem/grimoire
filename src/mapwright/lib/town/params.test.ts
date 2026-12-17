import { describe, expect, it } from "vitest";
import {
  bandOf,
  bornForPopulation,
  MAX_BORN,
  MAX_SOULS,
  radiusToRaw,
  rawToRadius,
  soulsAtBorn,
  TOWN_HALF,
  WALL_RINGS,
} from "@/mapwright/lib/town/params";

describe("the population clock", () => {
  it("reaches 50,000 souls at MAX_BORN and still counts 20,000 as born 1", () => {
    // Bug: the clock stops at 20,000 (a city never grows past it), or rescales so every old date moves.
    expect(MAX_SOULS).toBe(50000);
    expect(MAX_BORN).toBe(1.3);
    expect(bornForPopulation(50000)).toBe(1.3);
    expect(bornForPopulation(20000)).toBe(1);
    expect(bornForPopulation(5000)).toBe(0.78);
    expect(bornForPopulation(1000)).toBe(0.38);
    expect(bornForPopulation(150)).toBe(0.14);
    expect(bornForPopulation(30)).toBe(0);
  });

  it("is linear between 20,000 and 50,000", () => {
    // Bug: a second knee, or the last segment bent towards a wrong end.
    expect(bornForPopulation(35000)).toBeCloseTo(1.15, 12);
    expect(bornForPopulation(60000)).toBe(MAX_BORN);
  });

  it("round-trips souls and born across the whole range, 50,000 included", () => {
    // Bug: souls and born tables read from different rows, so a slider position and its moment disagree.
    for (const souls of [30, 90, 600, 2600, 7200, 20000, 31000, 45000, 50000]) {
      expect(soulsAtBorn(bornForPopulation(souls))).toBeCloseTo(souls, 6);
    }
    expect(soulsAtBorn(MAX_BORN)).toBe(50000);
  });

  it("calls everything from 5,000 souls a city, up to the largest", () => {
    expect(bandOf(MAX_SOULS)).toBe("city");
  });
});

describe("the radius of the town's edge", () => {
  it("keeps every radius up to raw 1 as it was", () => {
    // Bug: a rescaled table moves every town of up to 20,000 souls.
    expect(rawToRadius(0.14)).toBe(85);
    expect(rawToRadius(0.38)).toBe(200);
    expect(rawToRadius(0.78)).toBe(470);
    expect(rawToRadius(1)).toBe(790);
  });

  it("puts the outermost wall ring at 1.5 km, a bit over half the sheet's half-width", () => {
    // Bug: a 50,000-soul city outgrows its own outer wall, or the sheet.
    const outer = WALL_RINGS[WALL_RINGS.length - 1].raw;
    expect(outer).toBe(1.3);
    expect(rawToRadius(outer)).toBe(1500);
    expect(rawToRadius(outer) / TOWN_HALF).toBeGreaterThan(0.55);
    expect(rawToRadius(outer) / TOWN_HALF).toBeLessThan(0.65);
  });

  it("is its own inverse, spread or not", () => {
    for (const spread of [0.85, 1, 1.25]) {
      for (const raw of [0.5, 1.1, 1.3]) {
        expect(radiusToRaw(rawToRadius(raw, spread), spread)).toBeCloseTo(raw, 9);
      }
    }
  });
});
