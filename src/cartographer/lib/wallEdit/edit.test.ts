import { describe, expect, it } from "vitest";
import { deleteBone, moveBone, moveNode, moveNodes, removeNode, splitAt, toggleSmooth, type EditResult } from "./edit";
import { buildGraph, type WallMap } from "./graph";
import { cachedWallGeometry, smoothNodeIds } from "@/cartographer/lib/wallGeometry";
import { detectRooms } from "./rooms";
import { angled, counter, lattice, rect } from "./fixtures.test-helpers";

function ok(r: EditResult): WallMap {
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r.walls;
}
const opts = () => ({ newKey: counter() });
const isUuidKey = (k: string): boolean => !k.includes(":");

describe("moveNode", () => {
  it("dragging a corner of a room keeps the loop closed and turns the two walls angled", () => {
    const before = rect(0, 0, 4, 3);
    const after = ok(moveNode(before, "4,3", [5, 4], opts()));
    const g = buildGraph(after);
    expect(detectRooms(g)).toHaveLength(1);
    const angledKeys = Object.keys(after).filter(isUuidKey);
    expect(angledKeys).toHaveLength(2);
    // Walls not touching the corner stay on the lattice, untouched.
    expect(after["0,0:N"]).toEqual(before["0,0:N"]);
    expect(after["0,0:W"]).toEqual(before["0,0:W"]);
    // The old unit segments of the two moved walls are gone.
    expect(after["3,3:N"]).toBeUndefined();
    expect(after["4,2:W"]).toBeUndefined();
  });

  it("moving the corner back onto the grid gives the lattice keys back, exactly as before", () => {
    const before = rect(0, 0, 4, 3);
    const moved = ok(moveNode(before, "4,3", [5, 4], opts()));
    const back = ok(moveNode(moved, "5,4", [4, 3], opts()));
    expect(back).toEqual(before);
  });

  it("a moved angled wall keeps its other fields and its own key", () => {
    const walls: WallMap = {};
    angled(walls, "keep-me", [0, 0], [4, 1], { variant: 3, rotation: 90, decal: 2, visible: false });
    const after = ok(moveNode(walls, "4,1", [4, 2], opts()));
    expect(after["keep-me"]).toEqual({ ...walls["keep-me"], b: [4, 2] });
  });

  it("a door keeps its fraction of the bone when the bone stretches along the grid", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 10, 0);
    walls["4,0:N"] = { ...walls["4,0:N"], type: "doorClosed" };
    const after = ok(moveNode(walls, "10,0", [20, 0], opts()));
    // 0.4..0.5 of 20 cells is x 8..10: two cells wide now, still lattice.
    expect(after["8,0:N"].type).toBe("doorClosed");
    expect(after["9,0:N"].type).toBe("doorClosed");
    expect(after["7,0:N"].type).toBe("wall");
    expect(after["10,0:N"].type).toBe("wall");
  });

  it("a door rides its bone off the grid and is still a door there", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 10, 0);
    walls["4,0:N"] = { ...walls["4,0:N"], type: "doorClosed" };
    const after = ok(moveNode(walls, "10,0", [10, 10], opts()));
    const doors = Object.values(after).filter((w) => w.type === "doorClosed");
    expect(doors).toHaveLength(1);
    const len = Math.hypot(10, 10);
    const along = (p: [number, number]): number => (p[0] * 10 + p[1] * 10) / (len * len);
    expect([along(doors[0].a), along(doors[0].b)].map((v) => Math.round(v * 1e6) / 1e6).sort()).toEqual([0.4, 0.5]);
    expect(Object.keys(after).every(isUuidKey)).toBe(true);
  });

  it("walls meeting at the node all follow it", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 3, 0);
    lattice(walls, 3, 0, 3, 3);
    lattice(walls, 3, 0, 6, 0);
    const after = ok(moveNode(walls, "3,0", [3, -2], opts()));
    const ends = buildGraph(after).nodes.get("3,-2")!;
    expect(ends.segs).toHaveLength(3);
  });

  it("refuses to shrink a wall to a point", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 3, 0);
    expect(moveNode(walls, "0,0", [3, 0])).toEqual({ ok: false, reason: "collapsed" });
  });

  it("refuses an unknown node", () => {
    expect(moveNode(rect(0, 0, 2, 2), "9,9", [1, 1])).toEqual({ ok: false, reason: "unknown-node" });
  });

  it("a node that is only a straight point in a wall can be dragged out into a bend", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    const after = ok(moveNode(walls, "2,0", [2, 1], opts()));
    expect(buildGraph(after).runs).toHaveLength(2);
    expect(Object.keys(after).filter(isUuidKey)).toHaveLength(2);
    expect(Object.keys(after).filter((k) => !isUuidKey(k))).toEqual([]);
  });

  it("dropping a node onto the middle of a wall splits that wall there, and a loop closes into a room", () => {
    const walls = rect(0, 0, 4, 4);
    for (const k of ["4,0:W", "4,1:W"]) delete walls[k]; // right wall open at the top: a stub from (4,4) up to (4,2)
    expect(detectRooms(buildGraph(walls))).toHaveLength(0);
    const after = ok(moveNode(walls, "4,2", [2.5, 0], opts()));
    const g = buildGraph(after);
    expect(g.nodes.get("2.5,0")!.segs).toHaveLength(3);
    const rooms = detectRooms(g);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].area).toBeCloseTo(13, 6); // trapezoid (0,0) (2.5,0) (4,4) (0,4): (2.5 + 4) / 2 * 4
  });

  it("a wall dragged across another is split at the crossing so both meet at a node", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 2, 6, 2);
    lattice(walls, 3, 0, 3, 1);
    const after = ok(moveNode(walls, "3,1", [3.5, 4], opts()));
    const g = buildGraph(after);
    expect(g.nodes.get("3.25,2")!.segs).toHaveLength(4);
  });

  it("refuses to lay a wall along another (angled)", () => {
    const walls: WallMap = {};
    angled(walls, "a", [0, 0], [4, 2]);
    angled(walls, "b", [8, 4], [6, 3]);
    expect(moveNode(walls, "8,4", [2, 1])).toEqual({ ok: false, reason: "overlap" });
  });

  it("refuses to lay a lattice wall on a lattice wall that is already there", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    lattice(walls, 5, 0, 6, 0);
    expect(moveNode(walls, "6,0", [2, 0])).toEqual({ ok: false, reason: "overlap" });
  });

  it("moving several nodes at once moves each (a whole-wall drag)", () => {
    const after = ok(moveNodes(rect(0, 0, 2, 2), new Map([["0,0", [0, 1]], ["2,0", [2, 1]]]), opts()));
    expect(detectRooms(buildGraph(after))[0].area).toBe(2);
  });
});

