/*
 * Burned ground (#1456 M3b): ash and charcoal where the fire went, and what it left of a garden or a field. Pen
 * and uneven patches only: no outline is traced round a burn.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { charInk, type FireInput } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { frostOf } from "@/mapwright/lib/ink/declineFrost";
import { isDraft, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt, valueNoise2 } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { lerp } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Point, Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f19e;
const ASH = stage("ink.fire.ash");
const SPARED = stage("ink.fire.spared");

/** Sheet units per metre below which the burn is seen from a city's height. */
const FAR = 0.8;

/** A torn patch: its corners strayed in and out, so no edge of it reads as a drawn curve. */
function ragged(key: number, cx: number, cy: number, rx: number, ry: number, corners = 17): number[] {
  const out: number[] = [];
  for (let i = 0; i < corners; i++) {
    const [dx, dy] = direction((2 * Math.PI * i) / corners);
    const roll = rand01(FIXED, SPARED, key, i);
    const reach = 0.68 + 0.6 * roll;
    out.push(cx + dx * rx * reach, cy + dy * ry * reach);
  }
  return out;
}

/**
 * The burned ground: uneven patches of ash that thin out and break up where the fire did, some ground spared, a
 * stipple of charcoal, hatched heaps and a few charred sticks. Under water there is none.
 */
export function ashGround(input: FireInput, sink: OpSink): void {
  const { harm, sheet, brush, pen, mood } = input;
  if (!harm?.fire) return;
  const rect = viewRect(sheet, 20);
  const half = (input.decline === "abandoned" ? 0.5 : 1) * (frostOf(input) ? 0.5 : 1);
  const soot = charInk(mood);
  const discs: number[] = [];
  // Three depths of ash. One fill each, so that they pile unevenly and no patch is darker for lying on its like.
  const drifts: number[][][] = [[], [], []];
  // Never closer than seven units, so a wide view is not a grey screen.
  const cell = Math.max(8, 7 / sheet.k);
  const each = input.inkOnly ? 2 : 1;
  const draft = isDraft(input);
  // From a city's height a patch is a few units across: fewer corners say the same, and what broke off it is
  // too small to see. Every corner costs in a fill where thousands of patches lie over each other.
  const far = sheet.k < FAR;
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const roll = (extra: number) => rand01(FIXED, ASH, ix, iy, extra);
      const mx = (ix + roll(0)) * cell;
      const my = (iy + roll(1)) * cell;
      const burn = harm.burn(mx, my);
      if (burn < 0.25 || wetAt(input, mx, my)) continue;
      const [x, y] = [sheet.x(mx), sheet.y(my)];
      const unit = cell * sheet.k;
      // Ground the fire stepped over, in patches a few houses wide.
      const spared = valueNoise2(FIXED, SPARED, mx / 21, my / 21) < 0.34;
      // Stipple thins with the fire, so the edge is grain and not a line.
      const thick = roll(2) * (spared ? 0.4 : 1) * Math.min(1, (burn - 0.2) * 1.8);
      for (let n = 0; n < each * (thick > 0.6 ? 5 : thick > 0.25 ? 2 : thick > 0.1 ? 1 : 0); n++) {
        discs.push(x + (roll(10 + 2 * n) - 0.5) * unit * 1.2, y + (roll(11 + 2 * n) - 0.5) * unit * 1.2, 0.45 + 0.5 * roll(40 + n) + sheet.len(0.08));
      }
      if (spared) continue;
      if (roll(3) < (burn - 0.3) * 1.7) {
        const depth = Math.min(2, Math.floor(valueNoise2(FIXED, SPARED, mx / 37 + 9, my / 37) * 2.4 + (burn - 0.6) * 1.2 + (roll(4) - 0.5)));
        const r = unit * (0.45 + 0.55 * roll(5));
        const lean = 0.45 + 0.4 * roll(6);
        const drift = drifts[Math.max(0, depth)];
        drift.push(ragged(keyAt(mx, my, 1), x, y, r, r * lean, far ? 7 : 17));
        // And what broke off it: small pieces round about, so the edge is torn.
        for (let n = 0; n < (far ? 0 : 3); n++) {
          const [sx, sy] = [x + (roll(20 + n) - 0.5) * r * 3, y + (roll(23 + n) - 0.5) * r * 2.4];
          const small = r * (0.12 + 0.28 * roll(26 + n));
          drift.push(ragged(keyAt(mx, my, 4 + n), sx, sy, small, small * 0.7));
        }
      }
      if (draft || burn < 0.55) continue;
      const turn = 2 * Math.PI * valueNoise2(FIXED, SPARED, mx / 30, my / 30 + 4);
      const [dx, dy] = direction(turn);
      if (roll(7) < 0.14 * half) {
        // A heap of charred stuff: a few short strokes side by side.
        const run = Math.max(2.4, sheet.len(1.6 + 1.6 * roll(8)));
        for (let n = 0; n < 4; n++) {
          const [ox, oy] = [x - dy * (n - 1.5) * run * 0.34, y + dx * (n - 1.5) * run * 0.34];
          pen.tick(ox - dx * run * (0.3 + 0.2 * roll(50 + n)), oy - dy * run * 0.4, ox + dx * run * 0.45, oy + dy * run * (0.3 + 0.2 * roll(60 + n)), { id: "ash-heap", weight: 0, rgb: soot, alpha: 0.55, key: keyAt(mx, my, 3 + n) });
        }
      } else if (roll(9) < 0.22 * half) {
        const [ux, uy] = direction(roll(12) * 2 * Math.PI);
        const run = Math.max(2.2, sheet.len(1.2 + 2 * roll(13)));
        pen.tick(x, y, x + ux * run, y + uy * run * 0.6, { id: "ash-stick", weight: 1, rgb: soot, alpha: 0.6, key: keyAt(mx, my, 2) });
      }
    }
  }
  for (const [i, paths] of drifts.entries()) {
    if (paths.length) brush.wash(shapeOf(paths, true), { id: `ash:${i}`, pigment: "shadow", strength: [0.07, 0.1, 0.14][i] * half, key: keyAt(0, 0, 500 + i) });
  }
  if (discs.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(discs), rgb: soot, alpha: 0.4 + (input.inkOnly ? 0.15 : 0) });
  pen.flush(sink, "ink");
}

