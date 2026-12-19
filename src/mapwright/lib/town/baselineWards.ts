/*
 * The wards of a painted town (#1456, baseline.ts). A ward is the region of the nearest seed, so a keep the paint
 * re-sited or a slum seed it drowned changes the kind of every lot within a ward's reach of it, 200 m and more past
 * the brush. A lot beyond the reach keeps the ward the baseline gave it; the painted run's wards are kept where the
 * paint reaches.
 */
import { ringCentroid } from "@/mapwright/lib/town/geom";
import type { Block, Lot, Ward } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

interface Districts {
  wards: Ward[];
  lots: Lot[];
  blocks: Block[];
}

export function weaveWards(plain: Districts, painted: Districts, near: (p: Point) => boolean): Districts {
  const farLot = new Map(plain.lots.filter((lot) => !near(ringCentroid(lot.ring))).map((lot) => [lot.id, lot.ward]));
  const farBlock = new Map(plain.blocks.filter((block) => !near(ringCentroid(block.ring))).map((block) => [block.id, block.ward]));
  const lots = painted.lots.map((lot): Lot => (farLot.has(lot.id) ? { ...lot, ward: farLot.get(lot.id) ?? null } : lot));
  const blocks = painted.blocks.map((block): Block => (farBlock.has(block.id) ? { ...block, ward: farBlock.get(block.id) ?? null } : block));
  const used = new Set([...lots, ...blocks].map((x) => x.ward));
  const mine = new Set([...painted.lots.filter((lot) => !farLot.has(lot.id)), ...painted.blocks.filter((block) => !farBlock.has(block.id))].map((x) => x.ward));
  const theirs = plain.wards.filter((ward) => used.has(ward.id) || !near(ward.seed));
  const own = new Set(theirs.map((ward) => ward.id));
  const wards = [...theirs, ...painted.wards.filter((ward) => !own.has(ward.id) && (mine.has(ward.id) || near(ward.seed)))];
  return { wards, lots, blocks };
}
