// The phone battle map's move maths (#1125 decision 14): where a tap lands, what the move costs against the
// character's speed, the way round walls, who is up before them, and how to pan so a token sits in the middle. Pure;
// the view wires it. A player's counter warns and never refuses ("the DM is never blocked"), so nothing here says no.

import {
  moveLabel,
  OPEN_GROUND,
  planMove,
  snapAnchor,
  speedState,
  stepStates,
  type Cell,
  type MovePlan,
  type MoveTerrain,
  type SpeedState,
} from "@/lib/battlemap/movement";
import { coverCells, pathTo, slowSpaces, type ReachCreature, type ReachInput, type ReachResult } from "@/rules/fight/terrain/reach";
import { lineIsOpen } from "@/rules/fight/terrain/walk";
import type { RulesetKey } from "@/types/ruleset.types";
import type { PathLine } from "@/components/encounters/play/PlayMovePath.vue";
import type { RunCombatant } from "@/types/encounter.types";

/** The grid square (fractional, in image cells) under a pointer on the map host. */
export function pointerToCell(
  pointer: { clientX: number; clientY: number },
  hostRect: { left: number; top: number },
  origin: { x: number; y: number },
  cellPx: number,
): Cell {
  return { x: (pointer.clientX - hostRect.left - origin.x) / cellPx, y: (pointer.clientY - hostRect.top - origin.y) / cellPx };
}

export interface OwnMove {
  plan: MovePlan;
  line: PathLine;
  /** Where the last step lands against the speed, which tints the sheet's feet. */
  state: SpeedState;
  /** "20 of 30 ft": the turn's total so far against the speed, or plain feet when no speed is known. */
  feetText: string;
  /** The same text the DM's path carries ("40 ft · a Dash"), for a screen reader. */
  label: string;
}

/**
 * The move that tapping `pointer` would make for a token at `from`, or null when it snaps back to the square it
 * stands on. `usedFeet` is what this turn has already spent; `speed` null means nothing on the sheet says, so the
 * feet show with no Dash colouring.
 */
export function ownMove(input: {
  instanceId: string;
  from: Cell;
  footprint: number;
  pointer: Cell;
  speed: number | null;
  usedFeet: number;
}): OwnMove | null {
  const { instanceId, from, footprint, pointer, speed, usedFeet } = input;
  return moveTo({ instanceId, from, footprint, to: snapAnchor(pointer, footprint), speed, usedFeet });
}

/** The same, for a square already snapped (a dragged token's preview). */
export function moveTo(input: {
  instanceId: string;
  from: Cell;
  footprint: number;
  to: Cell;
  speed: number | null;
  usedFeet: number;
  /** The squares between, when the way bends. */
  via?: readonly Cell[];
  /** What a way on foot crosses: difficult ground, and the walls it squeezes past. Going straight over it all pays for neither. */
  onFoot?: MoveTerrain;
}): OwnMove | null {
  const { instanceId, from, footprint, to, speed, usedFeet, via, onFoot = OPEN_GROUND } = input;
  const plan = planMove({ from, to, via, footprint, terrain: onFoot });
  if (plan.steps.length === 0) return null;
  const states: SpeedState[] = speed === null ? plan.steps.map((): SpeedState => "within") : stepStates(plan, usedFeet, speed);
  const total = usedFeet + plan.feet;
  return {
    plan,
    line: { id: instanceId, footprint, from, to, steps: plan.steps.map((s) => s.to), states },
    state: speed === null ? "within" : speedState(total, speed),
    feetText: speed === null ? `${total} ft` : `${total} of ${speed} ft`,
    label: moveLabel(plan, usedFeet, speed),
  };
}

/** What the player's own map knows about the ground and who stands on it (#1479). */
export interface OwnGround {
  /** Something that stops a step is drawn, or the party knows of impassable ground. A map with neither has no way round, only feet to count. */
  drawn: boolean;
  terrain: ReachInput["terrain"];
  mover: ReachInput["mover"];
  /** Only creatures the player is shown by name: one they are not must not bend their path. */
  others: readonly ReachCreature[];
  ruleset: RulesetKey;
  /** The search from where the token stands, past `others`; asked only when the straight line is not open. */
  reach: (others: readonly ReachCreature[]) => ReachResult;
}

export interface OwnChoice {
  /** The move as it goes on foot: the straight line, or the way round. Null when there is no way on foot. */
  walk: OwnMove | null;
  /** Straight there, offered beside `walk` when something is in the way: for flying, jumping, climbing, teleporting. */
  straight: OwnMove | null;
}

/**
 * The moves a player's token is offered to `to`, or null when it stands there already. A way on foot pays for
 * difficult ground (#1480) and for the spaces of other creatures that count as such; `ground` null knows of neither.
 */
export function ownChoice(input: {
  instanceId: string;
  from: Cell;
  footprint: number;
  to: Cell;
  speed: number | null;
  usedFeet: number;
  ground: OwnGround | null;
}): OwnChoice | null {
  const { ground, ...move } = input;
  const straight = moveTo(move);
  if (!straight) return null;
  if (!ground) return { walk: straight, straight: null };
  const { terrain, mover, ruleset } = ground;
  // Difficult ground does not stack with itself, so a creature standing in it adds nothing.
  const onFoot: MoveTerrain = {
    difficult: new Set([...terrain.difficult, ...slowSpaces(mover, ground.others, ruleset)]),
    walls: terrain.blocking,
  };
  if (!ground.drawn) return { walk: moveTo({ ...move, onFoot }), straight: null };
  // Who stands on the square aimed at does not bar the way to it: moving onto them stays the player's call.
  const aimed = new Set(coverCells(move.to, move.footprint).map((c) => `${c.x},${c.y}`));
  const others = ground.others.filter((o) => !coverCells(o.anchor, o.footprint).some((c) => aimed.has(`${c.x},${c.y}`)));
  const steps = straight.plan.steps.map((s) => s.to);
  if (lineIsOpen({ mover: { ...mover, anchor: move.from }, steps, terrain, others, ruleset })) {
    return { walk: moveTo({ ...move, onFoot }), straight: null };
  }
  const path = pathTo(ground.reach(others), { x: Math.floor(move.to.x), y: Math.floor(move.to.y) });
  const walk = path ? moveTo({ ...move, via: path.slice(1, -1), onFoot }) : null;
  return { walk, straight };
}

/** The pan that puts the middle of a token at the middle of the host, given where the grid sits now. */
export function panToCentre(input: {
  hostW: number;
  hostH: number;
  origin: { x: number; y: number };
  cellPx: number;
  pan: { x: number; y: number };
  at: Cell;
  footprint: number;
}): { x: number; y: number } {
  const { hostW, hostH, origin, cellPx, pan, at, footprint } = input;
  const mid = footprint / 2;
  return {
    x: pan.x + hostW / 2 - (origin.x + (at.x + mid) * cellPx),
    y: pan.y + hostH / 2 - (origin.y + (at.y + mid) * cellPx),
  };
}

/**
 * The creature that acts just before `ownId` in the initiative order, by name, for "You're after the ogre". Only a
 * revealed one is named (an unseen or hidden combatant's name is the DM's to give), and null when the player is not
 * in the order or alone in it.
 */
export function actsBefore(sorted: readonly RunCombatant[], ownId: string): string | null {
  const at = sorted.findIndex((c) => c.instance_id === ownId);
  if (at < 0 || sorted.length < 2) return null;
  const before = sorted[(at - 1 + sorted.length) % sorted.length];
  return (before.reveal_state ?? "revealed") === "revealed" ? before.name : null;
}
