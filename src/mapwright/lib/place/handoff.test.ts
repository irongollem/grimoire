import { describe, expect, it } from "vitest";
import { cutLoose, followLand, handoffSeed, shapedLine } from "@/mapwright/lib/place/handoff";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { townTerrain } from "@/mapwright/lib/town/ground";
import { parsePlaceRecipe, type TownMapRecipe } from "@/mapwright/public/placeRecipe";

const own = startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null });
const handoff = {
  site: { rivers: [{ enter: [0, -3200] as [number, number], via: [80, 0] as [number, number], leave: [3200, 0] as [number, number], width: 40, name: "River Wend" }], roads: [{ bearing: -Math.PI / 2 }, { bearing: 0 }] },
  land: { form: "hills" as const },
  greenery: 0.6,
};
const mine: TownMapRecipe = {
  ...own,
  town: {
    ...own.town,
    seed: 7,
    population: 900,
    sprawl: 0.9,
    pins: [{ id: "m", kind: "market", x: 10, y: 20 }],
    strokes: [{ id: "river", kind: "river", radius: 25, paths: [[[-900, 60], [900, 60]]] }],
  },
};

describe("a town that follows its land", () => {
  it("keeps the DM's brush, pins, sliders and seed", () => {
    // Bug: a fresh read of the land rebuilds the recipe and drops what the DM set.
    const { site, land, ...rest } = followLand(mine, handoff).town;
    expect(rest).toEqual(mine.town);
    expect([site, land]).toEqual([handoff.site, handoff.land]);
  });

  it("keeps the town's own name", () => {
    // Bug: following the land renames the town to nothing.
    const named = { ...mine, town: { ...mine.town, site: { name: "Ashby" } } };
    expect(followLand(named, handoff).town.site).toEqual({ ...handoff.site, name: "Ashby" });
  });

  it("gives way to a main river the DM painted", () => {
    // Bug: the land's river stays beside the painted one.
    const shaped = followLand(mine, handoff).town;
    expect(townTerrain(shaped).siteIds.size).toBe(0);
    expect(townTerrain({ ...shaped, strokes: [] }).siteIds.size).toBe(1);
  });

  it("is left alone once cut loose, through a save and a reload", () => {
    // Bug: the next roll re-attaches a town the DM cut loose.
    const loose = cutLoose(followLand(mine, handoff), own);
    expect(loose.town.site).toBeUndefined();
    const reopened = parsePlaceRecipe(loose)!;
    expect(followLand(reopened, handoff)).toBe(reopened);
  });

  it("keeps the river's whole course in the stored snapshot", () => {
    // Bug: the parser drops `via`, and the kept town's river moves on reload.
    expect(parsePlaceRecipe(followLand(mine, handoff))!.town.site!.rivers).toEqual(handoff.site.rivers);
  });

  it("seeds a new town from the land and the place", () => {
    // Bug: every town on a land rolls the same town, or a rerolled land the old one.
    expect(handoffSeed(1, "a")).toBe(handoffSeed(1, "a"));
    expect(new Set([handoffSeed(1, "a"), handoffSeed(1, "b"), handoffSeed(2, "a")]).size).toBe(3);
  });

  it("says in one line what shaped it", () => {
    // Bug: bearings named with north and south swapped (y points south).
    expect(shapedLine("Oakmere", handoff.site, false)).toBe("Shaped by Oakmere: the Wend, roads from the north and east.");
  });
});
