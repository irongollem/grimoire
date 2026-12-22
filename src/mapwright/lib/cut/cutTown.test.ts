import { describe, expect, it } from "vitest";
import { cutTown } from "@/mapwright/lib/cut/cutTown";
import { frameOrigin, METRES_PER_SQUARE, type CutFrame } from "@/mapwright/lib/cut/frame";
import type { SiteCut } from "@/cartographer/public/lib/siteCut.types";
import { houseState, gapSkips } from "@/mapwright/lib/ink/declineBuildings";
import { cornered } from "@/mapwright/lib/ink/inkGeometry";
import { TEST_SEED, testTown } from "@/mapwright/lib/ink/testTown";
import { ROAD_WIDTHS, type TownModel, type TownRecipe, type Wall } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const SIDE = METRES_PER_SQUARE;
const frameAt = (x0: number, y0: number, squares = 12): CutFrame => ({ cx: x0 + (squares * SIDE) / 2, cy: y0 + (squares * SIDE) / 2, squares });
const around = (cx: number, cy: number, squares = 80): CutFrame => ({ cx, cy, squares });
const cut = (model: TownModel, frame: CutFrame, t = 1, cornerJitter = 0, pins: TownRecipe["pins"] = []) =>
  cutTown(model, t, frame, { seed: TEST_SEED, cornerJitter, pins });
/** Metres as cells of a frame whose top-left corner is at (x0, y0). */
const cells = (points: readonly (readonly [number, number])[], x0: number, y0: number) => points.map(([x, y]) => [(x - x0) / SIDE, (y - y0) / SIDE]);
const expectPoints = (actual: readonly (readonly number[])[], expected: readonly (readonly number[])[]) => {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((point, i) => {
    expect(point[0]).toBeCloseTo(expected[i][0], 6);
    expect(point[1]).toBeCloseTo(expected[i][1], 6);
  });
};

const house1 = testTown().buildings[0].parts[0].ring;