/**
 * A garden or a field burnt over: charred furrows, broken, and a few black patches, never the plot filled. Draws
 * the furrows (`lines`, in metres) and returns the patches in sheet units, for the caller's one wash.
 */
export function charPlot(input: DrawInput, ring: readonly Point[], lines: readonly (readonly [number, number, number, number])[], key: number): number[][] {
  const { sheet, pen, mood } = input;
  const soot = charInk(mood);
  for (const [i, [ax, ay, bx, by]] of lines.entries()) {
    for (let part = 0; part < 3; part++) {
      const roll = (extra: number) => rand01(FIXED, ASH, key, i, 3 * part + extra);
      if (roll(0) < 0.4) continue;
      const from = part / 3 + 0.1 * roll(1);
      const to = from + 0.12 + 0.18 * roll(2);
      pen.tick(sheet.x(lerp(ax, bx, from)), sheet.y(lerp(ay, by, from)), sheet.x(lerp(ax, bx, to)), sheet.y(lerp(ay, by, to)), { id: "charred-furrow", weight: roll(1) < 0.25 ? 1 : 0, rgb: soot, alpha: 0.5, key: keyAt(ax, ay, 40 + part) });
    }
  }
  let cx = 0;
  let cy = 0;
  for (const [x, y] of ring) {
    cx += x / ring.length;
    cy += y / ring.length;
  }
  const far = sheet.k < FAR;
  return Array.from({ length: far ? 1 : 3 }, (_, i) => {
    const roll = (extra: number) => rand01(FIXED, ASH, key, 90 + i, extra);
    const [vx, vy] = ring[Math.floor(roll(0) * ring.length)];
    const f = 0.25 + 0.5 * roll(1);
    const [mx, my] = [lerp(cx, vx, f), lerp(cy, vy, f)];
    const reach = Math.sqrt((vx - cx) * (vx - cx) + (vy - cy) * (vy - cy));
    const r = sheet.len(reach * (0.18 + 0.2 * roll(2)));
    return ragged(keyAt(mx, my, 90 + i), sheet.x(mx), sheet.y(my), r, r * (0.6 + 0.4 * roll(3)), far ? 7 : 17);
  });
}
