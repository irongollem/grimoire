import { describe, expect, it, vi } from "vitest";
import type { FloodResult } from "@/mapwright/lib/flood";
import { CELL_APART, cellsOf, MAX_CELLS, pairKey, type Cells } from "@/mapwright/lib/land/cells";
import { emptyGrid } from "@/mapwright/lib/land/grid";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nodeOf, riverFlowOf } from "@/mapwright/lib/land/nodes";
import { borderChains, edgeFor, holdLand, realmsOf } from "@/mapwright/lib/land/realms";
import type { LandGrid, LandSettlement } from "@/mapwright/public/land";

// Each test grows whole lands, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

interface Made {
  grid: LandGrid;
  settlements: LandSettlement[];
  seats: { seat: string }[];
  reach: FloodResult;
  riverFlow: Float32Array;
  cells: Cells;
}

/** The cells of a generated land: its realms laid again on the grid the people saw (dry land is where a realm is). */
function cellsFor(seed: number): Made {
  const model = landOf(rolledLand({ seed }));
  const height = model.grid.height.map((h, i) => (model.grid.realm[i] >= 0 ? h : -1));
  const grid = { ...model.grid, height, realm: new Int8Array(height.length), edge: new Float32Array(height.length) };
  const riverFlow = riverFlowOf(model.grid, model.rivers);
  const settlements = model.settlements.map((s) => ({ ...s }));
  const { realms, reach } = realmsOf(grid, seed, settlements, riverFlow);
  expect(grid.realm).toEqual(model.grid.realm);
  if (!reach) throw new Error("No realms.");
  return { grid, settlements, seats: realms, reach, riverFlow, cells: cellsOf(grid, realms, settlements, reach, riverFlow, model.passes) };
}

const lands = [7, 11, 23].map(cellsFor);

/** A synthetic land of `cols` by `rows` nodes, all sea until painted. */
function sea(cols: number, rows: number): LandGrid {
  return emptyGrid({ x0: 0, y0: 0, x1: (cols - 1) * 2048, y1: (rows - 1) * 2048 }, 11);
}
function paint(grid: LandGrid, c0: number, r0: number, c1: number, r1: number): void {
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) grid.height[r * grid.cols + c] = 100;
}
function village(grid: LandGrid, id: string, c: number, r: number, tier: LandSettlement["tier"] = 0): LandSettlement {
  return { id, x: c * grid.step, y: r * grid.step, tier, born: 0, site: "plain", name: id, realm: -1 };
}
function laid(grid: LandGrid, settlements: LandSettlement[], riverFlow = new Float32Array(grid.height.length)): Cells {
  const reach = holdLand(grid, [settlements[0]], riverFlow);
  return cellsOf(grid, [{ seat: settlements[0].id }], settlements, reach, riverFlow, []);
}