describe("cutTown", () => {
  it("counts in 5 ft cells from the frame's top-left corner (bug: metres handed on as cells, or the frame's centre as the origin)", () => {
    const { cut: made } = cut(testTown(), frameAt(-54, -17));
    expect(made.size).toBe(12);
    const ring = made.buildings[0].rings[0];
    expectPoints([ring[0], ring[1]], [[0, 0], [12 / SIDE, 0]]);
  });

  it("leaves out what is not yet built (bug: the whole history cut, not the town on screen)", () => {
    const rings = (t: number) => cut(testTown(), around(10, 0), t).cut.buildings.filter((b) => b.name === "House").flatMap((b) => b.rings).length;
    // Houses born 0.05 and 0.1; then six houses, and the sixth's wing at 0.4.
    expect([rings(0.1), rings(0.3), rings(0.45)]).toEqual([2, 6, 8]);
  });

  it("puts a door at the middle of the lot's frontage (bug: a door on the wall away from the street)", () => {
    const { cut: made } = cut(testTown(), frameAt(-54, -17));
    expectPoints([made.buildings[0].door!], cells([[-48, -4]], -54, -17));
  });

  it("gives outlines the drawing's own corners (bug: ruled corners, or another seed's)", () => {
    const { cut: made } = cut(testTown(), frameAt(-54, -17), 1, 0.55);
    const drawn = cells(cornered(house1, 0.55, TEST_SEED), -54, -17);
    expectPoints(made.buildings[0].rings[0], drawn);
    expect(drawn).not.toEqual(cells(house1, -54, -17));
  });

  it("letters landmarks only, and not one that is a place (bug: street and square names on the map, or an unrevealed place named)", () => {
    const base = testTown();
    const model: TownModel = { ...base, landmarks: [{ ...base.landmarks[0], pin: "p" }] };
    const pin = (locationId?: string): TownRecipe["pins"] => [{ id: "p", kind: "temple", x: 46, y: -36, locationId }];
    const labels = (pins: TownRecipe["pins"]) => cut(model, around(15, -17), 1, 0, pins).cut.labels.map((l) => l.text);
    expect(labels(pin())).toEqual(["Temple of the Ford"]);
    expect(labels(pin("place-1"))).toEqual([]);
  });

  it("names a cut after the landmark it stands in, then the nearest street, then the rest (bug: a cut of the temple called High Street)", () => {
    expect(cut(testTown(), around(46, -36, 60)).anchors).toEqual(["Temple of the Ford", "High Street", "Corn Market"]);
    expect(cut(testTown(), around(0, 20, 40)).anchors[0]).toBe("High Street");
  });

  const walled = (run: Point[]): TownModel => {
    const base = testTown();
    return { ...base, walls: [{ ...base.walls[0], runs: [run], gates: [{ at: [-120, 0], angle: 0, road: "r-high", pin: null }], towers: [] }] };
  };

  it("breaks a town wall at its gate with an arch as wide as the road (bug: a wall straight across the street)", () => {
    const { cut: made } = cut(walled([[-120, -10], [-120, 10]]), around(-120, 0, 24));
    expect(made.lines.map((l) => l.type)).toEqual(["wall", "arch", "wall"]);
    const [from, to] = made.lines[1].points;
    expect(Math.abs(to[1] - from[1]) * SIDE).toBeCloseTo(ROAD_WIDTHS[2], 6);
  });

  it("opens a gate on a ring's seam from both sides (bug: half a gate walled up)", () => {
    const ring: Point[] = [[-120, 0], [-120, -10], [-110, -10], [-110, 10], [-120, 10], [-120, 0]];
    const arches = cut(walled(ring), around(-115, 0, 24)).cut.lines.filter((l) => l.type === "arch");
    expect(arches).toHaveLength(2);
    const open = arches.reduce((sum, l) => sum + Math.abs(l.points[l.points.length - 1][1] - l.points[0][1]) * SIDE, 0);
    expect(open).toBeCloseTo(ROAD_WIDTHS[2], 6);
  });

  it("opens a landmark's walled ward by an arch on the side nearest the road (bug: a keep with no way in)", () => {
    const base = testTown();
    const ring: Point[] = [[30, -40], [50, -40], [50, -20], [30, -20]];
    const keep = {
      ...base.landmarks[0],
      kind: "keep" as const,
      at: [40, -30] as Point,
      stages: [{ born: 0, form: "keep", parts: [], enclosure: { kind: "curtain" as const, ring, towers: [] } }],
    };
    // The one road runs along y = 0, south of the ward, so the gate is in the middle of that side.
    const model: TownModel = { ...base, landmarks: [keep], walls: [], roads: [base.roads[0]] };
    const arches = cut(model, frameAt(30, -40, 24)).cut.lines.filter((l) => l.type === "arch");
    expect(arches).toHaveLength(1);
    const points = arches[0].points;
    expectPoints([points[0], points[points.length - 1]], cells([[40 + SIDE, -20], [40 - SIDE, -20]], 30, -40));
  });

  it("lets a street's width wander within 12% (bug: ruled edges, or a road twice as wide)", () => {
    const { cut: made } = cut(testTown(), around(0, 0));
    const widths = made.surfaces.find((s) => s.name === "Streets")!.strokes.flatMap((s) => s.widths.map((w) => w * SIDE));
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(ROAD_WIDTHS[2] * 0.88);
    expect(Math.max(...widths)).toBeLessThanOrEqual(ROAD_WIDTHS[2] * 1.12);
    expect(new Set(widths.map((w) => w.toFixed(3))).size).toBeGreaterThan(5);
  });

  it("lays a bridge over the water and nothing over a ford (bug: the lane drowned under the river)", () => {
    const bridges = (t: number) => cut(testTown(), around(0, 95, 24), t).cut.surfaces.filter((s) => s.name === "Bridges");
    expect(bridges(0.2)).toEqual([]);
    expect(bridges(1).map((s) => [s.kind, s.strokes.length > 0])).toEqual([["street", true]]);
  });

  it("does not repeat a water ring's first point (bug: an edge of no length reaches the builder)", () => {
    const ring = cut(testTown(), around(0, 95)).cut.surfaces.find((s) => s.kind === "water")!.rings[0];
    expect(ring[ring.length - 1]).not.toEqual(ring[0]);
  });
});