describe("moveBone", () => {
  it("slides a wall sideways and the walls meeting it stretch to follow", () => {
    const after = ok(moveBone(rect(0, 0, 4, 3), "0,0>4,0", [0, 1], opts()));
    expect(after["0,1:N"]).toBeDefined();
    expect(after["0,0:N"]).toBeUndefined();
    // The left wall now runs from (0,1) down to (0,3): two units, not three.
    expect(Object.keys(after).filter((k) => k.endsWith(":W") && k.startsWith("0,")).sort()).toEqual(["0,1:W", "0,2:W"]);
    expect(detectRooms(buildGraph(after))[0].area).toBe(8);
  });

  it("refuses an unknown run", () => {
    expect(moveBone(rect(0, 0, 2, 2), "nope", [1, 0])).toEqual({ ok: false, reason: "unknown-run" });
  });
});

describe("a bone moved back onto the grid", () => {
  it("becomes a lattice wall again, with tile keys, after being slid off it", () => {
    const walls = rect(0, 0, 4, 4);
    const run = "0,4>4,4"; // the bottom side
    const off = ok(moveBone(walls, run, [0, 0.5], opts()));
    expect(Object.keys(off).some(isUuidKey)).toBe(true); // half a square down is off the grid: lines
    const g = buildGraph(off);
    const slid = g.runs.find((r) => r.segments.some((s) => s.wall.a[1] === 4.5))!;
    const back = ok(moveBone(off, slid.id, [0, -0.5], opts()));
    expect(back).toEqual(walls);
  });
});

