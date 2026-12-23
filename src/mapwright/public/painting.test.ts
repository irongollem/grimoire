import { describe, expect, it } from "vitest";
import { paintingState, planKey, sameView, type Lettering } from "@/mapwright/public/painting";
import { importableRecipe, parseMapRecipe, stampRecipe, type MapRecipe } from "@/mapwright/public/placeRecipe";

const pin = { id: "p", kind: "temple", x: 1, y: 2, locationId: "loc-a" };
const stroke = { id: "s", kind: "forest", paths: [[[0, 0], [1, 1]]], radius: 4 };

const town = (model: object = {}, rest: object = {}) =>
  parseMapRecipe({ maker: "town", town: { seed: 7, pins: [pin], site: { name: "Oakford", roads: [] }, ...model }, ...rest })!;
const land = (model: object = {}, rest: object = {}) => parseMapRecipe({ maker: "land", land: { seed: 7, pins: [], ...model }, ...rest })!;
const view = { cx: 0, cy: 0, width: 900 };
const lettering: Lettering = { units: "feet", title: "Ashby" };
const row = (map_recipe: unknown, name = "Ashby", map_scale: unknown = null) => ({ name, map_recipe, map_scale }) as never;
const painted = (recipe: MapRecipe) => ({ ...recipe, painted: { plan: planKey(recipe, lettering), look: "painted" } });

describe("planKey", () => {
  it.each([
    ["the lettered names", town({}, { printed: ["Oakford"] })],
    ["the kept view", town({}, { keptView: view })],
    ["the picture's stamp", stampRecipe(town(), "https://x/map.webp", view)],
    ["the painting itself", painted(town())],
    ["a cut's pin", town({ pins: [pin, { id: "c", kind: "cut", x: 3, y: 4 }] })],
    ["which place a pin stands for", town({ pins: [{ ...pin, locationId: "loc-b" }] })],
    ["the place's name", town({ site: { name: "Ashby", roads: [] } })],
    ["the years", town({}, { founded: 900, growth: "steady", declineSince: 1200 })],
    ["cut loose from the land", town({}, { handoff: "loose" })],
    ["an empty list of harms", { ...town(), scars: [] } as MapRecipe],
  ])("is the same whatever %s is (bug: a current painting is called older than its plan)", (_what, other) => {
    expect(planKey(other, lettering)).toBe(planKey(town(), lettering));
  });

  it.each([
    ["a slider", town({ sprawl: 0.9 })],
    ["the population", town({ population: 9000 })],
    ["a stroke", town({ strokes: [stroke] })],
    ["a name", town({ names: { "label-1": "Fish Street" } })],
    ["a pin moved", town({ pins: [{ ...pin, x: 50 }] })],
    ["the ground", town({ site: { name: "Oakford", roads: [{ bearing: 1 }] } })],
    ["the mood", town({}, { mood: { light: "night" } })],
    ["the decline", town({}, { decline: "ruined" })],
    ["the hand", town({}, { hand: "monk" })],
    ["a harm", town({}, { scars: [{ ...stroke, kind: "burned" }] })],
    ["a pin unlinked from its place", town({ pins: [{ id: "p", kind: "temple", x: 1, y: 2 }] })],
  ])("changes with %s (bug: an old painting is kept over a different map)", (_what, other) => {
    expect(planKey(other, lettering)).not.toBe(planKey(town(), lettering));
  });

  it("reads a land alike: not the year or a pin's place, but the zoning and a held border (bug: a land's painting judged as a town's)", () => {
    const linked = { id: "p", kind: "city", x: 1, y: 2, locationId: "loc-a" };
    const base = land({ pins: [linked] });
    const of = (recipe: MapRecipe) => planKey(recipe, lettering);
    expect(planKey(land({ pins: [{ ...linked, locationId: "loc-b" }], growth: 0.2 }, { printed: ["Vale"] }), lettering)).toBe(of(base));
    expect(of(land({ pins: [linked] }, { zoning: "lines" }))).not.toBe(of(base));
    expect(of(land({ pins: [linked], holds: [{ id: "h", ring: [[0, 0], [9, 0], [9, 9]] }] }))).not.toBe(of(base));
  });

  it("does not depend on the order a row gives its keys in (bug: every reopened painting reads as older)", () => {
    const recipe = town({ strokes: [stroke] });
    const shuffled = JSON.parse(JSON.stringify(recipe, (_k, v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v,
    )) as MapRecipe;
    expect(planKey(shuffled, lettering)).toBe(planKey(recipe, lettering));
    expect(planKey(recipe, lettering)).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("a painted recipe", () => {
  it.each([
    ["town", town()],
    ["land", land()],
  ])("keeps the painting of a %s through a reopen, a new file and an import (bug: the painting is forgotten)", (_maker, recipe) => {
    const stored = stampRecipe(painted(recipe), "https://x/a.webp", view);
    expect(parseMapRecipe(stored)?.painted).toEqual(painted(recipe).painted);
    expect((importableRecipe(stored, () => null) as MapRecipe).painted).toEqual(painted(recipe).painted);
  });

  it.each([{ plan: "x".repeat(33), look: "painted" }, { plan: "abc" }, { look: "painted" }, "painted"])(
    "drops a painting that is not whole: %j (bug: a hand-edited file is read as painted)",
    (held) => {
      expect(parseMapRecipe({ maker: "town", town: { seed: 1 }, painted: held })?.painted).toBeUndefined();
    },
  );
});

describe("paintingState", () => {
  const made = painted(town());
  const stored = stampRecipe({ ...made, printed: ["Fish Street", "The Well"] }, "https://x/a.webp", view);

  it("says none, current or older than the plan (bug: the out-of-date line shows on the wrong maps)", () => {
    expect(paintingState(row(null))).toBe("none");
    expect(paintingState(row(town()))).toBe("none");
    expect(paintingState(row(stored))).toBe("current");
    expect(paintingState(row({ ...made, culture: "elven" }))).toBe("stale");
  });

  it.each([
    ["the place was renamed", row(stored, "Oakford")],
    ["the units changed", row(stored, "Ashby", { unit: "km", distance: 1, a: { x: 0, y: 0 }, b: { x: 1, y: 0 } })],
  ])("is older when %s (bug: a wrong title or scale bar on a painting called current)", (_what, of) => {
    expect(paintingState(of)).toBe("stale");
  });

  it("is older when a place beneath is now called by a name on the picture (bug: a hidden place stays lettered, unsaid)", () => {
    expect(paintingState(row(stored), ["Some Inn"])).toBe("current");
    expect(paintingState(row(stored), [" the well "])).toBe("stale");
  });
});

describe("sameView", () => {
  it.each([{ cx: 1 }, { cy: 1 }, { width: 901 }])("sees a frame moved by %j (bug: pins kept on a painting they no longer sit on)", (by) => {
    expect(sameView(view, { ...view })).toBe(true);
    expect(sameView(view, { ...view, ...by })).toBe(false);
  });
});