describe("cutTown of a fallen town", () => {
  const town = testTown();
  const whole = around(10, 0);
  const of = (decline: "ruined" | "abandoned") =>
    cutTown(town, 1, whole, { seed: TEST_SEED, cornerJitter: 0, pins: [], decline }).cut;
  const timber = (made: SiteCut) => made.lines.filter((l) => l.material === "timber" && l.type === "wall");
  const shells = (decline: "ruined" | "abandoned") => town.buildings.filter((house) => houseState(decline, house.id) === "shell");

  it.each(["ruined", "abandoned"] as const)("cuts no floor and no door for a house that is a shell on the %s drawing (bug: a fallen town cut intact)", (decline) => {
    const fallen = shells(decline);
    expect(fallen.length).toBeGreaterThan(0);
    const houses = of(decline).buildings.filter((b) => !b.ruined && (b.name === "House" || b.name === "Farmhouse"));
    expect(houses).toHaveLength(town.buildings.length - fallen.length);
  });

  it("offers a shell with walls on the cut as a ruin, with no door (bug: a ruin that can be no room)", () => {
    const wide = cutTown(town, 1, around(0, 0, 400), { seed: TEST_SEED, cornerJitter: 0, pins: [], decline: "abandoned" }).cut;
    const fallen = wide.buildings.filter((b) => b.ruined && b.name === "House");
    expect(fallen.map((b) => b.id).sort()).toEqual(shells("abandoned").map((house) => house.id).sort());
    expect(fallen.every((b) => b.door === null)).toBe(true);
  });

  it("leaves out a ruin none of whose walls is on the square (bug: a room for something the cut does not show)", () => {
    const house = town.buildings[0];
    const id = Array.from({ length: 200 }, (_, n) => `h${n}`).find((name) => houseState("ruined", name) === "shell")!;
    // Far wider than the frame below, which therefore sits on its floor and shows no wall of it.
    const huge: [number, number][] = [[-400, -400], [400, -400], [400, 400], [-400, 400]];
    const alone = { ...town, buildings: [{ ...house, id, born: 0, parts: [{ ...house.parts[0], ring: huge }] }], landmarks: [], walls: [] };
    const options = { seed: TEST_SEED, cornerJitter: 0, pins: [], decline: "ruined" as const };
    expect(cutTown(alone, 1, around(0, 0), options).cut.buildings).toEqual([]);
  });

  it("marks a landmark as one and a house as none (bug: named buildings buried among the houses)", () => {
    const { buildings } = cutTown(town, 1, whole, { seed: TEST_SEED, cornerJitter: 0, pins: [] }).cut;
    expect(town.landmarks.length).toBeGreaterThan(0);
    expect(buildings.filter((b) => b.landmark).length).toBeGreaterThan(0);
    expect(buildings.filter((b) => b.landmark && town.buildings.some((house) => house.id === b.id))).toEqual([]);
  });

  it("opens a shell that lost no edge at its door (bug: a sealed room with no way in)", () => {
    const house = town.buildings[0];
    const ring = house.parts[0].ring;
    const id = Array.from({ length: 200 }, (_, n) => `h${n}`).find((name) => houseState("ruined", name) === "shell" && !gapSkips("ruined", name, ring.length))!;
    const alone = { ...town, buildings: [{ ...house, id, born: 0, parts: [house.parts[0]] }], landmarks: [], walls: [] };
    const walls = timber(cutTown(alone, 1, whole, { seed: TEST_SEED, cornerJitter: 0, pins: [], decline: "ruined" }).cut);
    expect(walls).toHaveLength(ring.length - 1);
    // The edge left out is the one on the street: no wall has its middle at the lot's frontage side.
    const front = town.lots.find((lot) => lot.id === house.lot)!.frontage;
    const door = cells([[(front[0][0] + front[1][0]) / 2, (front[0][1] + front[1][1]) / 2]], frameOrigin(whole)[0], frameOrigin(whole)[1])[0];
    const away = (a: readonly number[], b: readonly number[]) => Math.hypot((a[0] + b[0]) / 2 - door[0], (a[1] + b[1]) / 2 - door[1]);
    const all = cells(ring, frameOrigin(whole)[0], frameOrigin(whole)[1]);
    const nearest = Math.min(...all.map((from, k) => away(from, all[(k + 1) % all.length])));
    expect(Math.min(...walls.map((wall) => away(wall.points[0], wall.points[1])))).toBeGreaterThan(nearest + 1e-6);
  });

  it("breaks the town wall where the drawing breaks it (bug: a ruin behind an unbroken wall)", () => {
    const long: Wall = { id: "w", ring: 0, born: 0, kind: "stone", gates: [], towers: [], runs: [[[-40, 30], [40, 30]]] };
    const length = (decline: "none" | "abandoned") =>
      cutTown({ ...town, buildings: [], landmarks: [], walls: [long] }, 1, whole, { seed: TEST_SEED, cornerJitter: 0, pins: [], decline })
        .cut.lines.reduce((sum, l) => sum + l.points.slice(1).reduce((s, p, k) => s + Math.hypot(p[0] - l.points[k][0], p[1] - l.points[k][1]), 0), 0);
    expect(length("none")).toBeCloseTo(80 / SIDE, 6);
    expect(length("abandoned")).toBeLessThan(length("none") - 1);
  });
});

