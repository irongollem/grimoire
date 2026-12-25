// A person walking their own token over a map's drawing (#1479): the ground `reachable` searches, built one way for
// the Explore map, the solo fight and the player's battle map, and the test for whether a straight line is open.
// Only the drawing the caller was given is read here; nothing is fetched.

import type { Cell } from "../../../lib/battlemap/movement.ts";
import type { Occluders } from "../../../lib/battlemap/occlusion.ts";
import type { MonsterSize } from "../../../types/monster.types.ts";
import type { RulesetKey } from "../../../types/ruleset.types.ts";
import { blocksPassage, canStep, coverCells, reachable, type ReachCreature, type ReachInput, type ReachResult } from "./reach.ts";

export interface WalkGround {
  /** The map's drawing with its doors as they stand, or null when there is none. */
  occluders: Occluders | null;
  bounds: ReachInput["terrain"]["bounds"];
  /** Difficult ground, `"x,y"`; none when the caller knows of none. */
  difficult?: ReadonlySet<string>;
  /** Squares a zone closes to a walk, `"x,y"` (#1482). */
  impassable?: ReadonlySet<string>;
  /** The squares the picture shows no ground on, read only where nothing is drawn. */
  pictureVoid?: () => ReadonlySet<string> | null;
}

/** Nothing drawn that stops a walk: no wall, no door, no barrier, no rock. */
export function nothingDrawn(occluders: Pick<Occluders, "blocking" | "solid"> | null): boolean {
  return occluders === null || (occluders.blocking.length === 0 && occluders.solid.size === 0);
}

/** The bounds of a map that many squares wide and high. */
export function gridBounds(grid: { cols: number; rows: number }): ReachInput["terrain"]["bounds"] {
  return { minX: 0, minY: 0, maxX: grid.cols - 1, maxY: grid.rows - 1 };
}

/** The size a footprint in squares stands for, for the rules on moving round other creatures. */
export function sizeOfFootprint(footprint: number): MonsterSize {
  if (footprint < 1) return "tiny";
  if (footprint >= 4) return "gargantuan";
  return footprint >= 3 ? "huge" : footprint >= 2 ? "large" : "medium";
}

export function walkTerrain(ground: WalkGround): ReachInput["terrain"] {
  const { occluders, bounds, difficult, impassable, pictureVoid } = ground;
  const drawnSolid = occluders ? occluders.solid : new Set<string>();
  return {
    difficult: difficult ?? new Set<string>(),
    blocking: occluders ? occluders.blocking : [],
    solid: (nothingDrawn(occluders) ? pictureVoid?.() : null) ?? drawnSolid,
    impassable,
    bounds,
  };
}

/** Where a walker can get to over this ground within `budgetFeet`. */
export function walkReach(input: {
  mover: ReachInput["mover"];
  budgetFeet: number;
  ground: WalkGround;
  others?: readonly ReachCreature[];
  ruleset: RulesetKey;
}): ReachResult {
  const { mover, budgetFeet, ground, others = [], ruleset } = input;
  return reachable({ mover, budgetFeet, terrain: walkTerrain(ground), others, ruleset });
}

/** Whether every step of a straight line can be taken: the ground allows it and nobody who bars the way is in it. */
export function lineIsOpen(input: {
  mover: ReachInput["mover"] & { anchor: Cell };
  steps: readonly Cell[];
  terrain: ReachInput["terrain"];
  others: readonly ReachCreature[];
  ruleset: RulesetKey;
}): boolean {
  const { mover, steps, terrain, others, ruleset } = input;
  const barred = new Set(
    others
      .filter((o) => blocksPassage(mover, o, ruleset))
      .flatMap((o) => coverCells(o.anchor, o.footprint).map((c) => `${c.x},${c.y}`)),
  );
  let at = mover.anchor;
  for (const to of steps) {
    if (!canStep(at, to, mover.footprint, terrain)) return false;
    if (coverCells(to, mover.footprint).some((c) => barred.has(`${c.x},${c.y}`))) return false;
    at = to;
  }
  return true;
}
