/*
 * Where the docks of a town on a sea or a lake stand (#1456). It is the same landmark as a river's quay, in three
 * forms that follow one another as the town grows: a landing, a quay with its warehouses, a harbour behind a mole.
 * A small lake has no sea to shelter from, so it never gets the last.
 */
import { LANDMARK_RADIUS } from "@/mapwright/lib/town/landmarkPlans";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import type { WaterBody } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres from the market within which the water makes the town a port. */
export const PORT_REACH = 900;
/** Metres the quay stands back from the water's edge. */
const SET_BACK = 6;

export type HarbourForm = "landing" | "quay" | "harbour";

export const HARBOUR_STAGES: readonly (readonly [form: HarbourForm, raw: number])[] = [
  ["landing", 0.04],
  ["quay", 0.42],
  ["harbour", 0.75],
];

/** The ground each form asks to be there: metres along the shore and toward the water, `wet` or dry. */
const FOOTING: Record<HarbourForm, { radius: number; dry: readonly Point[]; wet: readonly Point[] }> = {
  landing: { radius: LANDMARK_RADIUS.docks, dry: [[-10, -4], [10, -4]], wet: [[0, 20]] },
  quay: { radius: 34, dry: [[-22, -14], [22, -14]], wet: [[-10, 36], [10, 36]] },
  harbour: { radius: 60, dry: [[-48, -30], [48, -30], [-48, -4], [48, -4]], wet: [[-35, 40], [25, 60], [20, 105]] },
};

export interface HarbourSite {
  at: Point;
  /** Unit, toward the water. */
  toWater: Point;
  stages: typeof HARBOUR_STAGES;
  radius: number;
}

/** The nearest stretch of the site's own shore that the largest form the water allows can stand on, or null. */
export function harbourSite(input: {
  ground: Ground;
  centre: Point;
  largest: HarbourForm;
  free: (at: Point, radius: number) => boolean;
}): HarbourSite | null {
  const { ground, centre, largest, free } = input;
  const shores = ground.water.filter((body: WaterBody) => body.source === "site" && body.kind !== "river");
  const candidates: { at: Point; toWater: Point; gone: number }[] = [];
  for (const body of shores) {
    for (const line of body.banks) {
      for (let i = 2; i + 2 < line.length; i++) {
        const [x, y] = line[i];
        const dx = line[i + 2][0] - line[i - 2][0];
        const dy = line[i + 2][1] - line[i - 2][1];
        const length = Math.sqrt(dx * dx + dy * dy);
        const gone = Math.sqrt((x - centre[0]) * (x - centre[0]) + (y - centre[1]) * (y - centre[1]));
        if (!(length > 0) || gone > PORT_REACH) continue;
        let toWater: Point = [-dy / length, dx / length];
        if (ground.waterGap(x + toWater[0] * 20, y + toWater[1] * 20) > 0) toWater = [-toWater[0], -toWater[1]];
        candidates.push({ at: [x - toWater[0] * SET_BACK, y - toWater[1] * SET_BACK], toWater, gone });
      }
    }
  }
  candidates.sort((a, b) => a.gone - b.gone || a.at[0] - b.at[0] || a.at[1] - b.at[1]);
  const sizes = HARBOUR_STAGES.slice(0, HARBOUR_STAGES.findIndex(([form]) => form === largest) + 1);
  // The largest harbour first: a town goes a little further along the shore for room to grow.
  for (let size = sizes.length - 1; size >= 0; size--) {
    const { radius, dry, wet } = FOOTING[sizes[size][0]];
    for (const { at, toWater } of candidates) {
      const stands = ([along, out]: Point, water: boolean) => {
        const gap = ground.waterGap(at[0] + toWater[1] * along + toWater[0] * out, at[1] - toWater[0] * along + toWater[1] * out);
        return water ? gap <= 0 : gap > 0;
      };
      if (!dry.every((p) => stands(p, false)) || !wet.every((p) => stands(p, true)) || !free(at, radius)) continue;
      return { at, toWater, stages: sizes.slice(0, size + 1), radius };
    }
  }
  return null;
}
