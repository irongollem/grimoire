/*
 * The hand jitters every vertex it is given (`Sheet.ring`), so how ragged a line comes out depends on how close its
 * points stand on the paper. A shaped line holds a point every 200 m, which on a whole land is half a unit apart: the
 * jitter then furs it. Every line of the land is thinned to the pen's spacing before it is drawn, so a lake's shore is
 * as steady as the coast beside it, and a zoomed-in view, whose points already stand further apart, loses none.
 */
import type { LandModel, LandRiver } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

/** Sheet units between the points the pen is given: about what the coast's contour has on a whole land. */
export const PEN_STEP = 1.4;

/** The indices of `line` to keep: each at least `metres` from the one kept before it, and both ends. */
export function penIndices(line: readonly Point[], metres: number): number[] {
  const last = line.length - 1;
  if (last < 2) return line.map((_, i) => i);
  const kept = [0];
  for (let i = 1; i < last; i++) {
    const [ax, ay] = line[kept[kept.length - 1]];
    const [bx, by] = line[i];
    if ((bx - ax) * (bx - ax) + (by - ay) * (by - ay) >= metres * metres) kept.push(i);
  }
  kept.push(last);
  return kept;
}

const made = new WeakMap<LandModel, { k: number; out: LandModel }>();

/** The land with its lines at the pen's spacing for a sheet of `k` units a metre; the last one made is kept. */
export function penModel(model: LandModel, k: number): LandModel {
  const held = made.get(model);
  if (held && held.k === k) return held.out;
  const metres = PEN_STEP / k;
  const line = (points: Point[]): Point[] => penIndices(points, metres).map((i) => points[i]);
  const river = (r: LandRiver): LandRiver => {
    const at = penIndices(r.points, metres);
    return { ...r, points: at.map((i) => r.points[i]), flow: at.map((i) => r.flow[Math.min(r.flow.length - 1, i)]) };
  };
  const out: LandModel = {
    ...model,
    rivers: model.rivers.map(river),
    lakes: model.lakes.map((lake) => ({ ...lake, ring: line(lake.ring), islands: lake.islands.map(line) })),
    borders: model.borders.map((border) => ({ ...border, points: line(border.points) })),
    roads: model.roads.map((road) => {
      const at = penIndices(road.points, metres);
      return { ...road, points: at.map((i) => road.points[i]), since: at.map((i) => road.since[i]) };
    }),
    shoals: model.shoals.map((level) => level.map(line)),
  };
  made.set(model, { k, out });
  return out;
}