describe("the cells of a land", () => {
  it("cover the dry land exactly, each node in a cell of its own realm", () => {
    // Bug: a cell crossing a border of today, or an island left out of every cell: today's map would not come out.
    for (const { grid, cells } of lands) {
      let wrong = 0;
      for (let i = 0; i < cells.cell.length; i++) {
        const k = cells.cell[i];
        if (k >= 0 !== grid.realm[i] >= 0 || (k >= 0 && cells.cells[k].owner !== grid.realm[i])) wrong++;
      }
      expect(wrong).toBe(0);
    }
  });

  it("give each realm's seat the first cells, and the rest a march apart", () => {
    // Bug: a home cell that is not the seat's (the story starts each realm from cell k), or cells crowding a town.
    for (const { grid, settlements, seats, cells } of lands) {
      expect(cells.cells.slice(0, seats.length).map((c) => [c.of, c.owner])).toEqual(seats.map((s, k) => [s.seat, k]));
      expect(cells.cells.length).toBeGreaterThan(seats.length * 3);
      expect(cells.cells.length).toBeLessThanOrEqual(MAX_CELLS);
      for (const [k, c] of cells.cells.entries()) {
        const s = settlements.find((x) => x.id === c.of) as LandSettlement;
        expect(cells.nodes[k]).toBe(nodeOf(grid, s.x, s.y));
        expect(cells.cell[cells.nodes[k]]).toBe(k);
        expect(c.id).toBe(`c-${grid.ix0 + (cells.nodes[k] % grid.cols)}-${grid.iy0 + Math.floor(cells.nodes[k] / grid.cols)}`);
        for (let j = seats.length; j < k; j++) {
          if (cells.cells[j].owner !== c.owner) continue;
          const dc = (cells.nodes[j] % grid.cols) - (cells.nodes[k] % grid.cols);
          const dr = Math.floor(cells.nodes[j] / grid.cols) - Math.floor(cells.nodes[k] / grid.cols);
          expect(dc * dc + dr * dr).toBeGreaterThanOrEqual(CELL_APART * CELL_APART);
        }
      }
    }
  });

  it("do not depend on the order the settlements are listed in", () => {
    // Bug: a list index or a Map's order deciding which town gets a cell, so a rename or a removal elsewhere redraws.
    const { grid, settlements, seats, reach, riverFlow, cells } = lands[0];
    const passes = landOf(rolledLand({ seed: 7 })).passes;
    expect(cellsOf(grid, seats, [...settlements].reverse(), reach, riverFlow, passes)).toEqual(cells);
  });

  it("know every line two cells share, from both ends", () => {
    // Bug: a neighbour or a segment missed, so a take is picked against the wrong rival.
    for (const { grid, cells } of lands) {
      const shared = new Map<number, number>();
      const { cols, rows } = grid;
      for (let i = 0; i < cols * rows; i++) {
        for (const j of [i % cols < cols - 1 ? i + 1 : -1, i + cols < cols * rows ? i + cols : -1]) {
          const a = cells.cell[i];
          const b = j < 0 ? -1 : cells.cell[j];
          if (a >= 0 && b >= 0 && a !== b) shared.set(pairKey(a, b), (shared.get(pairKey(a, b)) ?? 0) + 1);
        }
      }
      expect(new Map([...cells.lines].map(([key, l]) => [key, l.shared]))).toEqual(shared);
      for (const line of cells.lines.values()) {
        expect(line.a).toBeLessThan(line.b);
        expect(line.segments.length).toBe(line.shared * 2);
        expect(line.natural).toBeLessThanOrEqual(line.shared);
        expect(line.natural).toBeGreaterThanOrEqual(Math.max(line.river, line.ridge, line.pass));
        expect(cells.neighbours[line.a]).toContain(line.b);
        expect(cells.neighbours[line.b]).toContain(line.a);
      }
      expect([...cells.lines.values()].reduce((sum, l) => sum + l.natural, 0)).toBeGreaterThan(0);
    }
  });

  it("count a line on a river, on a ridge or by a pass as natural, and a plain one not", () => {
    // Bug: takes ranked by rivers and passes that are never seen, or every march counted as a strong line.
    const make = () => {
      const grid = sea(40, 12);
      paint(grid, 0, 0, 39, 11);
      return { grid, settlements: [village(grid, "a", 5, 5, 3), village(grid, "b", 34, 5)] };
    };
    const only = (cells: Cells) => cells.lines.get(pairKey(0, 1));
    const plain = make();
    expect(only(laid(plain.grid, plain.settlements))).toMatchObject({ shared: 12, natural: 0, river: 0, ridge: 0, pass: 0 });

    const high = make();
    for (let i = 0; i < high.grid.ridge.length; i++) high.grid.ridge[i] = 0.3;
    expect(only(laid(high.grid, high.settlements))).toMatchObject({ natural: 12, ridge: 12, river: 0 });

    const wet = make();
    const flow = new Float32Array(wet.grid.height.length).fill(1e9);
    expect(only(laid(wet.grid, wet.settlements, flow))).toMatchObject({ natural: 12, river: 12, ridge: 0 });

    const crossed = make();
    const reach = holdLand(crossed.grid, [crossed.settlements[0]], new Float32Array(crossed.grid.height.length));
    const passes = [{ x: 19.5 * crossed.grid.step, y: 5 * crossed.grid.step }];
    const near = cellsOf(crossed.grid, [{ seat: "a" }], crossed.settlements, reach, new Float32Array(crossed.grid.height.length), passes);
    expect(only(near)?.pass).toBeGreaterThan(0);
    expect(only(near)?.natural).toBe(only(near)?.pass);
  });

  it("give an empty island to the cell its realm reached it from, and join a settled one over the sea", () => {
    // Bug: island nodes in no cell (a hole in every year's map), or an island town the realm can never grow to.
    const grid = sea(50, 12);
    paint(grid, 0, 0, 19, 11);
    paint(grid, 24, 2, 27, 4);
    paint(grid, 24, 7, 29, 9);
    const settlements = [village(grid, "capital", 3, 5, 3), village(grid, "shore", 17, 8, 1), village(grid, "isle", 28, 8)];
    const cells = laid(grid, settlements);
    const at = (c: number, r: number) => cells.cell[r * grid.cols + c];
    expect(cells.cells.map((c) => c.of)).toEqual(["capital", "shore", "isle"]);
    expect(at(25, 3)).toBeGreaterThanOrEqual(0);
    expect(at(25, 3)).toBeLessThan(2);
    expect(at(28, 8)).toBe(2);
    expect(at(22, 3)).toBe(-1);
    expect(cells.neighbours[2]).toEqual([1]);
    expect(cells.neighbours[1]).toEqual([0, 2]);
    expect(cells.lines.has(pairKey(1, 2))).toBe(false);
  });

  it("stop at the most cells a land may have", () => {
    // Bug: a crowded land with more cells than a pair key or a realm row holds.
    const grid = sea(220, 220);
    paint(grid, 0, 0, 219, 219);
    const many = [village(grid, "capital", 5, 5, 3)];
    for (let r = 5; r < 215; r += 12) for (let c = 17; c < 215; c += 12) many.push(village(grid, `v-${c}-${r}`, c, r));
    expect(many.length).toBeGreaterThan(MAX_CELLS);
    expect(laid(grid, many).cells.length).toBe(MAX_CELLS);
  });

  it("keep cell k the home of realm k when a seat rounds onto the water", () => {
    // Bug: a seat on the shore whose node is sea leaving a home cell of realm -1.
    const grid = sea(30, 10);
    paint(grid, 0, 0, 19, 9);
    const cells = laid(grid, [village(grid, "port", 20, 5, 3)]);
    expect(cells.cells[0].owner).toBe(0);
    expect(cells.cell[cells.nodes[0]]).toBe(0);
  });
});