describe("cutTown of a burned or flooded quarter", () => {
  const town = testTown();
  const whole = around(10, 0);
  const options = { seed: TEST_SEED, cornerJitter: 0, pins: [] };
  const plain = cutTown(town, 1, whole, options).cut;
  const house = plain.buildings.find((b) => b.name === "House" && b.rings[0].every(([x, y]) => x > 0 && y > 0 && x < 80 && y < 80))!;
  const [ox, oy] = frameOrigin(whole);
  const metres = ([x, y]: readonly number[]): [number, number] => [ox + x * SIDE, oy + y * SIDE];
  const middle = (ring: readonly number[][]): [number, number] =>
    metres([ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length]);
  const scar = (kind: "burned" | "flooded", at: [number, number], radius: number) => [{ id: "s", kind, radius, paths: [[at]] }];

  it("cuts a painted burn's house as walls with no floor or door, with no decline (bug: a burned house cut whole)", () => {
    const made = cutTown(town, 1, whole, { ...options, scars: scar("burned", middle(house.rings[0]), 60) }).cut;
    const after = made.buildings.find((b) => b.id === house.id)!;
    expect([after.ruined, after.door]).toEqual([true, null]);
  });

  it("lays painted floodwater where it was painted and no street over it (bug: a dry street through the flood)", () => {
    const street = plain.surfaces.find((s) => s.name === "Streets")!.strokes[0].points[1];
    const at = metres(street);
    const made = cutTown(town, 1, whole, { ...options, scars: scar("flooded", at, 20) }).cut;
    expect(made.surfaces.find((s) => s.name === "Floodwater")?.kind).toBe("water");
    const near = (points: readonly number[][]) => points.some((p) => Math.hypot(metres(p)[0] - at[0], metres(p)[1] - at[1]) < 18);
    const roads = made.surfaces.filter((s) => s.name === "Streets" || s.name === "Lanes").flatMap((s) => s.strokes);
    expect(roads.filter((s) => near(s.points))).toEqual([]);
  });

  it("leaves the floodwater to the painted circle (bug: water over ground the DM did not paint)", () => {
    const at: [number, number] = [10, 0];
    const water = cutTown(town, 1, whole, { ...options, scars: scar("flooded", at, 30) }).cut.surfaces.find((s) => s.name === "Floodwater")!;
    const far = water.strokes.flatMap((s) => s.points).map((p) => Math.hypot(metres(p)[0] - at[0], metres(p)[1] - at[1]));
    expect(Math.max(...far)).toBeLessThan(33);
    expect(Math.max(...far)).toBeGreaterThan(24);
  });

  it("leaves out the trees a fire took (bug: green trees standing in the burn)", () => {
    const wooded = around(150, -108, 40);
    const before = cutTown(town, 1, wooded, options).cut.trees;
    const [left, top] = frameOrigin(wooded);
    const at: [number, number] = [left + before[0].at[0] * SIDE, top + before[0].at[1] * SIDE];
    expect(before.length).toBeGreaterThan(0);
    expect(cutTown(town, 1, wooded, { ...options, scars: scar("burned", at, 60) }).cut.trees).toEqual([]);
  });

  it("is today's cut with nothing painted and no cause (bug: the harm path changing every cut)", () => {
    expect(cutTown(town, 1, whole, { ...options, scars: [] }).cut).toEqual(plain);
  });
});
