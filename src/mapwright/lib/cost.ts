/*
 * What a step over the ground costs, as data, so that a road or a river can be asked for across the worker
 * boundary. A generator that needs more (discounting a road already built) wraps the CostField.
 */
import { stepOf } from "@/mapwright/lib/lattice";
import type { CostField } from "@/mapwright/lib/path";
import type { Terrain } from "@/mapwright/lib/terrain";

export interface CostSpec {
  /** Added multiplier per metre of height gained or lost per metre walked. */
  slope: number;
  /** Extra per metre climbed per metre walked; rivers set it high. */
  uphill?: number;
  /** Added multiplier for a step that ends under water; null blocks it. */
  water: number | null;
  /** Added multiplier for a step that ends in closed forest. */
  cover: number;
}

/** sqrt(2): the length of a diagonal step. */
const DIAGONAL = 1.4142135623730951;

export function terrainCost(terrain: Terrain, spec: CostSpec, lod: number): CostField {
  const step = stepOf(lod);
  const nodes = new Map<number, { height: number; cover: number }>();

  function node(ix: number, iy: number) {
    // Injective over the lattice findPath searches, which stays within 2^25 of the origin.
    const key = (iy + 33554432) * 67108864 + (ix + 33554432);
    let known = nodes.get(key);
    if (!known) {
      const x = ix * step;
      const y = iy * step;
      known = spec.cover === 0 ? { height: terrain.height(x, y, lod), cover: 0 } : terrain.at(x, y, lod);
      nodes.set(key, known);
    }
    return known;
  }

  return (ax, ay, bx, by) => {
    const from = node(ax, ay);
    const to = node(bx, by);
    if (to.height < 0 && spec.water === null) return Infinity;
    const run = ax !== bx && ay !== by ? step * DIAGONAL : step;
    const grade = (to.height - from.height) / run;
    let multiplier = 1 + spec.slope * Math.abs(grade) + spec.cover * to.cover;
    if (grade > 0) multiplier += (spec.uphill ?? 0) * grade;
    if (to.height < 0) multiplier += spec.water ?? 0;
    return multiplier;
  };
}