describe("the realm pieces another year is drawn with", () => {
  it("measure today's edge the same from the model's grid, lakes and all", () => {
    // Bug: a year's edge reading lake nodes as dry land, so its colour runs differently from today's.
    for (const seed of [7, 11, 23]) {
      const { grid } = landOf(rolledLand({ seed }));
      expect(edgeFor(grid, grid.realm)).toEqual(grid.edge);
    }
  });

  it("fence a realm off from land nobody holds, and draw that frontier as a line", () => {
    // Bug: an unclaimed neighbour read as more of the realm, so early realms have no edge and no frontier.
    const grid = sea(20, 10);
    paint(grid, 0, 0, 19, 9);
    holdLand(grid, [village(grid, "a", 2, 2, 3)], new Float32Array(grid.height.length));
    const year = Int8Array.from(grid.realm, (_, i) => (i % grid.cols < 10 ? 0 : 15));
    const edge = edgeFor(grid, year);
    expect(edge[5 * grid.cols + 9]).toBe(0);
    expect(edge[5 * grid.cols + 10]).toBe(0);
    expect(edge[5 * grid.cols + 2]).toBeGreaterThan(0);
    expect(borderChains(grid, year).map((c) => [c.lo, c.hi, c.n])).toEqual([[0, 15, 0]]);
    // A year's realm map says nobody with -1, which is still dry land with an edge.
    const unclaimed = year.map((r) => (r === 15 ? -1 : r));
    expect(edgeFor(grid, unclaimed)).toEqual(edge);
    expect(grid.realm.every((r) => r === 0)).toBe(true);
  });
});
