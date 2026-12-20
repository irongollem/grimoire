import { describe, expect, it, vi } from "vitest";
import { landHandoff } from "@/mapwright/lib/land/handoff";
import type { LandModel, LandRiver, LandRoad } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

// The handoff reads the land as it is drawn. These lines and grids are made by hand to be exactly where they say, so
// the shaping (tested on real lands in regionShape.deep.test.ts) is left out.
vi.mock("@/mapwright/lib/land/regionShape", () => ({ regionModel: (model: LandModel) => model }));
vi.mock("@/mapwright/lib/land/drawnGrid", () => ({ drawnGrid: (model: LandModel) => model.grid }));

const STEP = 2048;
const SIDE = 41;

/** A flat green land of 80 km, sea where `sea` says so; only what the handoff reads. */
function land({ rivers = [], roads = [], sea = () => false, settlements = [] }: Partial<Pick<LandModel, "rivers" | "roads" | "settlements">> & { sea?: (x: number, y: number) => boolean }): LandModel {
  const height = new Float32Array(SIDE * SIDE);
  for (let r = 0; r < SIDE; r++) for (let c = 0; c < SIDE; c++) height[r * SIDE + c] = sea((c - 20) * STEP, (r - 20) * STEP) ? -20 : 40;
  const fill = (v: number) => new Float32Array(SIDE * SIDE).fill(v);
  const grid = { lod: 11, step: STEP, ix0: -20, iy0: -20, cols: SIDE, rows: SIDE, height, ridge: fill(0), warmth: fill(0.5), wetness: fill(0.5) };
  return { grid, rivers, roads, settlements, lakes: [] } as unknown as LandModel;
}

const river = (id: string, points: Point[], extra: Partial<LandRiver> = {}): LandRiver => ({ id, points, flow: points.map(() => 400), brook: false, sea: true, ...extra });
const road = (id: string, points: Point[], extra: Partial<LandRoad> = {}): LandRoad => ({ id, points, cls: 1, born: 0, since: points.map(() => 0), from: "a", to: "b", ...extra });
const spot = { at: [0, 0] as Point, name: "Oakmere" };
/** Degrees, 0 east, y south. */
const degrees = (p: Point) => Math.round((Math.atan2(p[1], p[0]) * 180) / Math.PI);

describe("the handoff", () => {
  it("brings the river in from where it comes and out where it goes", () => {
    // Bug: enter and leave swapped, or bearings read the wrong way round: from the north, away to the east.
    const handoff = landHandoff(land({ rivers: [river("w", [[0, -20_000], [0, -500], [500, 0], [20_000, 0]], { name: "Wend" })] }), spot, 1);
    const [crossing] = handoff!.site.rivers!;
    expect(degrees(crossing.enter)).toBeCloseTo(-90, -1);
    expect(degrees(crossing.leave)).toBeCloseTo(0, -1);
    expect(crossing.name).toBe("River Wend");
  });

  it("passes the town on the side the river lies", () => {
    // Bug: the via point mirrored, so a town on the south bank is drawn on the north.
    const handoff = landHandoff(land({ rivers: [river("w", [[-20_000, -900], [20_000, -900]])] }), spot, 1);
    expect(handoff!.site.rivers![0].via![1]).toBeLessThan(0);
  });

  it("says there is no river where none runs by, and ignores brooks", () => {
    // Bug: a distant river or a brook drawn through the town.
    const far = river("f", [[-20_000, 9000], [20_000, 9000]]);
    const brook = river("b", [[-20_000, 0], [20_000, 0]], { brook: true });
    expect(landHandoff(land({ rivers: [far, brook] }), spot, 1)!.site.rivers).toEqual([]);
  });

  it("takes the roads built by the year shown, one bearing each, the highway first as High", () => {
    // Bug: roads of the future come in; two roads on one line give two gates.
    const west = road("w", [[0, 0], [-20_000, 0]]);
    const twin = road("t", [[0, 0], [-20_000, 500]]);
    const south = road("s", [[0, 0], [0, 20_000]], { cls: 2 });
    const later = road("l", [[0, 0], [20_000, 0]], { born: 0.9 });
    const roads = landHandoff(land({ roads: [west, twin, south, later] }), spot, 0.5)!.site.roads!;
    expect(roads.map((r) => [Math.round(degrees([Math.cos(r.bearing), Math.sin(r.bearing)]) / 10) * 10, r.name])).toEqual([
      [90, "High"],
      [180, undefined],
    ]);
  });

  it("puts the sea on the side it lies on, and nowhere for an inland spot", () => {
    // Bug: the shore on the far side of the town, or a sea for every town.
    const coast = landHandoff(land({ sea: (x) => x > 1500 }), spot, 1)!.land.sea!;
    expect(Math.round((coast.bearing! * 180) / Math.PI)).toBeCloseTo(0, -1);
    expect(landHandoff(land({}), spot, 1)!.land.sea).toBeUndefined();
  });

  it("finds an unpinned place by its settlement's name, and hands nothing to a stranger", () => {
    // Bug: an unpinned town shaped by the middle of the sheet.
    const model = land({
      settlements: [{ id: "s", name: "Oakmere", tier: 1, x: 0, y: 0 } as LandModel["settlements"][number]],
      rivers: [river("w", [[-20_000, 0], [20_000, 0]])],
    });
    expect(landHandoff(model, { at: null, name: "oakmere" }, 1)!.site.rivers).toHaveLength(1);
    expect(landHandoff(model, { at: null, name: "Harmere" }, 1)).toBeNull();
  });

  it.each([
    [2, "small"],
    [40, "great"],
  ] as const)("says a lake of %i nodes beside the spot is a %s lake, not the sea", (nodes, size) => {
    // Bug: every lake handed on as a sea, so a town on a pond gets a breakwater; or the sizes the wrong way round.
    const ring: Point[] = [[800, -1500], [3500, -1500], [3500, 1500], [800, 1500]];
    const model = land({});
    model.lakes = [{ id: "l", ring, islands: [], nodes }] as unknown as LandModel["lakes"];
    expect(landHandoff(model, spot, 1)!.land.sea?.lake).toBe(size);
  });
});
