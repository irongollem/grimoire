/*
 * The shape of a recipe's hand-drawn features (#1456). A feature that is not whole is dropped, never repaired, so the
 * generator only meets sound ones; the rest of the recipe is not touched by one that is bad.
 */
import {
  MAX_BRIDGE_SPAN,
  MAX_DRAWN_BRIDGES,
  MAX_DRAWN_DISTRICTS,
  MAX_DRAWN_POINTS,
  MAX_DRAWN_ROADS,
  MAX_DRAWN_WALLS,
  MAX_RECIPE_DRAWN_POINTS,
} from "@/mapwright/public/drawnLimits";
import { MAX_TEXT, isPoint, isText } from "@/mapwright/public/lockShape";
import {
  DRAWN_ROAD_CLASSES,
  DRAWN_WALL_KINDS,
  type Drawn,
  type DrawnBridge,
  type DrawnDistrict,
  type DrawnRoad,
  type DrawnWall,
  type Point,
} from "@/mapwright/public/types";

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isOneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => (list as readonly unknown[]).includes(v);

/** At least `min` points, at most the limit, all sound. */
function isPath(v: unknown, min: number): v is Point[] {
  return Array.isArray(v) && v.length >= min && v.length <= MAX_DRAWN_POINTS && v.every(isPoint);
}

/** A line that goes somewhere: not every point one spot. */
const travels = (points: readonly Point[]) => points.some(([x, y]) => x !== points[0][0] || y !== points[0][1]);

function isRoad(v: unknown): v is DrawnRoad {
  return isObject(v) && isText(v.id) && isOneOf(v.class, DRAWN_ROAD_CLASSES) && isPath(v.points, 2) && travels(v.points);
}

function isWall(v: unknown): v is DrawnWall {
  return (
    isObject(v) &&
    isText(v.id) &&
    isOneOf(v.kind, DRAWN_WALL_KINDS) &&
    typeof v.closed === "boolean" &&
    isPath(v.points, v.closed ? 3 : 2) &&
    travels(v.points)
  );
}

function isBridge(v: unknown): v is DrawnBridge {
  if (!isObject(v) || !isText(v.id) || !isPoint(v.from) || !isPoint(v.to)) return false;
  const dx = v.to[0] - v.from[0];
  const dy = v.to[1] - v.from[1];
  const span = Math.sqrt(dx * dx + dy * dy);
  return span > 0 && span <= MAX_BRIDGE_SPAN;
}

/** The name as it is kept: trimmed, and never empty. */
const nameOf = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" && v.length <= MAX_TEXT ? v.trim() : null);

function asDistrict(v: unknown): DrawnDistrict | null {
  if (!isObject(v) || !isText(v.id) || !isPath(v.ring, 3) || !travels(v.ring)) return null;
  const name = nameOf(v.name);
  return name === null ? null : { id: v.id, name, ring: v.ring };
}

/** The sound features of a list, the first of an id only, up to the count, spending the shared point budget. */
function take<T extends { id: string }>(raw: unknown, as: (v: unknown) => T | null, max: number, size: (t: T) => number, budget: { left: number }): T[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    const feature = as(item);
    if (feature === null || seen.has(feature.id) || out.length >= max) continue;
    const cost = size(feature);
    if (cost > budget.left) continue;
    budget.left -= cost;
    seen.add(feature.id);
    out.push(feature);
  }
  return out;
}

const whole = <T>(guard: (v: unknown) => v is T) => (v: unknown): T | null => (guard(v) ? v : null);

/** A recipe's `drawn`, or undefined when nothing sound was drawn, so a recipe without any reads as it always did. */
export function parseDrawn(raw: unknown): Drawn | undefined {
  if (!isObject(raw)) return undefined;
  const budget = { left: MAX_RECIPE_DRAWN_POINTS };
  const drawn: Drawn = {
    roads: take(raw.roads, whole(isRoad), MAX_DRAWN_ROADS, (r) => r.points.length, budget),
    walls: take(raw.walls, whole(isWall), MAX_DRAWN_WALLS, (w) => w.points.length, budget),
    bridges: take(raw.bridges, whole(isBridge), MAX_DRAWN_BRIDGES, () => 2, budget),
    districts: take(raw.districts, asDistrict, MAX_DRAWN_DISTRICTS, (d) => d.ring.length, budget),
  };
  return drawn.roads.length + drawn.walls.length + drawn.bridges.length + drawn.districts.length > 0 ? drawn : undefined;
}
