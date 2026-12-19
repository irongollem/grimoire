import { describe, expect, it } from "vitest";
import { hash32, stage } from "@/mapwright/lib/hash";
import { findPath, type CostField, type PathRequest, type PathResult } from "@/mapwright/lib/path";

const flat: CostField = () => 1;

/** Everything is flat except stepping onto one of these nodes. */
function walls(blocked: (x: number, y: number) => boolean): CostField {
  return (_ax, _ay, bx, by) => (blocked(bx, by) ? Infinity : 1);
}

/** Far wider than any route here, and than the keyed lattice. */
const EVERYWHERE = { x0: -(2 ** 30), y0: -(2 ** 30), x1: 2 ** 30, y1: 2 ** 30 };

/** At lod 0 a metre is a node. */
function route(req: Partial<PathRequest> & Pick<PathRequest, "from" | "to">): PathResult {
  return findPath({ lod: 0, cost: flat, within: EVERYWHERE, ...req });
}

describe("findPath", () => {
  it("charges 1024 a straight step and 1448 a diagonal one (a diagonal priced as straight)", () => {
    expect(route({ from: [0, 0], to: [10, 0] }).cost).toBe(10240);
    expect(route({ from: [0, 0], to: [-7, -7] }).cost).toBe(7 * 1448);
  });

  it("snaps to the lod's nodes and answers in metres (indices returned as positions)", () => {
    const result = route({ from: [1, -3], to: [17, 2], lod: 3 });
    expect(result.points).toEqual([
      [0, 0],
      [8, 0],
      [16, 0],
    ]);
  });

  it("gives one point and no cost when start is the goal (a zero-length road expanding the world)", () => {
    expect(route({ from: [3, 3], to: [3, 3] })).toEqual({
      found: true,
      points: [[3, 3]],
      cost: 0,
      limited: false,
      expanded: 0,
    });
  });

  it("goes through the one gap in a wall (blocked ground walked over)", () => {
    const result = route({
      from: [0, 0],
      to: [10, 0],
      cost: walls((x, y) => x === 5 && y !== 6),
    });
    expect(result.points).toContainEqual([5, 6]);
    expect(result.points.filter(([x]) => x === 5)).toEqual([[5, 6]]);
  });

  it("stops at once when the start is sealed in (a search that never ends)", () => {
    const result = route({ from: [0, 0], to: [10, 0], cost: (ax, ay) => (ax === 0 && ay === 0 ? Infinity : 1) });
    expect(result).toEqual({ found: false, points: [], cost: 0, limited: false, expanded: 1 });
  });

  it("gives up after maxNodes on a walled-off goal and says so (the cap ignored or unreported)", () => {
    const ring = walls((x, y) => Math.max(Math.abs(x - 10), Math.abs(y)) === 2);
    const result = route({ from: [0, 0], to: [10, 0], cost: ring, maxNodes: 500 });
    expect(result).toEqual({ found: false, points: [], cost: 0, limited: true, expanded: 500 });
  });

  it("does not slip between two blocked nodes that touch at a corner", () => {
    const result = route({
      from: [0, 0],
      to: [1, 1],
      cost: walls((x, y) => (x === 1 && y === 0) || (x === 0 && y === 1)),
    });
    expect(result.points.length).toBeGreaterThan(2);
  });

  it.each([
    ["north", 0, -1],
    ["south", 0, 1],
    ["west", -1, 0],
    ["east", 1, 0],
  ])("does not clip the corner of a single blocked node to the %s", (_side, wx, wy) => {
    // The diagonal past (wx, wy) is refused, so the route takes the other two sides of the square.
    const to: [number, number] = wx === 0 ? [1, wy] : [wx, 1];
    const result = route({ from: [0, 0], to, cost: walls((x, y) => x === wx && y === wy) });
    expect(result.cost).toBe(2048);
  });

  it("takes the node nearer the goal first among equal totals (tie order dropping h)", () => {
    // Diagonal then straight and straight then diagonal both cost 2472.
    expect(route({ from: [0, 0], to: [2, 1] }).points).toEqual([
      [0, 0],
      [1, 1],
      [2, 1],
    ]);
  });

  it("settles mirror-image detours by world position: lower iy, then lower ix (ties left to push order)", () => {
    const eastward = route({ from: [0, 0], to: [2, 0], cost: walls((x, y) => x === 1 && y === 0) });
    expect(eastward.points).toContainEqual([1, -1]);
    const southward = route({ from: [0, 0], to: [0, 2], cost: walls((x, y) => x === 0 && y === 1) });
    expect(southward.points).toContainEqual([-1, 1]);
  });

  it("ranks iy above ix when the two disagree (the y tie-break dropped)", () => {
    // Mirror images about the diagonal: east then south against south then east. East has the lower iy.
    const result = route({ from: [0, 0], to: [2, 2], cost: walls((x, y) => x === 1 && y === 1) });
    expect(result.points).toContainEqual([2, 0]);
  });

  it("draws the same road whatever limit it never touches (a search window leaking into the result)", () => {
    const st = stage("path-test-plateaus");
    // Plateaus four nodes wide with three heights: a great many exactly equal routes.
    const cost: CostField = (_ax, _ay, bx, by) => 1 + (hash32(7, st, Math.floor(bx / 4), Math.floor(by / 4)) % 3);
    const open = route({ from: [0, 0], to: [40, 23], cost });
    expect(open.found).toBe(true);
    expect(open.limited).toBe(false);
    for (const half of [500, 4096, 1_000_000]) {
      const within = { x0: -half, y0: -half - 3, x1: half + 11, y1: half };
      expect(route({ from: [0, 0], to: [40, 23], cost, within })).toEqual(open);
    }
  });

  it("finds a way far outside the endpoints' box (a window guessed from the endpoints)", () => {
    const result = route({ from: [0, 0], to: [4, 0], cost: walls((x, y) => x === 2 && Math.abs(y) <= 60) });
    expect(result.found).toBe(true);
    expect(result.points.some(([, y]) => Math.abs(y) === 61)).toBe(true);
  });

  it("reports a limit that cut the road off (a river blamed on the land, not the sheet edge)", () => {
    const result = route({
      from: [0, 0],
      to: [4, 0],
      cost: walls((x, y) => x === 2 && Math.abs(y) <= 60),
      within: { x0: -10, y0: -20, x1: 10, y1: 20 },
    });
    expect(result.found).toBe(false);
    expect(result.limited).toBe(true);
  });

  it.each([
    ["start", [-6, 0], [0, 0]],
    ["goal", [0, 0], [6, 0]],
  ] as const)("finds nothing when the %s lies outside the limit", (_which, from, to) => {
    const result = route({ from: [...from], to: [...to], within: { x0: -5, y0: -5, x1: 5, y1: 5 } });
    expect(result).toEqual({ found: false, points: [], cost: 0, limited: true, expanded: 0 });
  });

  it("ends a goal search on the first node down the slope that passes (a heuristic aimed at nothing)", () => {
    // Height falls eastwards, so going back up is dear.
    const cost: CostField = (ax, _ay, bx) => (bx < ax ? 8 : 1);
    const sea = (ix: number) => ix >= 30;
    const result = route({ from: [5, 5], to: sea, cost });
    expect(result.cost).toBe(25 * 1024);
    expect(result.points.filter(([x]) => sea(x))).toEqual([[30, 5]]);
  });

  it("takes the cheaper of two goals, not the one nearer the origin", () => {
    const result = route({ from: [20, 0], to: (ix) => ix <= 10 || ix >= 28 });
    expect(result.points.at(-1)).toEqual([28, 0]);
  });

  it("counts a multiplier below 1 as 1 (cheap ground breaking the estimate)", () => {
    for (const low of [0.25, 0, -5]) {
      expect(route({ from: [0, 0], to: [6, 0], cost: () => low }).cost).toBe(6 * 1024);
    }
  });

  it("treats a NaN multiplier as blocked (one bad sample poisoning every total)", () => {
    const result = route({ from: [0, 0], to: [2, 0], cost: (_ax, _ay, bx, by) => (bx === 1 && by === 0 ? NaN : 1) });
    expect(result.cost).toBe(4 * 1024);
  });

  it("asks for the cost in the direction walked (uphill priced as downhill)", () => {
    const eastIsUphill: CostField = (ax, _ay, bx) => (bx > ax ? 3 : 1);
    expect(route({ from: [0, 0], to: [4, 0], cost: eastIsUphill }).cost).toBe(4 * 3072);
    expect(route({ from: [4, 0], to: [0, 0], cost: eastIsUphill }).cost).toBe(4 * 1024);
  });

  it("stops at the edge of the keyed lattice and says so (two nodes sharing one key)", () => {
    const edge = 2 ** 25;
    expect(route({ from: [edge - 1, 0], to: [edge - 3, 0] }).limited).toBe(true);
    expect(route({ from: [edge, 0], to: [edge - 3, 0] }).found).toBe(false);
  });

  it("chooses between equal routes by world position, not by when a node was queued", () => {
    // 5 by 5, blocked at (1,1) and (3,1). Along the top and through the middle both cost 6 * 1024.
    const result = route({
      from: [0, 0],
      to: [4, 2],
      within: { x0: 0, y0: 0, x1: 4, y1: 4 },
      cost: walls((x, y) => y === 1 && (x === 1 || x === 3)),
    });
    expect(result.cost).toBe(6 * 1024);
    expect(result.points).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 0],
      [4, 1],
      [4, 2],
    ]);
  });

  it("takes the cheaper way to a node it had already queued (the first route found kept)", () => {
    const corridor = new Set(["0,0", "1,0", "0,1", "1,1", "2,1", "3,1"]);
    // Straight to (1,1) is found first and is dear; by way of (1,0) it costs 2048.
    const cost: CostField = (ax, ay, bx, by) => {
      if (!corridor.has(`${bx},${by}`)) return Infinity;
      return ax === 0 && ay === 0 && bx === 1 && by === 1 ? 10 : 1;
    };
    const result = route({ from: [0, 0], to: [3, 1], cost });
    expect(result.cost).toBe(4 * 1024);
    expect(result.points).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [3, 1],
    ]);
  });

  it("never guesses a diagonal above its cost (a detour taken as two straight steps)", () => {
    // Straight over the rough node is 2048 + 1024; round it by two diagonals is 2896, north by the tie rule.
    const result = route({ from: [0, 0], to: [2, 0], cost: (_ax, _ay, bx, by) => (bx === 1 && by === 0 ? 2 : 1) });
    expect(result.cost).toBe(2 * 1448);
    expect(result.points).toContainEqual([1, -1]);
  });

  it("expands each node once (a bettered entry expanded again eats into maxNodes)", () => {
    // The corridor above with no goal to reach: (1,1) is queued dear, then cheap, and both entries come up.
    const corridor = new Set(["0,0", "1,0", "0,1", "1,1", "2,1", "3,1"]);
    const cost: CostField = (ax, ay, bx, by) => {
      if (!corridor.has(`${bx},${by}`)) return Infinity;
      return ax === 0 && ay === 0 && bx === 1 && by === 1 ? 10 : 1;
    };
    expect(route({ from: [0, 0], to: () => false, cost }).expanded).toBe(corridor.size);
  });

  it.each([
    // 550 is between nodes at lod 2 and 3, and the nearest node is beyond it.
    [2, [0, 550], [0, 548]],
    [3, [0, 550], [0, 544]],
    [3, [0, -550], [0, -544]],
    [3, [550, 0], [544, 0]],
    [3, [-550, 0], [-544, 0]],
  ] as const)("at lod %i starts and ends on the sheet for a road at its edge %j", (lod, edge, node) => {
    const within = { x0: -550, y0: -550, x1: 550, y1: 550 };
    const out = route({ from: [...edge], to: [0, 0], lod, within });
    expect(out.points[0]).toEqual(node);
    const back = route({ from: [0, 0], to: [...edge], lod, within });
    expect(back.points.at(-1)).toEqual(node);
  });

  it("finds nothing on a sheet too thin to hold a node", () => {
    const result = route({ from: [2, 0], to: [2, 0], lod: 3, within: { x0: 1, y0: -8, x1: 3, y1: 8 } });
    expect(result).toEqual({ found: false, points: [], cost: 0, limited: true, expanded: 0 });
  });

  it("answers at once for a goal nothing can step onto (the whole sheet searched for a lake)", () => {
    // Leaving the goal is free; only entering it is blocked.
    const result = route({ from: [0, 0], to: [10, 0], cost: walls((x, y) => x === 10 && y === 0) });
    expect(result).toEqual({ found: false, points: [], cost: 0, limited: false, expanded: 0 });
  });

  it("does not count a way onto the goal from off the sheet", () => {
    const result = route({
      from: [0, 0],
      to: [5, 0],
      within: { x0: -5, y0: -5, x1: 5, y1: 5 },
      cost: (ax) => (ax > 5 ? 1 : ax === 0 ? 1 : Infinity),
    });
    expect(result).toEqual({ found: false, points: [], cost: 0, limited: false, expanded: 0 });
  });

  it("reaches a goal that can be entered and not left (the steps checked backwards)", () => {
    const result = route({ from: [0, 0], to: [3, 0], cost: (ax) => (ax === 3 ? Infinity : 1) });
    expect(result.cost).toBe(3 * 1024);
  });

  it("does not call a road of no length sealed on ground nothing can enter", () => {
    expect(route({ from: [3, 3], to: [3, 3], cost: () => Infinity }).found).toBe(true);
  });
});