describe("deleteBone", () => {
  it("removes the whole bone, doors included, and nothing else", () => {
    const walls = rect(0, 0, 4, 3);
    walls["1,0:N"] = { ...walls["1,0:N"], type: "doorClosed" };
    const after = ok(deleteBone(walls, "0,0>4,0"));
    expect(Object.keys(after).filter((k) => k.endsWith(":N") && k.includes(",0:"))).toEqual([]);
    expect(Object.keys(after)).toHaveLength(Object.keys(walls).length - 4);
  });
});

describe("splitAt", () => {
  it("adds a node inside a unit segment by splitting it, and returns the node", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 2, 0);
    const r = splitAt(walls, "0,0>2,0", [0.5, 0.1], opts());
    const after = ok(r);
    expect(r.node).toBe("0.5,0");
    expect(after["0,0:N"]).toBeUndefined();
    expect(Object.keys(after).filter(isUuidKey)).toHaveLength(2);
    expect(buildGraph(after).nodes.get("0.5,0")!.segs).toHaveLength(2);
  });

  it("on a grid point between two units it only names the node: nothing to split", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    const r = splitAt(walls, "0,0>4,0", [2, 0.3], opts());
    expect(ok(r)).toEqual(walls);
    expect(r.node).toBe("2,0");
  });

  it("refuses the ends of the run", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    expect(splitAt(walls, "0,0>4,0", [-1, 0.2])).toMatchObject({ ok: false, reason: "at-end" });
  });

  it("a bend made then moved is a corner", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    const split = splitAt(walls, "0,0>4,0", [2, 0], opts());
    const bent = ok(moveNode(ok(split), split.node!, [2, 2], opts()));
    expect(buildGraph(bent).runs).toHaveLength(2);
  });
});

describe("removeNode", () => {
  it("merges the two bones at a corner into one straight wall between their far ends", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 3, 0);
    lattice(walls, 3, 0, 3, 4);
    const after = ok(removeNode(walls, "3,0", opts()));
    const g = buildGraph(after);
    expect(g.runs.map((r) => r.id)).toEqual(["0,0>3,4"]);
    expect(Object.keys(after).every(isUuidKey)).toBe(true);
  });

  it("removing a bend restores the straight lattice wall exactly", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    const split = splitAt(walls, "0,0>4,0", [2, 0], opts());
    const bent = ok(moveNode(ok(split), split.node!, [2, 2], opts()));
    const straight = ok(removeNode(bent, "2,2", opts()));
    expect(straight).toEqual(walls);
  });

  it("removing a node added at half a square gives the lattice wall back, not two angled halves", () => {
    // Frame 17: "Off the grid, tile walls become lines ... back on the grid, tiles again." The halves ended at 2.5.
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    const split = splitAt(walls, "0,0>4,0", [2.5, 0], opts());
    expect(Object.keys(ok(split)).some(isUuidKey)).toBe(true); // the premise: the halves did go off the grid
    expect(ok(removeNode(ok(split), split.node!, opts()))).toEqual(walls);
  });

  it("a door on either bone keeps its fraction of the combined length", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 2, 0); // length 2
    lattice(walls, 2, 0, 2, 2); // length 2 -> merged diagonal length 2.828
    walls["2,1:W"] = { ...walls["2,1:W"], type: "doorOpen" };
    const after = ok(removeNode(walls, "2,0", opts()));
    const door = Object.values(after).find((w) => w.type === "doorOpen")!;
    // Door was the last quarter of the combined 4 cells: 0.75..1 along the new wall.
    expect(door.a[0]).toBeCloseTo(0 + 2 * 0.75, 5);
    expect(door.b).toEqual([2, 2]);
  });

  it("refuses at a T-junction, where three bones meet", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    lattice(walls, 2, 0, 2, 3);
    expect(removeNode(walls, "2,0")).toEqual({ ok: false, reason: "not-two-bones" });
  });

  it("refuses at a dead end", () => {
    const walls: WallMap = {};
    lattice(walls, 0, 0, 4, 0);
    expect(removeNode(walls, "4,0")).toEqual({ ok: false, reason: "not-two-bones" });
  });

  it("refuses when the two far ends are the same place", () => {
    const walls: WallMap = {};
    angled(walls, "a", [0, 0], [2, 0]);
    angled(walls, "b", [2, 0], [0, 0]);
    expect(removeNode(walls, "2,0")).toEqual({ ok: false, reason: "collapsed" });
  });

  it("refuses an unknown node", () => {
    expect(removeNode(rect(0, 0, 2, 2), "9,9")).toEqual({ ok: false, reason: "unknown-node" });
  });
});

