/*
 * The burned ground (#1456 M3b): ash washes, darker drifts, a stipple of charcoal and charred sticks, and the
 * ragged black patch a burned garden is. Apart from declineFire.ts because it traces the harm's field.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { charInk, type FireInput } from "@/mapwright/lib/ink/declineFire";
import { uneven } from "@/mapwright/lib/ink/declineFlood";
import { blobPath, frostOf } from "@/mapwright/lib/ink/declineFrost";
import { ringsOf, sample } from "@/mapwright/lib/ink/harmGrid";
import { isDraft, touches, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { OpSink } from "@/mapwright/lib/ink/types";
import { lerp } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f19e;
const ASH = stage("ink.fire.ash");

/**
 * The burned ground: two ragged ash washes, darker patches inside them, a stipple of charcoal and a few charred
 * sticks. Under water there is none.
 */
export function ashGround(input: FireInput, sink: OpSink): void {
  const { harm, sheet, brush, pen, mood } = input;
  if (!harm?.fire) return;
  const rect = viewRect(sheet, 20);
  const wet = (x: number, y: number) => harm.flood && harm.depth(x, y) > 0.1;
  const half = (input.decline === "abandoned" ? 0.5 : 1) * (frostOf(input) ? 0.5 : 1);
  // With water too, the rings are traced here, so the ash stops at the water's edge.
  const dry = harm.flood ? sample(rect, (x, y) => (wet(x, y) ? 0 : harm.burn(x, y))) : undefined;
  for (const [i, [level, strength, ragged]] of ([[0.35, 0.09, 1.6], [0.5, 0.09, 1.2], [0.75, 0.12, 2]] as const).entries()) {
    const rings = (dry ? ringsOf(dry, level) : harm.burnRings(rect, level)).filter((ring) => touches(rect, ring));
    if (rings.length) {
      const shape = shapeOf(rings.map((ring) => sheet.ring(uneven(ring, ragged), 0)), true);
      brush.wash(shape, { id: `ash:${i}`, pigment: "shadow", strength: strength * half, key: keyAt(0, 0, 500 + i) });
    }
  }
  const soot = charInk(mood);
  const discs: number[] = [];
  const patches: number[][] = [];
  // Never closer than six units, so a wide view is not a grey screen of dots.
  const cell = Math.max(9, 6 / sheet.k);
  const each = input.inkOnly ? 3 : 1;
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const roll = (extra: number) => rand01(FIXED, ASH, ix, iy, extra);
      const mx = (ix + roll(0)) * cell;
      const my = (iy + roll(1)) * cell;
      const burn = harm.burn(mx, my);
      if (burn < 0.45 || wet(mx, my)) continue;
      // Ash lies in drifts: some cells thick with it, some bare.
      const thick = roll(2);
      for (let n = 0; n < each * (thick > 0.75 ? 5 : thick > 0.3 ? 2 : 0); n++) {
        const x = sheet.x(mx) + (roll(10 + 2 * n) - 0.5) * cell * sheet.k * 0.8;
        const y = sheet.y(my) + (roll(11 + 2 * n) - 0.5) * cell * sheet.k * 0.8;
        discs.push(x, y, 0.5 + 0.4 * roll(40 + n) + sheet.len(0.08));
      }
      if (burn < 0.6) continue;
      if (roll(3) < 0.16) {
        const r = sheet.len(1.5 + 4 * roll(4));
        patches.push(blobPath(FIXED, keyAt(mx, my, 1), sheet.x(mx), sheet.y(my), r, r * 0.6, 16));
      }
      if (roll(5) < 0.26 * half && !isDraft(input)) {
        const [dx, dy] = direction(roll(6) * 2 * Math.PI);
        const run = Math.max(2.2, sheet.len(1.2 + 2 * roll(7)));
        const [x, y] = [sheet.x(mx), sheet.y(my)];
        pen.tick(x, y, x + dx * run, y + dy * run * 0.6, { id: "ash-stick", weight: 1, rgb: soot, alpha: 0.6, key: keyAt(mx, my, 2) });
      }
    }
  }
  if (patches.length) brush.wash(shapeOf(patches, true), { id: "ash:patch", pigment: "shadow", strength: 0.11 * half, key: keyAt(0, 0, 503) });
  if (discs.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(discs), rgb: soot, alpha: 0.35 + (input.inkOnly ? 0.15 : 0) });
  pen.flush(sink, "ink");
}

/** A garden burnt over: a ragged black patch inside its bounds, never the neat shape of the plot. `ring` is in sheet units. */
export function ashPatch(ring: ArrayLike<number>, key: number): number[] {
  const n = ring.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += ring[2 * i] / n;
    cy += ring[2 * i + 1] / n;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < 4; p++) {
      const f = p / 4;
      const x = lerp(ring[2 * i], ring[2 * ((i + 1) % n)], f);
      const y = lerp(ring[2 * i + 1], ring[2 * ((i + 1) % n) + 1], f);
      const reach = 0.72 + 0.28 * rand01(FIXED, ASH, key, 4 * i + p);
      out.push(cx + (x - cx) * reach, cy + (y - cy) * reach);
    }
  }
  return out;
}
