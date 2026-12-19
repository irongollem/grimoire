/*
 * A track from each hamlet to the nearest road or settlement of the base land: the cheapest way over the ground, read
 * at a fixed lod so the line does not change with the width of the view. A track is class 0, born after its end.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { stepOf } from "@/mapwright/lib/lattice";
import type { LandGround } from "@/mapwright/lib/land/ground";
import { nodeOf, onRiver } from "@/mapwright/lib/land/nodes";
import { inLake } from "@/mapwright/lib/land/lakes";
import { lockedHeight } from "@/mapwright/lib/land/detailCoast";
import { regionShape } from "@/mapwright/lib/land/regionShape";
import { DETAIL_LOD } from "@/mapwright/lib/land/detailParams";
import { findPath, type CostField } from "@/mapwright/lib/path";
import { chaikin } from "@/mapwright/lib/polyline";
import type { LandModel, LandRoad, LandSettlement } from "@/mapwright/public/land";
import type { Point, Rect } from "@/mapwright/public/types";

const WANDER = stage("land.track.wander");
const RIDGE_COST = 17;
const WOOD_COST = 0.6;
/** Metres of height gained or lost in one step that add 1 to its cost, at the track's lod. */
const GRADE = 20;
const FORD = 6;
/** How far beyond the two ends a track may wander looking for its way. */
const ROOM = 6000;
/** A track is founded this long after the later of its two ends. */
const LAG = 0.02;
/** How far a corner strays from its node, as a share of the step. */
const STRAY = 0.7;

interface Target {
  x: number;
  y: number;
  /** A settlement id or a road id. */
  id: string;
  born: number;
}

function nearestTarget(model: LandModel, from: LandSettlement): Target | null {
  let best: Target | null = null;
  let bestD = Infinity;
  const consider = (x: number, y: number, id: string, born: number): void => {
    const d = (x - from.x) * (x - from.x) + (y - from.y) * (y - from.y);
    if (d < bestD) {
      bestD = d;
      best = { x, y, id, born };
    }
  };
  for (const s of model.settlements) consider(s.x, s.y, s.id, s.born);
  for (const road of model.roads) for (const [x, y] of road.points) consider(x, y, road.id, road.born);
  return best;
}

export function tracksOf(
  model: LandModel,
  ground: LandGround,
  riverFlow: Float32Array,
  hamlets: readonly LandSettlement[],
): LandRoad[] {
  const step = stepOf(DETAIL_LOD);
  const shape = regionShape(model);
  const nodes = new Map<number, { height: number; ridge: number; cover: number }>();
  const at = (ix: number, iy: number) => {
    const key = (iy + 4_194_304) * 8_388_608 + (ix + 4_194_304);
    let known = nodes.get(key);
    if (!known) {
      const s = ground.sample(ix * step, iy * step, DETAIL_LOD);
      // A lake is water to a track, as the sea is.
      const wet = inLake(model.lakes, ix * step, iy * step);
      known = { height: wet ? -1 : lockedHeight(shape.height(ix * step, iy * step), s.height), ridge: s.ridge, cover: s.cover };
      nodes.set(key, known);
    }
    return known;
  };
  const cost: CostField = (ax, ay, bx, by) => {
    const to = at(bx, by);
    if (to.height <= 0) return Infinity;
    const from = at(ax, ay);
    let multiplier = 1 + to.ridge * RIDGE_COST + (to.cover !== 0 ? WOOD_COST : 0) + Math.abs(to.height - from.height) / GRADE;
    if (onRiver(riverFlow, nodeOf(model.grid, bx * step, by * step))) multiplier += FORD;
    return multiplier;
  };

  const tracks: LandRoad[] = [];
  for (const hamlet of hamlets) {
    const target = nearestTarget(model, hamlet);
    if (!target) continue;
    const within: Rect = {
      x0: Math.min(hamlet.x, target.x) - ROOM,
      y0: Math.min(hamlet.y, target.y) - ROOM,
      x1: Math.max(hamlet.x, target.x) + ROOM,
      y1: Math.max(hamlet.y, target.y) + ROOM,
    };
    const found = findPath({ from: [hamlet.x, hamlet.y], to: [target.x, target.y], lod: DETAIL_LOD, cost, within });
    if (!found.found) continue;
    // The ends are exact; the nodes between them are the route, each strayed a little by its own position.
    const between = found.points.slice(1, -1).map(([x, y]): Point => {
      const ix = x / step;
      const iy = y / step;
      return [
        x + (rand01(model.seed, WANDER, ix, iy, 0) - 0.5) * STRAY * step,
        y + (rand01(model.seed, WANDER, ix, iy, 1) - 0.5) * STRAY * step,
      ];
    });
    const raw: Point[] = [[hamlet.x, hamlet.y], ...between, [target.x, target.y]];
    const points = chaikin(raw, 2);
    const born = Math.min(1, Math.max(hamlet.born, target.born) + LAG);
    tracks.push({
      id: `track-${hamlet.id}`,
      points,
      cls: 0,
      born,
      since: points.map(() => born),
      from: hamlet.id,
      to: target.id,
    });
  }
  return tracks;
}
