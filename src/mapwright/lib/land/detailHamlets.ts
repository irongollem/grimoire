/*
 * What a position is worth to a hamlet, 0 to 1 (0 is never). A pure function of the position, so it does not change
 * with the width of the view: a hamlet is decided by this and a density, and only the density moves.
 */
import { BIOME_INDEX } from "@/mapwright/lib/land/biome";
import type { LandGround } from "@/mapwright/lib/land/ground";
import { isLand, nodeOf, onRiver } from "@/mapwright/lib/land/nodes";
import { lockedHeight } from "@/mapwright/lib/land/detailCoast";
import { DETAIL_LOD } from "@/mapwright/lib/land/detailParams";
import { MOUNTAIN_RIDGE } from "@/mapwright/lib/land/sites";
import { regionShape } from "@/mapwright/lib/land/regionShape";
import type { LandModel } from "@/mapwright/public/land";

const BASE_WORTH = 0.55;
const RIVER_BONUS = 0.35;
const COAST_BONUS = 0.15;
const WOOD_COST = 0.25;
const COLD_COST = 0.3;
const DESERT_COST = 0.4;
const COLD = 0.25;

export function hamletQuality(model: LandModel, ground: LandGround, riverFlow: Float32Array, x: number, y: number): number {
  const { grid } = model;
  const here = ground.sample(x, y, DETAIL_LOD);
  if (lockedHeight(regionShape(model).height(x, y), here.height) <= 0 || here.ridge >= MOUNTAIN_RIDGE || here.biome === BIOME_INDEX.ice) return 0;
  const node = nodeOf(grid, x, y);
  const river = onRiver(riverFlow, node);
  let worth = BASE_WORTH;
  if (river) worth += RIVER_BONUS;
  const { cols } = grid;
  const coast = [node - 1, node + 1, node - cols, node + cols].some((n) => n >= 0 && n < grid.height.length && !isLand(grid, n));
  if (coast) worth += COAST_BONUS;
  if (here.cover !== 0) worth -= WOOD_COST;
  if (here.warmth < COLD) worth -= COLD_COST;
  if (here.biome === BIOME_INDEX.sand && !river) worth -= DESERT_COST;
  return Math.max(0, Math.min(1, worth));
}