// A bend: p runs flat, q turns down, r runs flat again; the nodes at (4,0) and (6,3) curve.
function bend(): WallMap {
  const walls: WallMap = {};
  angled(walls, "p", [0, 0], [4, 0], { smoothB: true });
  angled(walls, "q", [4, 0], [6, 3], { smoothA: true, smoothB: true });
  angled(walls, "r", [6, 3], [10, 3], { smoothA: true });
  return walls;
}

describe("smooth nodes through every edit (#1125, curved walls)", () => {
  it("dragging a smooth node leaves it smooth: the curve bends instead of snapping to a corner", () => {
    const after = ok(moveNode(bend(), "4,0", [4, 1], opts()));
    expect(smoothNodeIds(after).has("4,1")).toBe(true);
    expect(after.p.smoothB).toBe(true);
    expect(after.q.smoothA).toBe(true);
  });

  it("moving the far end of a wall keeps the smooth flag at its other end", () => {
    const after = ok(moveNode(bend(), "10,3", [10, 5], opts()));
    expect(after.r.smoothA).toBe(true);
    expect(smoothNodeIds(after).has("6,3")).toBe(true);
  });

  it("sliding a bone keeps the flags of both its ends", () => {
    const walls = bend();
    const run = buildGraph(walls).runs.find((r) => r.a === "4,0" && r.b === "6,3")!;
    const after = ok(moveBone(walls, run.id, [0, 1], opts()));
    expect(smoothNodeIds(after)).toEqual(new Set(["4,1", "6,4"]));
  });

  it("a bone dragged onto a grid line stays an angled wall while an end curves, instead of quietly becoming a corner", () => {
    const walls: WallMap = {};
    angled(walls, "h1", [0, 0], [2, 0], { smoothB: true });
    angled(walls, "h2", [2, 0], [4, 1], { smoothA: true });
    const after = ok(moveNode(walls, "4,1", [5, 0], opts()));
    expect(Object.keys(after).every(isUuidKey)).toBe(true);
    expect(smoothNodeIds(after).has("2,0")).toBe(true);
  });

  it("splitting a smooth stretch makes the new node smooth, on the drawn curve and off the chord", () => {
    const walls = bend();
    const mid = cachedWallGeometry(walls).lines.get("q")!.path[10];
    const run = buildGraph(walls).runs.find((r) => r.a === "4,0" && r.b === "6,3")!;
    const res = splitAt(walls, run.id, mid, opts());
    if (!res.ok || !res.node) throw new Error("refused");
    expect(smoothNodeIds(res.walls).has(res.node)).toBe(true);
    // The far ends of the split wall still curve through their own nodes.
    expect(smoothNodeIds(res.walls).has("4,0")).toBe(true);
    expect(smoothNodeIds(res.walls).has("6,3")).toBe(true);
    // The chord from (4,0) to (6,3) is far from the curve's middle sample; the node is where the curve was.
    expect(res.node).toBe(`${mid[0]},${mid[1]}`);
  });

  it("splitting a straight wall between two corners makes a corner", () => {
    const walls: WallMap = {};
    angled(walls, "s", [0, 0], [4, 2]);
    const run = buildGraph(walls).runs[0];
    const res = splitAt(walls, run.id, [2, 1], opts());
    if (!res.ok || !res.node) throw new Error("refused");
    expect(smoothNodeIds(res.walls).size).toBe(0);
  });

  it("removing a smooth node joins its two walls and keeps the flags at the far ends", () => {
    const after = ok(removeNode(bend(), "6,3", opts()));
    const joined = Object.values(after).find((w) => w.b[0] === 10)!;
    expect([joined.a, joined.b]).toEqual([[4, 0], [10, 3]]);
    expect(joined.smoothA).toBe(true);
    expect(joined.smoothB).toBeUndefined();
    expect(smoothNodeIds(after).has("4,0")).toBe(true);
  });

  it("a smooth node splits a straight line into two bones, so nothing joins the halves behind its back", () => {
    const walls: WallMap = {};
    angled(walls, "h1", [0, 0], [2, 0], { smoothB: true });
    angled(walls, "h2", [2, 0], [4, 0], { smoothA: true });
    expect(buildGraph(walls).runs).toHaveLength(2);
    const plain: WallMap = { h1: { ...walls.h1, smoothB: undefined }, h2: { ...walls.h2, smoothA: undefined } };
    expect(buildGraph(plain).runs).toHaveLength(1);
  });
});

