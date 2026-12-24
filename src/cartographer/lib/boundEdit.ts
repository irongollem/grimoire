// What the wall tools and Select do to a bound (fence, hedge, cliff, pier edge; #1465) that they do not do to a wall:
// which set it is drawn in, which side a cliff's drop or a pier's water lies on, and turning that side round.

import { boundMaterial } from "@/cartographer/public/lib/siteCutMaterials";
import { isBound } from "@/cartographer/public/lib/edgeRules";
import type { PaintedWallKind } from "@/cartographer/lib/paintOps";
import type { CellEdge } from "@/lib/map/edges";
import type { EdgeSegType, WallEdge } from "@/types/dungeonMap.types";

export interface EdgePack {
  packId: string;
  packVersion: number;
}

/**
 * The set a new edge is recorded against. A bound takes its own set whatever the brush holds, so a hedge in a dungeon
 * map is still a hedge; with none of its sets published it takes the brush's, like a wall.
 */
export function edgePack(
  kind: PaintedWallKind,
  packs: ReadonlyArray<{ pack_id: string; pack_version: number }>,
  active: EdgePack,
): EdgePack {
  if (!isBound(kind)) return active;
  // Every pack offered to the brush is usable; the campaign's own have uuid ids, so none can pass for a library set.
  const material = boundMaterial(kind, packs.map(({ pack_id, pack_version }) => ({ pack_id, pack_version, status: "published" as const })));
  return material ? { packId: material.pack_id, packVersion: material.pack_version } : active;
}

/** Whether a kind has a side: a cliff drops to one, a pier has its water on one. */
export function isSided(type: EdgeSegType): boolean {
  return type === "cliff" || type === "pier";
}

/**
 * Whether a sided bound painted on a grid edge is flipped. The square under the pointer is the high ground (or the
 * pier), so the low side is the other one. Unflipped, the low side of `"x,y:N"` is south and of `"x,y:W"` is west.
 */
export function flipsAway(edge: CellEdge): boolean {
  return edge.side === "N" || edge.side === "E";
}

/** A grid-line edge named from the square on the pointer's side of it, for a run whose edges carry no pointer. */
export function edgeFacing(edge: CellEdge, pointer: readonly [number, number]): CellEdge {
  if (edge.side === "N" && pointer[1] < edge.y) return { x: edge.x, y: edge.y - 1, side: "S" };
  if (edge.side === "W" && pointer[0] < edge.x) return { x: edge.x - 1, y: edge.y, side: "E" };
  return edge;
}

/** `walls` with the side of every sided bound among `keys` turned round; null when there is none. */
export function flipSides(walls: Record<string, WallEdge>, keys: readonly string[]): Record<string, WallEdge> | null {
  const sided = keys.filter((key) => walls[key] !== undefined && isSided(walls[key].type));
  if (sided.length === 0) return null;
  const next = { ...walls };
  for (const key of sided) {
    const { flip, ...wall } = next[key];
    next[key] = flip ? wall : { ...wall, flip: true };
  }
  return next;
}

export interface PickedKind {
  /** The one kind every picked segment shares, when it is worth naming; a wall or a door is just "Wall". */
  kind?: Exclude<PaintedWallKind, "wall">;
  /** The pick holds a cliff or a pier edge. */
  flippable?: true;
}

export function pickedKind(types: readonly EdgeSegType[]): PickedKind {
  const first = types[0];
  const shared = first !== undefined && types.every((type) => type === first) ? first : undefined;
  return {
    ...(shared && shared !== "wall" && shared !== "doorClosed" && shared !== "doorOpen" ? { kind: shared } : {}),
    ...(types.some(isSided) ? { flippable: true as const } : {}),
  };
}
