/*
 * The border forts: one on the line a province was fought over, where a road or a pass or a river crossing makes it
 * worth holding. A fort is placed beside what the land already has and nothing is routed to it: roads, settlements,
 * rivers and the coast are read, never written.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { fortName } from "@/mapwright/lib/land/names";
import { colOf, latticeOf, nodeOf, nodeX, nodeY, onRiver, onSheet, rowOf, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import { passReach } from "@/mapwright/lib/land/passes";
import type { FortAsk } from "@/mapwright/lib/land/story";
import type { LandFort, LandGrid, LandPass, LandRoad, LandRuin, LandSettlement } from "@/mapwright/public/land";
import type { Seed } from "@/mapwright/public/types";

/** Ridge above which there is no building, but at a pass. */
const STEEP = 0.6;
/** Nodes a fort keeps from a settlement (less when there is nowhere else), from a pass or ruin, and from a fort. */
const FROM_SETTLEMENT = 4;
const FROM_SETTLEMENT_PRESSED = 2;
const FROM_MARK = 2;
const FROM_FORT = 8;
const ST_FORT = stage("land.history.fort");

export interface FortLand {
  grid: LandGrid;
  seed: Seed;
  riverFlow: Float32Array;
  settlements: readonly LandSettlement[];
  roads: readonly LandRoad[];
  passes: readonly LandPass[];
  ruins: readonly LandRuin[];
}

/** The forts in the order asked (the story's), each written onto its event. */
export function fortsOf(land: FortLand, asks: readonly FortAsk[]): LandFort[] {
  const { grid, seed, riverFlow } = land;
  const { cols, rows, ridge } = grid;
  const road = new Uint8Array(cols * rows);
  for (const r of land.roads) for (const [x, y] of r.points) road[nodeOf(grid, x, y)] = 1;
  const pass = passReach(grid, land.passes);
  const settlements = land.settlements.map((s) => nodeOf(grid, s.x, s.y));
  const marks = [...land.passes, ...land.ruins].map((m) => nodeOf(grid, m.x, m.y));
  const placed: number[] = [];
  const taken = new Set<string>();
  const forts: LandFort[] = [];

  const near = (i: number, others: readonly number[], nodes: number): boolean =>
    others.some((o) => {
      const dc = colOf(grid, o) - colOf(grid, i);
      const dr = rowOf(grid, o) - rowOf(grid, i);
      return dc * dc + dr * dr < nodes * nodes;
    });
  const around = (i: number, has: (n: number) => boolean): boolean => {
    for (let r = rowOf(grid, i) - 1; r <= rowOf(grid, i) + 1; r++) {
      for (let c = colOf(grid, i) - 1; c <= colOf(grid, i) + 1; c++) {
        if (r >= 0 && r < rows && c >= 0 && c < cols && has(r * cols + c)) return true;
      }
    }
    return false;
  };

  for (const ask of asks) {
    let midC = 0;
    let midR = 0;
    for (const i of ask.line) {
      midC += colOf(grid, i) / ask.line.length;
      midR += rowOf(grid, i) / ask.line.length;
    }
    let best = -1;
    let bestScore = -Infinity;
    // The line's nodes are cell nodes, so they are all dry land.
    for (const clear of [FROM_SETTLEMENT, FROM_SETTLEMENT_PRESSED]) {
      for (const i of ask.line) {
        if (onRiver(riverFlow, i) || (ridge[i] > STEEP && pass[i] === 0)) continue;
        if (!onSheet(grid, i, SHEET_INSET + 1)) continue;
        if (near(i, settlements, clear) || near(i, marks, FROM_MARK) || near(i, placed, FROM_FORT)) continue;
        const dc = colOf(grid, i) - midC;
        const dr = rowOf(grid, i) - midR;
        const [ix, iy] = latticeOf(grid, i);
        const score =
          (around(i, (n) => road[n] === 1) ? 3 : 0) +
          2 * pass[i] +
          (around(i, (n) => onRiver(riverFlow, n)) ? 1.5 : 0) -
          2 * ridge[i] -
          0.03 * Math.sqrt(dc * dc + dr * dr) +
          0.2 * rand01(seed, ST_FORT, ix, iy);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best >= 0) break;
    }
    if (best < 0) continue;
    placed.push(best);
    const [ix, iy] = latticeOf(grid, best);
    const fort: LandFort = {
      id: `f-${ix}-${iy}`,
      x: nodeX(grid, best),
      y: nodeY(grid, best),
      name: fortName(seed, ix, iy, taken),
      born: ask.born,
      ...(ask.ruined !== undefined && { ruined: ask.ruined }),
    };
    ask.event.fort = fort.id;
    forts.push(fort);
  }
  return forts;
}
