/*
 * The rules of drawing roads, walls, bridges and districts by hand (#1456): what a gesture makes, what may not be
 * made and why, and what a tap lands on. Pure; `useMapDraw` holds the session. Metres throughout.
 */
import { insideRings } from "@/mapwright/lib/ink/inkGeometry";
import { nearestOnSegment, simplifyLine } from "@/mapwright/lib/polyline";
import {
  MAX_BRIDGE_SPAN,
  MAX_DRAWN_BRIDGES,
  MAX_DRAWN_DISTRICTS,
  MAX_DRAWN_POINTS,
  MAX_DRAWN_ROADS,
  MAX_DRAWN_WALLS,
  MAX_RECIPE_DRAWN_POINTS,
} from "@/mapwright/public/drawnLimits";
import type { Drawn, DrawnBridge, DrawnDistrict, DrawnRoad, DrawnWall, Point } from "@/mapwright/public/types";

export type DrawKind = "road" | "wall" | "bridge" | "district";

export type DrawnFeature =
  | ({ type: "road" } & DrawnRoad)
  | ({ type: "wall" } & DrawnWall)
  | ({ type: "bridge" } & DrawnBridge)
  | ({ type: "district" } & DrawnDistrict);

/** Why something drawn was not made. */
export type DrawRefusal =
  | "tooShort"
  | "tooFew"
  | "noName"
  | "bridgeSpan"
  | "bridgeBank"
  | "bridgeDry"
  | "fullKind"
  | "fullPoints"
  | "tooManyPoints";

/** The water on screen: one entry per body, each a set of closed rings. */
export type WaterAreas = readonly (readonly (readonly Point[])[])[];

const LISTS = { road: "roads", wall: "walls", bridge: "bridges", district: "districts" } as const;

export const MAX_OF: Record<DrawKind, number> = {
  road: MAX_DRAWN_ROADS,
  wall: MAX_DRAWN_WALLS,
  bridge: MAX_DRAWN_BRIDGES,
  district: MAX_DRAWN_DISTRICTS,
};

/** Every feature drawn, in the order they are painted: districts under walls under roads under bridges. */
export function featuresOf(drawn: Drawn | undefined): DrawnFeature[] {
  if (!drawn) return [];
  return [
    ...drawn.districts.map((f) => ({ type: "district" as const, ...f })),
    ...drawn.walls.map((f) => ({ type: "wall" as const, ...f })),
    ...drawn.roads.map((f) => ({ type: "road" as const, ...f })),
    ...drawn.bridges.map((f) => ({ type: "bridge" as const, ...f })),
  ];
}

export function pointsOf(feature: DrawnFeature): Point[] {
  if (feature.type === "bridge") return [feature.from, feature.to];
  return feature.type === "district" ? feature.ring : feature.points;
}

export function isClosed(feature: DrawnFeature): boolean {
  return feature.type === "district" || (feature.type === "wall" && feature.closed);
}

export function withPoints(feature: DrawnFeature, points: Point[]): DrawnFeature {
  if (feature.type === "bridge") return { ...feature, from: points[0], to: points[1] };
  return feature.type === "district" ? { ...feature, ring: points } : { ...feature, points };
}

/** The point to a tenth of a metre, which is all a recipe needs. */
export function rounded([x, y]: Point): Point {
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

export const distance = ([ax, ay]: Point, [bx, by]: Point) => Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));

/** Whether a straight span goes over water anywhere between its ends. */
function crossesWater(from: Point, to: Point, water: WaterAreas): boolean {
  const steps = Math.max(2, Math.ceil(distance(from, to) / 2));
  for (let i = 1; i < steps; i++) {
    const at: Point = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps];
    if (water.some((rings) => insideRings(rings, at))) return true;
  }
  return false;
}

/** A bridge's two ends stand on either bank of water, no further apart than the limit. */
export function bridgeRefusal(from: Point, to: Point, water: WaterAreas): DrawRefusal | null {
  const span = distance(from, to);
  if (span === 0) return "tooShort";
  if (span > MAX_BRIDGE_SPAN) return "bridgeSpan";
  if (water.some((rings) => insideRings(rings, from) || insideRings(rings, to))) return "bridgeBank";
  return crossesWater(from, to, water) ? null : "bridgeDry";
}

const totalPoints = (features: readonly DrawnFeature[]) => features.reduce((sum, f) => sum + pointsOf(f).length, 0);

