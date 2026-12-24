// What each edge of the wall graph does (#1465), in one table, so no reader of `layers.walls` decides it alone.
// Light follows sight (one occluder set, `lib/battlemap/occlusion.ts`), so it has no column of its own. Doors are not
// here: they block while shut, cut a room and are ways, by their own rule.

import { BOUND_KINDS, type BoundKind, type EdgeSegType, type WallEdge } from "../../../types/dungeonMap.types.ts";

/** `true` blocks a walk, blocks sight, or cuts a room. */
export interface EdgeRule {
  walk: boolean;
  sight: boolean;
  room: boolean;
}

export const EDGE_RULES: Record<Exclude<EdgeSegType, "doorClosed" | "doorOpen">, EdgeRule> = {
  wall: { walk: true, sight: true, room: true },
  sluice: { walk: true, sight: true, room: true },
  // A walk goes through its bars, as it always has.
  grate: { walk: false, sight: false, room: true },
  fence: { walk: true, sight: false, room: false },
  hedge: { walk: true, sight: true, room: false },
  cliff: { walk: true, sight: false, room: false },
  // Water stays walkable; whether a character jumps in is the DM's call.
  pier: { walk: false, sight: false, room: false },
};

/** A fence, hedge, cliff or pier edge: a line that stands outdoors and is not a wall. */
export const isBound = (type: EdgeSegType): type is BoundKind => (BOUND_KINDS as readonly string[]).includes(type);

/** The walls that can close a room: everything but bounds. */
export function roomWalls(walls: Record<string, WallEdge>): Record<string, WallEdge> {
  return Object.fromEntries(Object.entries(walls).filter(([, wall]) => !isBound(wall.type)));
}
