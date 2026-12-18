import { describe, expect, it } from "vitest";
import { lockBlock, lockedThings, lockedTrees } from "@/mapwright/lib/town/locks";
import { NEVER } from "@/mapwright/public/town";
import type { Building, Landmark, Lot, Road, Square, TownModel } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const square = (x: number, y: number, r: number): Point[] => [
  [x - r, y - r],
  [x + r, y - r],
  [x + r, y + r],
  [x - r, y + r],
];

const house = (id: string, x: number, y: number): Building => ({
  id,
  born: 0.3,
  lot: `lot-${id}`,
  use: "house",
  zone: "mid",
  parts: [{ born: 0.3, role: "house", ring: square(x, y, 3), ridge: [[x - 3, y], [x + 3, y]] }],
  shade: 0.5,
});

const lot = (id: string, x = 50): Lot => ({
  id,
  born: 0.3,
  ring: square(x, 50, 5),
  frontage: [[45, 45], [55, 45]],
  road: "in",
  block: null,
  ward: null,
  garden: null,
});

const road = (id: string, points: Point[]): Road => {
  const dates = (base: number) => points.map((_, i) => base + i / 100);
  // Houses front the top road from 0.3, and no other.
  const fronted = points.slice(1).map(() => (id === "edge" ? 0.3 : NEVER));
  return { id, way: id, kind: "street", points, since: [dates(0.1), dates(0.2), dates(0.3), dates(0.4)], fronted };
};

const mark = (id: string, x: number, y: number): Landmark => ({
  id,
  kind: "temple",
  at: [x, y],
  angle: 0,
  radius: 14,
  pin: null,
  stages: [],
});

const plaza = (id: string, x: number, y: number): Square => ({
  id,
  stages: [{ born: 0, kind: "green", ring: square(x, y, 5) }],
});

/** The reach grid of a town hand drawn: no house in the fields. */
const reach = () => ({ x0: -100, y0: -100, step: 10, cols: 50, rows: 40, values: Array<number>(2000).fill(NEVER) });

const model = (): TownModel =>
  ({
    blocks: [{ id: "b1", born: 0, gone: 2, parent: null, ward: null, locked: false, ring: square(50, 50, 50) }],
    buildings: [house("in", 50, 50), house("out", 150, 50)],
    lots: [lot("lot-in"), lot("lot-out", 150)],
    roads: [
      // Comes in from outside, runs along the top edge, and leaves.
      road("edge", [[-40, 0], [0, 0], [60, 0], [100, 0], [140, 0]]),
      // Leaves through the right side and comes back.
      road("loop", [[20, 20], [80, 20], [130, 50], [80, 80], [20, 80]]),
      road("far", [[200, 0], [300, 0]]),
    ],
    landmarks: [mark("temple-in", 30, 30), mark("temple-out", 300, 30)],
    squares: [plaza("sq-in", 70, 70), plaza("sq-out", 300, 300)],
    outskirts: { trees: [10, 10, 2, 0, 2, 0, 200, 10, 2, 0, 2, 1, 90, 90, 3, 0.1, 0.5, 2] },
    walls: [],
    ground: { reach: reach() },
    labels: [
      lettering("landmark:in", "landmark", "temple-in"),
      lettering("landmark:out", "landmark", "temple-out"),
      lettering("square:in", "square", "sq-in"),
      lettering("square:out", "square", "sq-out"),
      lettering("street:edge", "street", "edge"),
      lettering("street:far", "street", "far"),
      lettering("town", "town", "town"),
    ],
  }) as unknown as TownModel;

const lettering = (id: string, kind: string, ref: string) => ({ id, kind, ref, texts: [{ born: 0, text: `name of ${id}` }] });