describe("toggleSmooth", () => {
  it("makes a corner between two plain walls smooth, and back again, restoring the walls exactly", () => {
    const walls: WallMap = {};
    angled(walls, "p", [0, 0], [4, 0]);
    angled(walls, "q", [4, 0], [6, 3]);
    const smooth = ok(toggleSmooth(walls, "4,0"));
    expect(smoothNodeIds(smooth).has("4,0")).toBe(true);
    expect(ok(toggleSmooth(smooth, "4,0"))).toEqual(walls);
  });

  it("switching one node leaves the other end of the same walls alone", () => {
    const walls = bend();
    const after = ok(toggleSmooth(walls, "4,0"));
    expect(after.q.smoothB).toBe(true);
    expect(after.p.smoothB).toBeUndefined();
    expect(after.q.smoothA).toBeUndefined();
  });

  it("refuses a three-way junction", () => {
    const walls: WallMap = {};
    angled(walls, "p", [0, 0], [4, 0]);
    angled(walls, "q", [4, 0], [6, 3]);
    angled(walls, "t", [4, 0], [4, -3]);
    expect(toggleSmooth(walls, "4,0")).toEqual({ ok: false, reason: "not-smoothable" });
  });

  it("refuses a door end", () => {
    const walls: WallMap = {};
    angled(walls, "p", [0, 0], [4, 0]);
    angled(walls, "d", [4, 0], [6, 3], { type: "doorClosed" });
    expect(toggleSmooth(walls, "4,0")).toEqual({ ok: false, reason: "not-smoothable" });
  });

  it("refuses a grid wall's end and a dead end", () => {
    const grid: WallMap = {};
    lattice(grid, 4, 0, 6, 0);
    angled(grid, "p", [0, 3], [4, 0]);
    expect(toggleSmooth(grid, "4,0")).toEqual({ ok: false, reason: "not-smoothable" });
    const lone: WallMap = {};
    angled(lone, "p", [0, 0], [4, 0]);
    expect(toggleSmooth(lone, "4,0")).toEqual({ ok: false, reason: "not-smoothable" });
  });

  it("refuses a node that is not there", () => {
    expect(toggleSmooth(bend(), "99,99")).toEqual({ ok: false, reason: "unknown-node" });
  });
});

describe("a cliff keeps its drop on the same ground", () => {
  // Fails if a wall drawn westward and laid onto the grid (which runs eastward) swaps the side it drops to (#1465).
  it("when an angled cliff drawn westward is moved onto a grid line", () => {
    const walls: WallMap = {};
    angled(walls, "cliff", [3, 1.5], [1, 1.5], { type: "cliff" });
    const result = moveNodes(walls, new Map([["3,1.5", [3, 2]], ["1,1.5", [1, 2]]]));
    if (!result.ok) throw new Error(result.reason);
    // Westward, the drop was to the north; a grid edge reads eastward, so north is the flipped side.
    expect(result.walls["1,2:N"].flip).toBe(true);
  });

  // Fails if removing a bend reads a far half backwards and keeps its flip.
  it("when a bend is removed between two halves drawn toward each other", () => {
    const walls: WallMap = {};
    angled(walls, "west", [0.5, 0.5], [2.5, 1.5], { type: "cliff" });
    angled(walls, "east", [4.5, 2.5], [2.5, 1.5], { type: "cliff", flip: true });
    const result = removeNode(walls, "2.5,1.5", { newKey: counter() });
    if (!result.ok) throw new Error(result.reason);
    const joined = Object.values(result.walls);
    expect(joined).toHaveLength(1);
    const [only] = joined;
    // One wall again, dropping south as both halves did.
    expect((only.b[0] > only.a[0]) !== Boolean(only.flip)).toBe(true);
  });
});