/** Why this feature cannot stand beside the others, or null. `drawn` is the list without any older copy of it. */
export function refusalOf(feature: DrawnFeature, drawn: Drawn | undefined, water: WaterAreas): DrawRefusal | null {
  const points = pointsOf(feature);
  if (feature.type === "district" && feature.name.trim() === "") return "noName";
  if (points.length < (isClosed(feature) ? 3 : 2)) return "tooFew";
  if (points.every(([x, y]) => x === points[0][0] && y === points[0][1])) return "tooShort";
  if (points.length > MAX_DRAWN_POINTS) return "tooManyPoints";
  const others = featuresOf(drawn).filter((f) => !(f.type === feature.type && f.id === feature.id));
  if (others.filter((f) => f.type === feature.type).length >= MAX_OF[feature.type]) return "fullKind";
  if (totalPoints(others) + points.length > MAX_RECIPE_DRAWN_POINTS) return "fullPoints";
  return feature.type === "bridge" ? bridgeRefusal(feature.from, feature.to, water) : null;
}

/** The list with this feature put in (in its old place, or last), or without it. Undefined when nothing is left. */
function changed(drawn: Drawn | undefined, type: DrawKind, edit: (list: { id: string }[]) => { id: string }[]): Drawn | undefined {
  const base: Drawn = drawn ?? { roads: [], walls: [], bridges: [], districts: [] };
  const key = LISTS[type];
  const next = { ...base, [key]: edit(base[key]) } as Drawn;
  return next.roads.length + next.walls.length + next.bridges.length + next.districts.length > 0 ? next : undefined;
}

export function withFeature(drawn: Drawn | undefined, feature: DrawnFeature): Drawn | undefined {
  const { type, ...plain } = feature;
  return changed(drawn, type, (list) =>
    list.some((f) => f.id === plain.id) ? list.map((f) => (f.id === plain.id ? plain : f)) : [...list, plain],
  );
}

export function withoutFeature(drawn: Drawn | undefined, feature: DrawnFeature): Drawn | undefined {
  return changed(drawn, feature.type, (list) => list.filter((f) => f.id !== feature.id));
}

/** The topmost feature within `slop` of the point. A district is taken by its edge, so the ground inside stays free. */
export function featureAt(drawn: Drawn | undefined, at: Point, slop: number): DrawnFeature | null {
  const features = featuresOf(drawn);
  for (let i = features.length - 1; i >= 0; i--) {
    const points = pointsOf(features[i]);
    const last = isClosed(features[i]) ? points.length : points.length - 1;
    for (let j = 0; j < last; j++) {
      if (nearestOnSegment(points[j], points[(j + 1) % points.length], at[0], at[1]).distance <= slop) return features[i];
    }
  }
  return null;
}

/** The nearest vertex of the feature within `slop`, or -1. */
export function vertexAt(feature: DrawnFeature, at: Point, slop: number): number {
  let best = -1;
  let near = slop;
  pointsOf(feature).forEach((point, i) => {
    const d = distance(point, at);
    if (d <= near) {
      best = i;
      near = d;
    }
  });
  return best;
}

/** A freehand drag as the points it is kept as: simplified, further while it holds more than a feature may. */
export function fitDrawn(raw: readonly Point[], tolerance: number): Point[] {
  let step = Math.max(1, tolerance);
  let path = simplifyLine(raw, step);
  while (path.length > MAX_DRAWN_POINTS) {
    step *= 2;
    path = simplifyLine(raw, step);
  }
  return path.map(rounded).filter((p, i, all) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
}

/** Whether the picture underneath already shows what was drawn: the generator reads `drawn` (lib/town/drawnRoads.ts, drawnWalls.ts, drawnDistricts.ts, #1456). */
export const PICTURE_CARRIES_DRAWN = true;

/** Where a new road or bridge starts or ends when the point is on a road: its end first, else the nearest spot on it. */
export function snapToRoad(drawn: Drawn | undefined, at: Point, slop: number): Point {
  let end: Point | null = null;
  let along: Point | null = null;
  let nearEnd = slop;
  let nearLine = slop;
  for (const { points } of drawn?.roads ?? []) {
    for (const p of [points[0], points[points.length - 1]]) {
      const d = distance(p, at);
      if (d <= nearEnd) [end, nearEnd] = [p, d];
    }
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const { distance: d, t } = nearestOnSegment(a, b, at[0], at[1]);
      if (d <= nearLine) [along, nearLine] = [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], d];
    }
  }
  return rounded(end ?? along ?? at);
}

/** The bridges the water has left, by id: a reroll or the brush can take it from under one. */
export function strandedBridges(drawn: Drawn | undefined, water: WaterAreas): Set<string> {
  return new Set((drawn?.bridges ?? []).filter((b) => bridgeRefusal(b.from, b.to, water) !== null).map((b) => b.id));
}
