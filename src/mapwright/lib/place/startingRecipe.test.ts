import { describe, expect, it } from "vitest";
import { startingRecipe, type StartingPlace } from "@/mapwright/lib/place/startingRecipe";
import { bandOf } from "@/mapwright/lib/town/params";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

const place: StartingPlace = {
  id: "7b0c6f1e-1111-4222-8333-944455556666",
  locationType: "town",
  settlementAncestorType: null,
  climate: "temperate",
  terrain: null,
};
const town = (over: Partial<StartingPlace>) => startingRecipe({ ...place, ...over }).town;

describe("startingRecipe", () => {
  it("seeds from the place alone (bug: reopening an unkept place shows another town, or all places share one)", () => {
    expect(town({}).seed).toBe(town({ locationType: "city" }).seed);
    expect(town({ id: "other" }).seed).not.toBe(town({}).seed);
    const { seed } = town({});
    expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
  });

  it.each(["village", "town", "city"] as const)(
    "starts a %s in its own band (bug: a city opens as a small town)",
    (locationType) => {
      expect(bandOf(town({ locationType }).population)).toBe(locationType);
    },
  );

  it("sizes a district by its settlement (bug: a city's district opens as a town)", () => {
    const district = (settlementAncestorType: StartingPlace["settlementAncestorType"]) =>
      town({ locationType: "district", settlementAncestorType }).population;
    expect([district("city"), district("village"), district(null)]).toEqual([12000, 600, 2800]);
    expect(town({ locationType: "village", settlementAncestorType: "city" }).population).toBe(600);
  });

  it.each([
    ["desert terrain", { terrain: "desert" }],
    ["an arid climate", { climate: "arid" }],
  ] as const)("gives %s no river and little green (bug: the seed proposes a river in the sands)", (_n, over) => {
    expect(town(over).site).toEqual({ rivers: [] });
    expect(town(over).greenery).toBeLessThan(0.3);
  });

  it("greens by the land (bug: a marsh, a plain and an ice field look alike)", () => {
    expect(town({ terrain: "forest" }).greenery).toBeGreaterThan(0.5);
    expect(town({ terrain: "wetland" }).greenery).toBeGreaterThan(0.5);
    expect(town({ climate: "polar", terrain: "forest" }).greenery).toBeLessThan(0.3);
    expect(town({ climate: null, terrain: "plains" }).greenery).toBe(0.5);
  });

  it("leaves wet land's river to the seed (bug: every town starts riverless)", () => {
    expect("site" in town({ climate: "polar" })).toBe(false);
  });

  it("is a recipe the column parser accepts unchanged (bug: a kept starting map reloads differently)", () => {
    const recipe = startingRecipe({ ...place, terrain: "desert" });
    expect(parsePlaceRecipe(recipe)).toEqual(recipe);
  });

  it.each([
    ["mountains", { form: "mountains" }],
    ["hills", { form: "hills" }],
    ["coast", { sea: {} }],
    ["wetland", { wet: 1 }],
    ["plains", undefined],
    ["forest", undefined],
    ["desert", undefined],
    [null, undefined],
  ] as const)("puts a %s town on its ground (bug: a coastal or mountain town opens on a flat inland sheet)", (terrain, land) => {
    expect(town({ terrain }).land).toEqual(land);
  });
});