describe("lockBlock", () => {
  it("takes the names of what it holds: its landmarks, squares and the ways that run through it", () => {
    // Bug: a lock that holds a temple but not its dedication, or names a way it has no stretch of.
    expect(Object.keys(lockBlock(model(), "b1").names).sort()).toEqual(["landmark:in", "square:in", "street:edge"]);
  });

  it("takes the houses inside the ring and their lots, and nothing else", () => {
    // Bug: the neighbours frozen too.
    const lock = lockBlock(model(), "b1");
    expect(lock.id).toBe("b1");
    expect(lock.buildings.map((b) => b.id)).toEqual(["in"]);
    expect(lock.lots.map((l) => l.id)).toEqual(["lot-in"]);
  });

  it("takes the landmarks, squares and trees inside the ring", () => {
    // Bug: a lock that leaves what stands on the block to be redrawn.
    const lock = lockBlock(model(), "b1");
    expect(lock.landmarks.map((l) => l.id)).toEqual(["temple-in"]);
    expect(lock.squares.map((q) => q.id)).toEqual(["sq-in"]);
    expect(lock.trees).toEqual([10, 10, 2, 0, 2, 0, 90, 90, 3, 0.1, 0.5, 2]);
  });

  it("takes a house whose lot alone is centred in the ring", () => {
    // Bug: a house the overlay drops (its lot is inside) that the lock never took.
    const town = model();
    town.buildings[0] = house("in", 50, 104);
    town.lots[0] = { ...lot("lot-in"), ring: square(50, 96, 5) };
    expect(lockBlock(town, "b1").buildings.map((b) => b.id)).toEqual(["in"]);
  });

  it("cuts the roads to what runs on the ring or inside it, with each vertex's dates", () => {
    // Bug: whole roads kept, dates shifted against their vertices, or or the way lost.
    const { roads } = lockBlock(model(), "b1");
    expect(roads.map((r) => r.points)).toEqual([
      [[0, 0], [60, 0], [100, 0]],
      // The stretch that leaves through the side and comes back is partly inside, so it comes whole.
      [[20, 20], [80, 20], [130, 50], [80, 80], [20, 80]],
    ]);
    expect(roads[0].id).toBe("edge");
    // Vertices 1 to 3 of the road, copied rather than worked out again.
    const [, lane, , avenue] = model().roads[0].since;
    expect(roads[0].way).toBe("edge");
    expect(roads[0].since[1]).toEqual(lane.slice(1, 4));
    expect(roads[0].since[3]).toEqual(avenue.slice(1, 4));
  });

  it("takes the date each stretch of road is drawn from and its street named from, as the town drew them", () => {
    // Bug: a lock that holds a road's shape but not when it was drawn, so another town dates it again from its
    // own houses and its own way back to a great road (the top road is drawn 0.3, when its houses stand).
    const { roads } = lockBlock(model(), "b1");
    expect(roads[0].drawn).toEqual([
      { from: 0.3, named: 0.3 },
      { from: 0.3, named: 0.3 },
    ]);
    // The loop has no house beside it and goes nowhere: never drawn, and its street never named.
    expect(roads[1].drawn.every((held) => held.from === NEVER && held.named === NEVER)).toBe(true);
  });

  it("drops a segment that joins two points of the ring from outside", () => {
    // Bug: judging a segment by its ends alone, so a bypass is frozen with the block.
    const town = model();
    town.roads = [road("bypass", [[100, 20], [100, 80]]), road("inside", [[0, 0], [100, 100]])];
    // A dent in the right side, so the first road's ends are on the ring and its middle is not inside.
    town.blocks[0].ring = [[0, 0], [100, 0], [100, 30], [60, 50], [100, 70], [100, 100], [0, 100]];
    expect(lockBlock(town, "b1").roads.map((r) => r.id)).toEqual(["inside"]);
  });

  it("copies, so editing the lock leaves the model alone", () => {
    // Bug: a lock that shares arrays with the model it was cut from.
    const town = model();
    const lock = lockBlock(town, "b1");
    lock.ring[0][0] = 999;
    lock.roads[0].points[0][0] = 999;
    lock.lots[0].ring[0][0] = 999;
    lock.buildings[0].parts[0].ring[0][0] = 999;
    expect(town).toEqual(model());
  });

  it("refuses a block that is not there", () => {
    // Bug: an empty lock saved for a stale id.
    expect(() => lockBlock(model(), "nope")).toThrow("nope");
  });
});

describe("what later stages ask of locks", () => {
  it("gives the ground the locked houses and landmarks stand on", () => {
    // Bug: a wall or a lake laid across a locked house.
    const things = lockedThings([lockBlock(model(), "b1")]);
    expect(things.rings).toEqual([square(50, 50, 3)]);
    expect(things.discs).toEqual([{ x: 30, y: 30, r: 14 }]);
  });

  it("swaps the trees inside the ring for the locked ones, in planting order", () => {
    // Bug: a regrown wood over a locked block, or a tree kept twice where two locks hold it.
    const lock = lockBlock(model(), "b1");
    const now = [5, 5, 2, 0, 2, 0, 400, 5, 2, 0, 2, 0];
    expect(lockedTrees(now, [lock, { ...lock, id: "b2" }])).toEqual([
      400, 5, 2, 0, 2, 0, 10, 10, 2, 0, 2, 0, 90, 90, 3, 0.1, 0.5, 2,
    ]);
  });
});
