import { describe, expect, it } from "vitest";
import { startingLandRecipe } from "@/mapwright/lib/place/startingLandRecipe";
import { LAND_CLIMATES } from "@/mapwright/public/land";
import { parseLandMapRecipe } from "@/mapwright/public/placeRecipe";
import type { Climate } from "@/types/calendar.types";

const start = (climate: Climate | null, locationType: "region" | "world" | "plane" = "region", id = "a") =>
  startingLandRecipe({ id, locationType, climate });

describe("startingLandRecipe", () => {
  it("seeds from the place alone (bug: reopening shows another land, or all places share one)", () => {
    expect(start(null).land.seed).toBe(start("polar", "world").land.seed);
    expect(start(null, "region", "b").land.seed).not.toBe(start(null).land.seed);
  });

  it.each([
    ["polar", LAND_CLIMATES.coldNorth],
    ["cold", LAND_CLIMATES.coldNorth],
    ["tropical", LAND_CLIMATES.hotSouth],
    ["arid", LAND_CLIMATES.hotSouth],
    ["warm", LAND_CLIMATES.hotSouth],
    ["temperate", LAND_CLIMATES.temperate],
    ["underground", LAND_CLIMATES.temperate],
    [null, LAND_CLIMATES.temperate],
  ] as const)("starts a %s land at its climate (bug: every land temperate)", (climate, expected) => {
    expect(start(climate).land.climate).toEqual(expected);
  });

  it("starts a world or a plane as the whole world whatever the campaign's weather", () => {
    expect(start("polar", "world").land.climate).toEqual(LAND_CLIMATES.wholeWorld);
    expect(start(null, "plane").land.climate).toEqual(LAND_CLIMATES.wholeWorld);
  });

  it("starts a new land halfway to fought over, with nothing held (bug: a new land has no history at all)", () => {
    expect(start(null).land).toMatchObject({ contested: 0.5, holds: [] });
  });

  it("is a recipe the parser gives back unchanged (bug: an unkept land differs once reopened)", () => {
    const recipe = start("cold");
    expect(parseLandMapRecipe(recipe)).toEqual(recipe);
  });
});
