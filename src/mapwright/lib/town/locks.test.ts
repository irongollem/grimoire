import { describe, expect, it } from "vitest";
import { lockBlock, lockSet } from "@/mapwright/lib/town/locks";
import type { Building, Lot, Road, TownLock, TownModel } from "@/mapwright/public/town";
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

const lot = (id: string): Lot => ({
  id,
  born: 0.3,
  ring: square(50, 50, 5),
  frontage: [[45, 45], [55, 45]],
  road: "in",
  block: null,
  ward: null,
  garden: null,
});

const road = (id: string, points: Point[]): Road => {
  const dates = (base: number) => points.map((_, i) => base + i / 100);
  return { id, way: id, kind: "street", points, since: [dates(0.1), dates(0.2), dates(0.3), dates(0.4)] };
};

const model = (): TownModel =>
  ({
    blocks: [{ id: "b1", born: 0, gone: 2, parent: null, ward: null, locked: false, ring: square(50, 50, 50) }],
    buildings: [house("in", 50, 50), house("out", 150, 50)],
    lots: [lot("lot-in"), lot("lot-out")],
    roads: [
      // Comes in from outside, runs along the top edge, and leaves.
      road("edge", [[-40, 0], [0, 0], [60, 0], [100, 0], [140, 0]]),
      // Leaves through the right side and comes back.
      road("loop", [[20, 20], [80, 20], [130, 50], [80, 80], [20, 80]]),
      road("far", [[200, 0], [300, 0]]),
    ],
  }) as unknown as TownModel;

describe("lockBlock", () => {
  it("takes the houses inside the ring and their lots, and nothing else", () => {
    // Bug: the neighbours frozen too.
    const lock = lockBlock(model(), "b1");
    expect(lock.id).toBe("b1");
    expect(lock.buildings.map((b) => b.id)).toEqual(["in"]);
    expect(lock.lots.map((l) => l.id)).toEqual(["lot-in"]);
  });

  it("cuts the roads to what runs on the ring or inside it, with each vertex's dates", () => {
    // Bug: whole roads kept, dates shifted against their vertices, or two pieces under one id.
    const { roads } = lockBlock(model(), "b1");
    expect(roads.map((r) => r.points)).toEqual([
      [[0, 0], [60, 0], [100, 0]],
      [[20, 20], [80, 20]],
      [[80, 80], [20, 80]],
    ]);
    expect(roads[0].id).toBe("edge");
    // Vertices 1 to 3 of the road, copied rather than worked out again.
    const [, lane, , avenue] = model().roads[0].since;
    expect(roads[0].since[1]).toEqual(lane.slice(1, 4));
    expect(roads[0].since[3]).toEqual(avenue.slice(1, 4));
    expect(new Set(roads.map((r) => r.id)).size).toBe(3);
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

describe("lockSet", () => {
  const lock = (id: string, x: number): TownLock => ({
    id,
    ring: square(x, 0, 10),
    roads: [
      { id: `road-${id}`, kind: "street", points: [[x, 0], [x + 5, 0]], since: [[0.1, 0.2], [0.3, 0.4], [2, 2], [2, 2]] },
      { id: "shared", kind: "arterial", points: [[0, 9], [9, 9]], since: [[0, 0], [0, 0], [0, 0], [0, 0]] },
    ],
    lots: [lot(`lot-${id}`)],
    buildings: [house(id, x, 0)],
  });

  it("keeps each road's dates, at raw time 0, in lock id order", () => {
    // Bug: locked roads graded afresh, or an order that follows the recipe's array.
    const set = lockSet([lock("b", 100), lock("a", 0)]);
    expect(set.roads[0]).toEqual({
      id: "road-a@lock",
      way: "road-a",
      kind: "street",
      points: [[0, 0], [5, 0]],
      raw: [0, 0],
      stem: null,
      since: [[0.1, 0.2], [0.3, 0.4], [2, 2], [2, 2]],
    });
    expect(set.rings.map((r) => r[0][0])).toEqual([-10, 90]);
    expect(set.buildings.map((b) => b.id)).toEqual(["a", "b"]);
    expect(set.lots.map((l) => l.id)).toEqual(["lot-a", "lot-b"]);
  });

  it("puts a street two locks share in once", () => {
    // Bug: the same road twice in the model, under one id.
    expect(lockSet([lock("a", 0), lock("b", 100)]).roads.map((r) => r.id)).toEqual(["road-a@lock", "shared@lock", "road-b@lock"]);
  });

  it("copies, so the generator cannot write into the recipe", () => {
    // Bug: a stage mutating a locked road and so the stored lock.
    const stored = lock("a", 0);
    const set = lockSet([stored]);
    set.rings[0][0][0] = 999;
    set.roads[0].points[0][0] = 999;
    set.roads[0].since![0][0] = 999;
    set.buildings[0].parts[0].ring[0][0] = 999;
    expect(stored).toEqual(lock("a", 0));
  });
});
