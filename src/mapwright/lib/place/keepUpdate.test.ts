import { describe, expect, it } from "vitest";
import { carryPins, keepUpdate, replacesForeignPicture, scaleFor, type KeepInput } from "@/mapwright/lib/place/keepUpdate";
import { startingLandRecipe } from "@/mapwright/lib/place/startingLandRecipe";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { type PlaceRecipe, parsePlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { MapPin } from "@/types/location.types";

const pin = (x: number, y: number): MapPin => ({
  child_location_id: "c",
  child_name: "Mill",
  child_type: "building",
  child_image_url: null,
  x,
  y,
  visible_to_players: true,
});

const view = { cx: 0, cy: 0, width: 1600 };
const recipe = startingRecipe({
  id: "a",
  locationType: "town",
  settlementAncestorType: null,
  climate: null,
  terrain: null,
});
recipe.town.site = { name: "Oakford" };

const input = (over: Partial<KeepInput> = {}, row: Partial<KeepInput["row"]> = {}): KeepInput => ({
  row: { map_url: "old", map_pins: [pin(0.75, 0.5)], map_scale: null, map_recipe: null, ...row },
  newUrl: "new",
  recipe,
  newView: { cx: 0, cy: 0, width: 3200 },
  oldView: view,
  ...over,
});

describe("carryPins", () => {
  it("leaves pins where they are under one view (bug: pins creep on every keep)", () => {
    const from = { cx: 37.3, cy: -91.7, width: 1234.5 };
    const { pins, clamped } = carryPins([pin(0, 0), pin(1, 1), pin(0.3, 0.8)], from, from);
    expect(clamped).toBe(0);
    pins.forEach((p, i) => {
      expect(p.x).toBeCloseTo([0, 1, 0.3][i], 9);
      expect(p.y).toBeCloseTo([0, 1, 0.8][i], 9);
    });
  });

  it("keeps a pin on its spot of ground (bug: width, centre or the sheet's shape ignored)", () => {
    // Under `view` the pin is at metres (400, 0.25 * 1131 = 282.75).
    const to = { cx: 100, cy: -100, width: 3200 };
    const [moved] = carryPins([pin(0.75, 0.75)], view, to).pins;
    expect(moved.x).toBeCloseTo(0.5 + 300 / 3200, 9);
    expect(moved.y).toBeCloseTo(0.5 + 382.75 / 2262, 9);
    expect(moved).toMatchObject({ child_location_id: "c", visible_to_players: true, child_name: "Mill" });
  });

  it("holds pins on the sheet and counts them once (bug: a pin saved off the picture, unreachable)", () => {
    const out = carryPins([pin(0, 0), pin(1, 1), pin(0.5, 0.5)], view, { cx: 0, cy: 0, width: 800 });
    expect(out.clamped).toBe(2);
    expect(out.pins.map((p) => [p.x, p.y])).toEqual([[0, 0], [1, 1], [0.5, 0.5]]);
  });

  it("stamps the recipe with the new picture's file (bug: the database drops an unchanged recipe on a new picture)", () => {
    const first = keepUpdate(input({ newUrl: "https://x/a.webp" })).update.map_recipe;
    const second = keepUpdate(input({ newUrl: "https://x/b.webp" }, { map_recipe: first as never })).update.map_recipe;
    // With the view the picture was drawn with: the next open reads the pins through it.
    expect(first).toMatchObject({ keptAs: "a.webp", keptView: { cx: 0, cy: 0, width: 3200 } });
    expect(second).not.toEqual(first);
  });

  it("takes the grid and the moving picture only with the picture they were laid on", () => {
    // Bug: a painting kept in place losing the grid and motion the DM gave it, or a new picture inheriting them.
    const dropped = { grid_calibration: null, map_motion: null };
    expect(keepUpdate(input()).update).toMatchObject(dropped);
    const same = keepUpdate(input({ newUrl: "old" })).update;
    expect(same).not.toHaveProperty("grid_calibration");
    expect(same).not.toHaveProperty("map_motion");
  });

  it.each([
    ["left", { cx: 1000, cy: 0 }],
    ["right", { cx: -1000, cy: 0 }],
    ["top", { cx: 0, cy: 700 }],
    ["bottom", { cx: 0, cy: -700 }],
  ])("counts a pin lost off the %s (bug: the screen says nothing moved off the map)", (_n, centre) => {
    expect(carryPins([pin(0.5, 0.5)], view, { ...view, ...centre }).clamped).toBe(1);
  });
});

describe("scaleFor", () => {
  it("measures 80% of the sheet in the unit asked (bug: kilometres labelled as miles)", () => {
    const wide = { cx: 0, cy: 0, width: 2011.68 };
    expect(scaleFor(wide, "mi")).toEqual({ unit: "mi", distance: 1, a: { x: 0.1, y: 0.9 }, b: { x: 0.9, y: 0.9 } });
    expect(scaleFor(wide, "km").distance).toBeCloseTo(1.609344, 9);
  });
});

describe("keepUpdate", () => {
  it("writes the picture, pins, scale and nameless recipe (bug: the old grid, motion or a stored name survive)", () => {
    const { update, clamped } = keepUpdate(input());
    expect(Object.keys(update).sort()).toEqual(
      ["grid_calibration", "map_motion", "map_pins", "map_recipe", "map_scale", "map_url"],
    );
    expect(update).toMatchObject({ map_url: "new", map_motion: null, grid_calibration: null });
    expect(update.map_scale).toEqual(scaleFor({ cx: 0, cy: 0, width: 3200 }, "mi"));
    expect(update.map_pins[0].x).toBeCloseTo(0.625, 9);
    expect(parsePlaceRecipe(update.map_recipe)?.town.site).toBeUndefined();
    expect(clamped).toBe(0);
  });

  it("leaves pins alone over a picture without a recipe (bug: pins shifted by a view that never applied)", () => {
    expect(keepUpdate(input({ oldView: null })).update.map_pins).toEqual([pin(0.75, 0.5)]);
  });

  it("keeps the place's unit unless the screen chose one (bug: a metric map flips to miles)", () => {
    const row = { map_scale: scaleFor(view, "km") };
    expect(keepUpdate(input({}, row)).update.map_scale.unit).toBe("km");
    expect(keepUpdate(input({ unit: "mi" }, row)).update.map_scale.unit).toBe("mi");
  });
});

describe("replacesForeignPicture", () => {
  it.each([
    ["an uploaded picture", "u", null, true],
    ["a picture with an unreadable recipe", "u", { maker: "town" }, true],
    ["Mapwright's own picture", "u", { maker: "town", town: { seed: 1 } }, false],
    ["no picture", null, null, false],
  ])("judges %s (bug: the DM's map is overwritten unasked, or a redraw nags)", (_n, map_url, map_recipe, expected) => {
    expect(replacesForeignPicture({ map_url, map_recipe })).toBe(expected);
  });
});

describe("keepUpdate with places put on the map", () => {
  const view = { cx: 0, cy: 0, width: 1600 };
  const atlas = (id: string, x: number): MapPin => ({ ...pin(x, 0.5), child_location_id: id });
  const places = [{ id: "inn", name: "The Gull", location_type: "inn" as const, image_url: null }];
  const placed = { ...recipe, town: { ...recipe.town, pins: [{ id: "p", kind: "place" as const, x: 400, y: 0, locationId: "inn" }] } };

  it("sets a placed pin from the recipe, carries the rest and drops what was taken off", () => {
    // Bug: a placed pin carried a second time from the old view, or a removed one surviving the keep.
    const { update, clamped } = keepUpdate(
      input(
        { recipe: placed, oldView: { cx: 800, cy: 0, width: 1600 }, newView: view, places, removed: new Set(["gone"]) },
        { map_pins: [atlas("inn", 0.99), atlas("mill", 0.25), atlas("gone", 0.5)] },
      ),
    );
    expect(update.map_pins.map((p) => [p.child_location_id, p.x])).toEqual([
      ["inn", 0.75],
      ["mill", 0.75],
    ]);
    expect(clamped).toBe(0);
  });
});

describe("keepUpdate with places made on the map", () => {
  const house = (id: string, at: [number, number]) => ({
    id,
    name: "The Gull",
    location_type: "inn" as const,
    era_start: null,
    parent_id: "a",
    target: { kind: "house" as const, id: "h", landmark: null, name: null, at, rings: [] },
  });

  /** The recipe holds the house's pin, which is where its mark is set from. */
  const holding = (x: number) => {
    const of = input().recipe as PlaceRecipe;
    return { ...of, town: { ...of.town, pins: [{ id: "h", kind: "house" as const, x, y: 0, locationId: "gull" }] } };
  };

  it("pins a made house where its recipe pin stands in the new view, hidden", () => {
    // Bug: a new pin shown to players.
    const { update } = keepUpdate(input({ recipe: holding(800), made: [house("gull", [800, 0])], revealed: new Set() }, { map_pins: [] }));
    expect(update.map_pins).toEqual([
      {
        child_location_id: "gull",
        child_name: "The Gull",
        child_type: "inn",
        child_image_url: null,
        x: 0.75,
        y: 0.5,
        visible_to_players: false,
      },
    ]);
  });

  it("counts a made house beyond the sheet and holds it on the edge", () => {
    const { update, clamped } = keepUpdate(input({ recipe: holding(5000), made: [house("gull", [5000, 0])] }, { map_pins: [] }));
    expect(update.map_pins[0].x).toBe(1);
    expect(clamped).toBe(1);
  });

  it("keeps the pin a house already has, with what the DM set on it", () => {
    // Bug: a second keep doubling the pin, or hiding one the DM has since shown.
    const held = { ...pin(0.75, 0.5), child_location_id: "gull" };
    const { update } = keepUpdate(input({ recipe: holding(400), made: [house("gull", [0, 0])] }, { map_pins: [held] }));
    expect(update.map_pins).toEqual([{ ...held, x: 0.625 }]);
  });
});

describe("keeping a land", () => {
  const land = startingLandRecipe({ id: "a", locationType: "region", climate: null });
  land.land.pins = [{ id: "p", kind: "city", x: 80_000, y: 0, locationId: "c" }];

  it("writes its pins where the sheet shows them, and stores the land (bug: Keep reads town pins only)", () => {
    const { update } = keepUpdate(input({ recipe: land, newView: { cx: 0, cy: 0, width: 640_000 }, oldView: null }));
    expect(update.map_pins).toEqual([{ ...pin(0.625, 0.5) }]);
    expect(update.map_recipe).toMatchObject({ maker: "land", keptAs: "new" });
  });

  it("does not call its own picture foreign (bug: asked about losing a picture it can draw again)", () => {
    expect(replacesForeignPicture({ map_url: "old", map_recipe: { ...land } })).toBe(false);
  });
});
