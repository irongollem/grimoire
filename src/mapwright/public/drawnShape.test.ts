/*
 * What a recipe keeps of the DM's hand-drawn roads, walls, bridges and districts (#1456): each is bounded like a
 * stroke or a lock, and one that is not whole is dropped, never repaired, so the generator only meets sound ones.
 */
import { describe, expect, it } from "vitest";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";

const road = { id: "r", class: "lane", points: [[0, 0], [40, 10]] };
const wall = { id: "w", kind: "stone", closed: true, points: [[0, 0], [60, 0], [60, 60]] };
const bridge = { id: "b", from: [0, 0], to: [30, 0] };
const district = { id: "d", name: "Weaver's Row", ring: [[0, 0], [50, 0], [50, 50]] };

const parsed = (drawn: unknown) =>
  parsePlaceRecipe({
    maker: "town",
    hand: "quill",
    paint: "flat",
    town: { seed: 7, ...(drawn === undefined ? {} : { drawn }) },
  })!.town;
const kept = (drawn: object) => parsed({ roads: [], walls: [], bridges: [], districts: [], ...drawn }).drawn;
const line = (n: number, id = "r") => ({ ...road, id, points: Array.from({ length: n }, (_, i) => [i, i % 2]) });

describe("a recipe's hand-drawn features", () => {
  it("round trips one of each as written", () => {
    // Bug: a kind or a field the parser does not know, so a drawn feature vanishes on reload.
    const all = { roads: [road], walls: [wall], bridges: [bridge], districts: [district] };
    expect(parsed(all).drawn).toEqual(all);
  });

  it("has no `drawn` when none was drawn, so a recipe without them reads as it did", () => {
    // Bug: an empty `drawn` written on every recipe, changing what is stored and compared for towns without them.
    expect(parsed(undefined).drawn).toBeUndefined();
    expect(parsed({}).drawn).toBeUndefined();
    expect(kept({})).toBeUndefined();
    expect(kept({ roads: [{ ...road, class: "motorway" }] })).toBeUndefined();
  });

  it.each([
    ["a road class that does not exist", { roads: [{ ...road, class: "motorway" }] }],
    ["a road of one point", { roads: [{ ...road, points: [[0, 0]] }] }],
    ["a road that never leaves one spot", { roads: [{ ...road, points: [[3, 3], [3, 3]] }] }],
    ["a road with a point out of the world", { roads: [{ ...road, points: [[0, 0], [1e9, 0]] }] }],
    ["a road with a point that is not a number", { roads: [{ ...road, points: [[0, 0], [1, "2"]] }] }],
    ["a road with no id", { roads: [{ ...road, id: undefined }] }],
    ["a wall kind that does not exist", { walls: [{ ...wall, kind: "moat" }] }],
    ["a closed wall of two points", { walls: [{ ...wall, points: [[0, 0], [5, 0]] }] }],
    ["a wall whose `closed` is not a boolean", { walls: [{ ...wall, closed: "yes" }] }],
    ["a bridge whose ends are one spot", { bridges: [{ ...bridge, to: [0, 0] }] }],
    ["a bridge over 400 m long", { bridges: [{ ...bridge, to: [401, 0] }] }],
    ["a bridge with one end missing", { bridges: [{ ...bridge, to: undefined }] }],
    ["a district of two points", { districts: [{ ...district, ring: [[0, 0], [5, 0]] }] }],
    ["a district with no name", { districts: [{ ...district, name: "   " }] }],
    ["a district whose name is a number", { districts: [{ ...district, name: 4 }] }],
    ["a district named past 200 characters", { districts: [{ ...district, name: "x".repeat(201) }] }],
  ])("drops %s whole (bug: a half-sound feature reaches the generator)", (_name, drawn) => {
    expect(kept(drawn)).toBeUndefined();
  });

  it("keeps an open wall of two points and a closed one of three, and drops the rest of that kind alone", () => {
    // Bug: one bad feature taking the sound ones beside it down, or an open wall demanding a ring's three points.
    const open = { ...wall, id: "open", closed: false, points: [[0, 0], [90, 0]] };
    expect(kept({ walls: [open, { ...wall, id: "bad", kind: "moat" }, wall] })?.walls).toEqual([open, wall]);
  });

  it("drops a second feature of the same kind and id, keeping the first", () => {
    // Bug: two roads with one id, so a name or a lock of one is applied to both.
    const second = { ...road, points: [[5, 5], [9, 9]] };
    expect(kept({ roads: [road, second] })?.roads).toEqual([road]);
  });

  it("keeps a road of 500 points and drops one of 501", () => {
    // Bug: one huge polyline reaches the router, which makes a segment for each.
    expect(kept({ roads: [line(500)] })?.roads).toHaveLength(1);
    expect(kept({ roads: [line(501)] })).toBeUndefined();
  });

  it("keeps 64 roads, 16 walls, 32 bridges and 64 districts, and drops the next of each", () => {
    // Bug: a count nobody bounds, so a pasted recipe holds ten thousand roads.
    const roads = Array.from({ length: 65 }, (_, i) => ({ ...road, id: `r${i}` }));
    const walls = Array.from({ length: 17 }, (_, i) => ({ ...wall, id: `w${i}` }));
    const bridges = Array.from({ length: 33 }, (_, i) => ({ ...bridge, id: `b${i}` }));
    const districts = Array.from({ length: 65 }, (_, i) => ({ ...district, id: `d${i}` }));
    const drawn = kept({ roads, walls, bridges, districts });
    expect([drawn?.roads.length, drawn?.walls.length, drawn?.bridges.length, drawn?.districts.length]).toEqual([64, 16, 32, 64]);
  });

  it("keeps features in order until their points together reach 4000", () => {
    // Bug: the budget counted per feature only, so 64 roads of 500 points are stored.
    const roads = Array.from({ length: 10 }, (_, i) => line(500, `r${i}`));
    expect(kept({ roads })?.roads.map((r) => r.id)).toEqual(roads.slice(0, 8).map((r) => r.id));
  });

  it("trims a district's name", () => {
    // Bug: a name of spaces round a word shown as written, so the ward name rules compare a different string.
    expect(kept({ districts: [{ ...district, name: "  Weaver's Row " }] })?.districts[0].name).toBe("Weaver's Row");
  });

  it("is not changed by a recipe that has none when it is copied through the parser twice", () => {
    // Bug: the parser adding a field on the way out, so a stored recipe compares unequal to itself.
    const once = parsed({ roads: [road] });
    expect(parsePlaceRecipe({ maker: "town", hand: "quill", paint: "flat", town: once })!.town).toEqual(once);
  });
});
