// Flanking (DMG 2014 ch. 8 "Flanking", an optional rule; #911 wave 10b): a creature has advantage on melee attack rolls against
// an enemy when it and an ally of its, who is not incapacitated and can see the enemy, are on opposite sides or opposite corners
// of the enemy's space, each within 5 feet of it. Pure and edge-importable (relative `.ts` imports only), beside `withinFiveFeet`
// and `rangedAttackFacts`: it reports a fact of the roll, and `attackRollMode` turns the fact into advantage once, with every other source.
//
// Geometry is in cell units, y down, as in `sight.ts`. The book draws it on a grid of Medium creatures ("opposite sides or
// opposite corners"); for a larger creature, on either side or both, the same words mean the line between the two centres
// crosses the enemy's space and leaves it by the face (or corner) opposite the one it came in by. A line that only cuts a
// corner off (in by the left face, out by the top one) is not opposite, and a line that only brushes a corner crosses nothing.

import { hasCondition, isIncapacitated } from "../../conditions.ts";
import { combatantFootprint } from "../../../lib/battlemap/tokenFootprint.ts";
import { clearLine, type Occluders } from "../../../lib/battlemap/occlusion.ts";
import type { RunCombatant } from "../../../types/encounter.types.ts";
import { areHostile, isHostileTo, type FactionSides } from "../sides.ts";
import { distanceFeet, type Box } from "./sight.ts";

const EPS = 1e-9;

type Face = "left" | "right" | "top" | "bottom";
const OPPOSITE: Record<Face, Face> = { left: "right", right: "left", top: "bottom", bottom: "top" };

const centreOf = (b: Box): [number, number] => [b.anchor.x + b.footprint / 2, b.anchor.y + b.footprint / 2];

/** The faces of `enemy` a point on its boundary lies on: two at a corner, one on a side. */
function facesAt(enemy: Box, x: number, y: number): Face[] {
  const faces: Face[] = [];
  if (Math.abs(x - enemy.anchor.x) < EPS) faces.push("left");
  if (Math.abs(x - (enemy.anchor.x + enemy.footprint)) < EPS) faces.push("right");
  if (Math.abs(y - enemy.anchor.y) < EPS) faces.push("top");
  if (Math.abs(y - (enemy.anchor.y + enemy.footprint)) < EPS) faces.push("bottom");
  return faces;
}

/**
 * Whether the line from the centre of `a` to the centre of `b` crosses the space of `enemy` from one face (or corner) to the
 * opposite one. Both centres lie outside the space, so the line enters it once and leaves it once.
 */
export function oppositeAcross(a: Box, b: Box, enemy: Box): boolean {
  const [ax, ay] = centreOf(a);
  const [bx, by] = centreOf(b);
  const dx = bx - ax;
  const dy = by - ay;
  // Liang-Barsky against the closed box: the parameters at which the segment enters and leaves it.
  let t0 = 0;
  let t1 = 1;
  const x0 = enemy.anchor.x;
  const y0 = enemy.anchor.y;
  const x1 = x0 + enemy.footprint;
  const y1 = y0 + enemy.footprint;
  const clip = (d: number, lo: number, hi: number, o: number): boolean => {
    if (Math.abs(d) < EPS) return o >= lo - EPS && o <= hi + EPS;
    const ta = (lo - o) / d;
    const tb = (hi - o) / d;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    return true;
  };
  if (!clip(dx, x0, x1, ax) || !clip(dy, y0, y1, ay)) return false;
  // A line that misses the space, or only touches a corner, has no entry and exit on opposite faces, so it needs no case of its own.
  const entry = facesAt(enemy, ax + dx * t0, ay + dy * t0);
  const exit = facesAt(enemy, ax + dx * t1, ay + dy * t1);
  return entry.some((face) => exit.includes(OPPOSITE[face]));
}

/** Two creatures flank `enemy`: each within 5 feet of it, and on opposite sides or corners of its space. */
export function flankEnemy(a: Box, b: Box, enemy: Box): boolean {
  return distanceFeet(a, enemy) <= 5 && distanceFeet(b, enemy) <= 5 && oppositeAcross(a, b, enemy);
}

export interface FlankingInput {
  attacker: RunCombatant;
  target: RunCombatant;
  /** Everyone in the fight; creatures with no place on the map or at 0 hit points are ignored. */
  combatants: readonly RunCombatant[];
  factions: FactionSides;
  /** The map's walls, closed doors and rock, so an ally behind a wall does not flank; null when none have been read (open ground). */
  occluders: Occluders | null;
}

const boxOf = (c: RunCombatant, anchor: { x: number; y: number }): Box => ({ anchor, footprint: combatantFootprint(c) });

/**
 * The ally that flanks `target` with the attacker, or null: none stands opposite, or the attacker or the target has no place on
 * the map, so nothing is claimed (the caller offers the choice instead). An ally is a creature the attacker does not fight, who
 * does fight the target (a bystander of a third faction flanks for nobody); it must be able to act (not incapacitated) and see
 * the enemy (not Blinded, with no wall between). The first such ally in the fight's order is named.
 */
export function flankingAlly(input: FlankingInput): RunCombatant | null {
  const { attacker, target } = input;
  if (!attacker.position || !target.position) return null;
  if (!isHostileTo(attacker, target, input.factions)) return null;
  const mine = boxOf(attacker, attacker.position);
  const enemy = boxOf(target, target.position);
  for (const c of input.combatants) {
    if (c.instance_id === attacker.instance_id || c.instance_id === target.instance_id) continue;
    if (!c.position || c.hp <= 0) continue;
    if (areHostile(input.factions, attacker.faction_id, c.faction_id)) continue;
    if (!isHostileTo(c, target, input.factions)) continue;
    if (isIncapacitated(c.conditions) || hasCondition(c.conditions, "Blinded")) continue;
    const there = boxOf(c, c.position);
    if (!flankEnemy(mine, there, enemy)) continue;
    if (input.occluders !== null) {
      const [cx, cy] = centreOf(there);
      const [ex, ey] = centreOf(enemy);
      if (!clearLine(input.occluders, cx, cy, ex, ey)) continue;
    }
    return c;
  }
  return null;
}

/**
 * What the Flanking rule says of one melee attack, for the table that has the rule on (`attackRollMode`'s `flanking`): the ally the
 * map shows opposite the attacker, "unknown" when the attacker or the enemy has no place on the map (the person is offered the
 * advantage to tick instead), or undefined when the map shows no one there. A table with the rule off never asks.
 */
export function flankingOffer(input: FlankingInput): { ally: string } | "unknown" | undefined {
  if (!input.attacker.position || !input.target.position) return "unknown";
  const ally = flankingAlly(input);
  return ally === null ? undefined : { ally: ally.name };
}
