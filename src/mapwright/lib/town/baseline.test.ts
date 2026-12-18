import { describe, expect, it } from "vitest";
import { baselineRecipe, plainClock, reachOf, weaveHouses, weaveRoads, type Link } from "@/mapwright/lib/town/baseline";
import { rankClock } from "@/mapwright/lib/town/clock";
import type { RawBuilding, RawLot, RawRoad } from "@/mapwright/lib/town/stageTypes";
import type { TownRecipe } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** A stroke the town reads (the land's own kinds are not part of a town recipe). */
type Painted = TownRecipe["strokes"][number];

const recipe = (strokes: Painted[]): TownRecipe => ({
  seed: 1,
  strokes,
  pins: [],
  population: 2600,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [],
});

const pond: Painted = { id: "p", kind: "water", radius: 20, paths: [[[0, 0], [10, 0]]] };
/** The paint reaches 20 + the seam from (0,0) to (10,0). */
const near = reachOf(recipe([pond]));

const road = (id: string, xs: number[], raw = xs.map(() => 0.5)): RawRoad => ({
  id,
  way: id,
  kind: "street",
  points: xs.map((x): Point => [x, 0]),
  raw,
  stem: null,
});
const straight: Link = () => [];

describe("the reach", () => {
  it("is the stroke and a seam, and a cliff's long tail", () => {
    expect(near([100, 0])).toBe(true);
    expect(near([200, 0])).toBe(false);
    const cliff: Painted = { id: "c", kind: "cliff", radius: 20, paths: [[[0, 0], [10, 0]]] };
    // Bug: a cliff's high ground reaching 3 radii, but the town changed only in its stroke's own.
    expect(reachOf(recipe([cliff]))([150, 0])).toBe(true);
  });

  it("has no baseline when nothing stays put, and keeps a main river in it", () => {
    // Bug: a brushed main river, which moves the town's centre, treated as local paint: the town would be woven from two towns.
    const main: Painted = { id: "r", kind: "river", radius: 12, paths: [[[-500, 0], [500, 0]]] };
    const brook: Painted = { id: "b", kind: "river", radius: 2, paths: [[[-500, 300], [500, 300]]] };
    expect(baselineRecipe(recipe([main]))).toBeNull();
    expect(baselineRecipe(recipe([main, pond]))?.strokes.map((s) => s.id)).toEqual(["r"]);
    expect(baselineRecipe(recipe([brook]))?.strokes).toEqual([]);
  });
});

describe("a road on the baseline and on the painted ground", () => {
  it("is the baseline's when they part company far from the paint", () => {
    // Bug: a ripple of the street growth a kilometre off redrawing a road the brush never touched.
    const plain = road("a", [400, 420, 440, 460]);
    const painted = road("a", [400, 420, 445, 470]);
    expect(weaveRoads([plain], [painted], near, straight)).toEqual([plain]);
  });

  it("is the baseline's when it is only far parts that differ although the road passes the paint", () => {
    // Bug: a road that runs through the reach the same on both grounds, redrawn because its far end rippled.
    const plain = road("a", [300, 260, 100, 0, -100, -260, -300]);
    const painted = road("a", [300, 250, 100, 0, -100, -250, -300]);
    expect(weaveRoads([plain], [painted], near, straight)).toEqual([plain]);
  });

  it("does not take a road into the paint that the baseline kept clear of it", () => {
    // Bug: the painted run's road wandering into the reach, and the baseline's far road cut by a slice with no start.
    const plain = road("a", [400, 440, 480]);
    const painted = road("a", [400, 100, 0]);
    expect(weaveRoads([plain], [painted], near, straight)).toEqual([plain]);
  });

  it("uses only the first stretch of the painted run's road inside the reach", () => {
    // Bug: two separate stretches of a road, with a gap between, drawn as one.
    const plain = road("a", [300, 260, 100, 0, -100, -260]);
    const painted = road("a", [300, 90, 300, 0, -100, -260]);
    expect(weaveRoads([plain], [painted], near, straight)[0].points.map(([x]) => x)).toEqual([300, 260, 90, -260]);
  });

  it("does not reroute a step the baseline took across ground the link would refuse", () => {
    // Bug: a road that fords a stream or takes a stair, sent round by a detour when the paint was only beside it.
    const plain = road("a", [300, 260, 100, 0, -100, -260]);
    const painted = road("a", [300, 260, 100, 0, -100, -250]);
    expect(weaveRoads([plain], [painted], near, () => null)).toEqual([plain]);
  });

  it("goes the painted way where the paint is, and on as the baseline past it", () => {
    // The street runs through the pond in the baseline and stops at its shore on the painted ground.
    const plain = road("a", [300, 260, 220, 180, 100, 0, -100, -180, -220]);
    const painted = road("a", [300, 260, 220, 180, 90]);
    const [woven] = weaveRoads([plain], [painted], near, straight);
    expect(woven.points.map(([x]) => x)).toEqual([300, 260, 220, 180, 90, -180, -220]);
  });

  it("goes round the paint by the way the link gives, and stops where there is none", () => {
    const plain = road("a", [300, 260, 220, 180, 100, 0, -100, -180, -220]);
    const painted = road("a", [300, 260, 220, 180, 90]);
    const round: Link = () => [[0, 60]];
    expect(weaveRoads([plain], [painted], near, round)[0].points).toContainEqual([0, 60]);
    // Bug: a road drawn straight across a lake because the way round was not asked for, or one carried on past a
    // gap it could not cross.
    const refuse: Link = (_from, to) => (to[0] === 90 ? null : []);
    expect(weaveRoads([plain], [painted], near, refuse)[0].points.map(([x]) => x)).toEqual([300, 260, 220, 180]);
  });

  it("is on the map from the same moment when its early end is cut off", () => {
    // Bug: a road whose first houses stood where the pond is, dated later by the cut, so the rest of it came and went with the population differently from the baseline.
    const plain = road("a", [0, 30, 60, 90, 300, 330, 360], [0.1, 0.1, 0.1, 0.2, 0.4, 0.5, 0.6]);
    const [woven] = weaveRoads([plain], [], near, straight);
    expect(woven.points.map(([x]) => x)).toEqual([300, 330, 360]);
    expect(woven.raw[0]).toBe(0.1);
  });

  it("keeps only the painted run's own new roads inside the reach", () => {
    const fresh = road("b", [40, 80, 120, 300, 340]);
    expect(weaveRoads([], [fresh], near, straight)[0].points.map(([x]) => x)).toEqual([40, 80, 120]);
  });

  it("pairs the k-th road of an id with the k-th on the other ground", () => {
    // Bug: two streets leaving one point under one id, both woven with the last of the painted pair.
    const one = road("a", [300, 260, 220, 180, 100, 0, -100]);
    const cut = road("a", [300, 260, 220, 180, 100]);
    const two = road("a", [500, 520, 540]);
    expect(weaveRoads([one, two], [cut, two], near, straight).map((r) => r.points.length)).toEqual([5, 3]);
  });
});

describe("the houses and the clock of a woven town", () => {
  const house = (id: string, x: number, raw: number): RawBuilding =>
    ({ id, lot: `l${id}`, born: raw, parts: [{ ring: [[x, 0], [x + 5, 0], [x + 5, 5], [x, 5]], born: raw }] }) as unknown as RawBuilding;
  const lot = (id: string): RawLot => ({ id: `l${id}` }) as unknown as RawLot;

  it("takes the baseline's houses clear of the paint and the painted run's inside it", () => {
    const plain = { buildings: [house("far", 600, 0.2), house("near", 20, 0.3)], lots: [lot("far"), lot("near")] };
    const painted = { buildings: [house("far2", 610, 0.2), house("near2", 30, 0.35)], lots: [lot("far2"), lot("near2")] };
    const woven = weaveHouses(plain, painted, near);
    expect(woven.buildings.map((b) => b.id).sort()).toEqual(["far", "near2"]);
    expect(woven.lots.map((l) => l.id).sort()).toEqual(["lfar", "lnear2"]);
  });

  it("dates the baseline's houses as the baseline did, whatever the painted ones are", () => {
    // Bug: one house gained near the paint re-dating every house after it by one rank.
    const plain = rankClock(Array.from({ length: 100 }, (_, i) => ({ id: `h${i}`, raw: (i + 1) / 100 })));
    // The painted run's house stands where the baseline's h10 did, under the same id, and is dated by where it stands.
    const clock = plainClock(plain, [house("h5", 600, 0.06), house("h10", 20, 0.6)], new Set(["h10"]));
    expect(clock.bornOf.get("h5")).toBe(plain.bornOf.get("h5"));
    expect(clock.bornOf.get("h10")).toBe(plain.toBorn(0.6));
    expect(plain.toBorn(0.6)).not.toBe(plain.bornOf.get("h10"));
  });
});
