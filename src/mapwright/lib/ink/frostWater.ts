/*
 * Frost on the water (#1456, decision 12 "a decline has a cause"): where the fall is frost, every open water of the
 * town is frozen, whatever the season. A pale ice sheet lies over the whole face of the water (not only a margin at
 * the banks), the banks are dusted, and nothing flows: no ripples, no waterlines. How hard it has frozen follows the
 * step: waning leaves dark leads of open water down the middle of a river and out in a lake or the sea, ruined and
 * abandoned freeze it wall to wall. Winter on top of frost freezes it harder (thicker ice, more cracks, snow on the
 * banks). All of it is placed by position, so a pan does not change it. A mood whose own water is ice or lava, and a
 * town with no cause, never come here.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { insideRings, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, OpSink, Rgb } from "@/mapwright/lib/ink/types";
import { direction } from "@/mapwright/lib/trig";
import { lerp, quantise } from "@/mapwright/lib/town/params";
import type { WaterBody } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const LEAD = stage("ink.water.lead");

export interface Freeze {
  /** The ice sheet's colour and how much of the water it hides. */
  ice: Rgb;
  alpha: number;
  /** The share of crack lattice cells that carry a crack, and the pen weight of a crack. */
  cracks: number;
  crackWeight: 1 | 2;
  /** Waning: dark leads stay open. Ruined and abandoned are solid. */
  leads: boolean;
  /** Winter on top of frost. */
  winter: boolean;
}

const SHEET = { waning: 0.8, ruined: 0.95, abandoned: 0.98 } as const;
const CRACKS = { waning: 0.3, ruined: 0.5, abandoned: 0.6 } as const;
const ICE_DAY: Rgb = [226, 238, 248];
const ICE_NIGHT: Rgb = [150, 182, 214];

/** How the water freezes under this drawing, or null where it does not (no cause, or the mood's own water is ice or lava). */
export function freezeOf(input: DrawInput): Freeze | null {
  const { cause, decline, mood } = input;
  if (cause !== "frost" || decline === "none" || mood.mood.water !== "water") return null;
  const winter = mood.mood.season === "winter";
  return {
    ice: mood.mood.light === "night" ? ICE_NIGHT : ICE_DAY,
    alpha: Math.min(0.99, SHEET[decline] + (winter ? 0.07 : 0)),
    cracks: CRACKS[decline] + (winter ? 0.18 : 0),
    crackWeight: winter ? 2 : 1,
    leads: decline === "waning",
    winter,
  };
}

/** A value that drifts smoothly with the index: random at every fourth place, joined by lines. */
function drift(body: WaterBody, seed: number, extra: number, i: number): number {
  const at = (n: number) => rand01(seed, LEAD, quantise(body.area[0]?.[0]?.[0] ?? 0), n, extra);
  const k = Math.floor(i / 4);
  return lerp(at(k), at(k + 1), (i % 4) / 4);
}

/** The ice over one body: the sheet, then (waning) the open leads cut back into it. */
export function iceSheet(input: DrawInput, body: WaterBody, sink: OpSink, freeze: Freeze, area: readonly Point[][]): void {
  const { sheet, mood } = input;
  const clip = shapeOf(area.map((ring) => sheet.ring(ring, 0)), true);
  sink.push("ink", { t: "fill", shape: clip, rgb: freeze.ice, alpha: freeze.alpha });
  if (!freeze.leads) return;
  const dark = mood.pigment("water");
  const course = body.course;
  if (course && course.points.length > 1) {
    // A river keeps a channel down its middle, wandering a little and breathing wide and narrow.
    for (let i = 0; i < course.points.length - 1; i++) {
      const [ax, ay] = course.points[i];
      const [bx, by] = course.points[i + 1];
      const half = course.halfWidth[i] ?? course.halfWidth[0] ?? 0;
      if (!sheet.visible(ax, ay, 40) && !sheet.visible(bx, by, 40)) continue;
      const along = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) || 1;
      const nx = -(by - ay) / along;
      const ny = (bx - ax) / along;
      const sway = (drift(body, sheet.seed, 1, i) - 0.5) * 0.5 * half;
      const width = 2 * half * (0.2 + 0.22 * drift(body, sheet.seed, 2, i));
      const a: Point = [ax + nx * sway, ay + ny * sway];
      const b: Point = [bx + nx * sway, by + ny * sway];
      const shape = shapeOf([sheet.ring([a, b], 0)], false);
      for (const [share, alpha] of [[1.5, 0.35], [1, 0.9]] as const) {
        sink.push("ink", { t: "stroke", shape, clip, rgb: dark, alpha, width: sheet.len(width * share), cap: "round", join: "round" });
      }
    }
    return;
  }
  // A lake or the sea: dark leads of open water scattered by position, kept to where they lie in the water.
  const rect = viewRect(sheet, 10);
  const cell = 42;
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const roll = (extra: number) => rand01(sheet.seed, LEAD, ix, iy, extra);
      if (roll(0) > 0.45) continue;
      const mx = (ix + roll(1)) * cell;
      const my = (iy + roll(2)) * cell;
      const angle = roll(3) * 3.1416;
      const length = 16 + 22 * roll(4);
      const [ux, uy] = direction(angle);
      const dx = ux * length;
      const dy = uy * length;
      const ends: Point[] = [[mx - dx / 2, my - dy / 2], [mx + dx / 2, my + dy / 2]];
      if (!ends.every((end) => insideRings(area, end))) continue;
      const shape = shapeOf([sheet.ring(ends, 0)], false);
      for (const [share, alpha] of [[1.6, 0.35], [1, 0.9]] as const) {
        sink.push("ink", { t: "stroke", shape, clip, rgb: dark, alpha, width: sheet.len((3 + 3 * roll(5)) * share), cap: "round", join: "round" });
      }
    }
  }
}
