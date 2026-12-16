import { describe, expect, it } from "vitest";
import { biomeOfPlace, BIOMES, habitatFor, HABITATS } from "./biome";

const p = (terrain: string | null, climate: string | null, locationType: string | null = "region") => ({ terrain, climate, locationType });
const TYPES = ["continent", "region", "country", "city", "town", "village", "district", "building", "room", "dungeon", "wilderness", "other", "world", "plane", "store", "tavern", "inn", "grounds", "wilds"];
const SETTLEMENTS = ["city", "town", "village", "district"];

describe("biomeOfPlace", () => {
  it("maps every terrain", () => {
    expect(biomeOfPlace(p("mountains", null))).toBe("mountain");
    expect(biomeOfPlace(p("hills", null))).toBe("hills");
    expect(biomeOfPlace(p("forest", null))).toBe("forest");
    expect(biomeOfPlace(p("plains", null))).toBe("grassland");
    expect(biomeOfPlace(p("coast", null))).toBe("coast");
    expect(biomeOfPlace(p("wetland", null))).toBe("swamp");
    expect(biomeOfPlace(p("desert", null))).toBe("desert");
  });
  it("treats every settlement type as a city, whatever the terrain", () => {
    for (const t of SETTLEMENTS) expect(biomeOfPlace(p("forest", "polar", t))).toBe("city");
  });
  it("does not treat any other location type as a city", () => {
    for (const t of TYPES.filter((x) => !SETTLEMENTS.includes(x))) expect(biomeOfPlace(p("forest", null, t))).toBe("forest");
  });
  it("lets polar override terrain except mountains", () => {
    expect(biomeOfPlace(p("forest", "polar"))).toBe("cold");
    expect(biomeOfPlace(p("coast", "polar"))).toBe("cold");
    expect(biomeOfPlace(p("mountains", "polar"))).toBe("mountain");
  });
  it("makes cold climate cold only over plains or no terrain", () => {
    expect(biomeOfPlace(p(null, "cold"))).toBe("cold");
    expect(biomeOfPlace(p("plains", "cold"))).toBe("cold");
    expect(biomeOfPlace(p("forest", "cold"))).toBe("forest");
  });
  it("makes arid with no terrain a desert, but not over other terrain", () => {
    expect(biomeOfPlace(p(null, "arid"))).toBe("desert");
    expect(biomeOfPlace(p("plains", "arid"))).toBe("grassland");
  });
  it("is unknown when nothing says anything, and for the other climates alone", () => {
    for (const c of [null, "temperate", "warm", "tropical", "underground"]) expect(biomeOfPlace(p(null, c))).toBeNull();
    expect(biomeOfPlace({ terrain: null, climate: null, locationType: null })).toBeNull();
  });
  it("only ever returns a known biome", () => {
    for (const t of ["mountains", "hills", "forest", "plains", "coast", "wetland", "desert", null])
      for (const c of ["polar", "cold", "temperate", "warm", "tropical", "arid", "underground", null]) {
        const b = biomeOfPlace(p(t, c));
        if (b !== null) expect(BIOMES).toContain(b);
      }
  });
});

describe("habitatFor", () => {
  // Bug caught: a terrain read into the wrong habitat (wetland missed, mountains left with no table).
  it("reads each terrain into its wilderness habitat", () => {
    expect(habitatFor({ terrain: "coast", climate: null })).toBe("coast");
    expect(habitatFor({ terrain: "desert", climate: null })).toBe("desert");
    expect(habitatFor({ terrain: "forest", climate: null })).toBe("forest");
    expect(habitatFor({ terrain: "hills", climate: null })).toBe("hills");
    expect(habitatFor({ terrain: "wetland", climate: null })).toBe("swamp");
    expect(habitatFor({ terrain: "mountains", climate: null })).toBe("hills");
  });

  // Bug caught: polar or cold land walked as temperate; the climate must reach the habitat as it reaches the name.
  it("reads polar and cold climates as arctic, and arid with no terrain as desert", () => {
    expect(habitatFor({ terrain: "forest", climate: "polar" })).toBe("arctic");
    expect(habitatFor({ terrain: null, climate: "cold" })).toBe("arctic");
    expect(habitatFor({ terrain: null, climate: "arid" })).toBe("desert");
  });

  // Bug caught: plains or an unknown place given a table it has none of (grassland is a biome, not a habitat).
  it("is null when the place names none of the six", () => {
    expect(habitatFor({ terrain: "plains", climate: "temperate" })).toBeNull();
    expect(habitatFor({ terrain: null, climate: null })).toBeNull();
  });

  // Bug caught: a settlement read as a city (no habitat), so a town on a coast had no wilderness around it.
  it("reads the land around a settlement, not the settlement", () => {
    const town = { terrain: "coast", climate: null, locationType: "town" };
    expect(habitatFor(town)).toBe("coast");
    expect(HABITATS).toHaveLength(6);
  });
});
