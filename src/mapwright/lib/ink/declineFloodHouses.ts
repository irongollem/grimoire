/*
 * A house standing in a flood (#1456 M3b): the water round it in plan and in elevation, and inside a drowned shell.
 * The water itself is `declineFlood.ts`.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { freezeOf } from "@/mapwright/lib/ink/frostWater";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { flat, frameOf, strokeOf, type HouseSpec, type Kit, type Standing } from "@/mapwright/lib/ink/standingFrame";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import type { Point, Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f100d;
const AWASH = stage("ink.flood.awash");

/** The water's edge round a house in plan: a broken ring a little off its walls. `path` is in sheet units. */
export function awashPlan(roofing: Roofing, path: readonly number[], key: number): void {
  const { pen, mood } = roofing.input;
  if (freezeOf(roofing.input)) return;
  const n = path.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += path[2 * i] / n;
    cy += path[2 * i + 1] / n;
  }
  let span = 0;
  for (let i = 0; i < n; i++) span = Math.max(span, Math.abs(path[2 * i] - cx), Math.abs(path[2 * i + 1] - cy));
  // A roof seen from a city's height is a speck: two strokes of water below it say enough, and leave it its colour.
  if (span < 9) {
    if (rand01(FIXED, AWASH, key, 0, 0) < 0.6) pen.tick(cx - span * 1.2, cy + span + 1.5, cx + span * 0.4, cy + span + 1.5, { id: "awash", weight: 0, rgb: mood.waterInk, alpha: 0.7, key });
    return;
  }
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const dx = path[2 * i] - cx;
    const dy = path[2 * i + 1] - cy;
    const reach = Math.sqrt(dx * dx + dy * dy) || 1;
    const push = 2.4 + Math.min(4, reach * 0.14);
    out.push([path[2 * i] + (dx / reach) * push, path[2 * i + 1] + (dy / reach) * push]);
  }
  for (let i = 0; i < n; i++) {
    const [ax, ay] = out[i];
    const [bx, by] = out[(i + 1) % n];
    for (let half = 0; half < 2; half++) {
      if (rand01(FIXED, AWASH, key, i, half) < 0.3) continue;
      const [from, to] = [half * 0.5 + 0.04, half * 0.5 + 0.44];
      pen.tick(ax + (bx - ax) * from, ay + (by - ay) * from, ax + (bx - ax) * to, ay + (by - ay) * to, { id: "awash", weight: 1, rgb: mood.waterInk, alpha: 0.75, key: key + 2 * i + half });
    }
  }
}

/** The inside of a drowned shell in plan: ripples where the floor was. */
export function floodedShellPlan(roofing: Roofing, path: readonly number[], key: number, long: number): void {
  const { pen, mood } = roofing.input;
  if (freezeOf(roofing.input) || long < 5) return;
  const n = path.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += path[2 * i] / n;
    cy += path[2 * i + 1] / n;
  }
  roofing.wash([...path], "water", 0.6);
  for (let i = -1; i <= 1; i += 2) {
    pen.tick(cx - long * 0.22 + i * long * 0.08, cy + i * long * 0.12, cx + long * 0.12 + i * long * 0.08, cy + i * long * 0.12, { id: "ripple", weight: 0, rgb: mood.waterInk, alpha: 0.7, key: key + 90 + i });
  }
}

/** The water standing against a house in elevation: a band up the foot of its walls and two ripples off it. */
export function waterAtFoot(kit: Kit, spec: HouseSpec): void {
  const { pen, brush, mood } = kit;
  const frame = frameOf(spec);
  const { key, size } = spec;
  const [, b] = frame.front;
  const [s0b] = [frame.side[1]];
  const up = frame.wh * 0.18;
  const left = frame.front[0];
  const band: Point[] = [[left[0], left[1] - up], [b[0], b[1] - up], [s0b[0], s0b[1] - up], [s0b[0], s0b[1] + up * 0.3], [b[0], b[1] + up * 0.4], [left[0], left[1] + up * 0.3]];
  brush.wash(shapeOf([flat(band)], true), { id: "standing-water", pigment: "water", strength: 0.7, key });
  pen.line(flat(band.slice(0, 3)), false, strokeOf(1, key, 230, { rgb: mood.waterInk }));
  for (const [i, [lx, ly]] of ([[-0.55, 0.14], [0.35, 0.2]] as const).entries()) {
    const [x, y] = frame.at(frame.fw * lx, frame.wh * ly);
    pen.line([x - size * 0.11, y, x - size * 0.03, y - size * 0.012, x + size * 0.04, y + size * 0.008, x + size * 0.12, y - size * 0.006], false, strokeOf(0, key, 232 + i, { rgb: mood.waterInk, alpha: 0.8 }));
  }
}

/** A house standing whole in the water. */
export function awashStanding(base: Standing, spec: HouseSpec): Standing {
  return {
    ...base,
    draw: (kit) => {
      base.draw(kit);
      waterAtFoot(kit, spec);
    },
  };
}
