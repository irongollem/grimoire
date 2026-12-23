/*
 * A little smoke while a fire is fresh (#1456 M3b). Apart from declineFire.ts because it asks the buildings which
 * houses burned.
 */
import { hash32, rand01, stage } from "@/mapwright/lib/hash";
import { houseHurt } from "@/mapwright/lib/ink/declineBuildings";
import { charInk } from "@/mapwright/lib/ink/declineFire";
import { blobPath } from "@/mapwright/lib/ink/declineFrost";
import { isDraft } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import type { Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f19e;
const SMOKE = stage("ink.fire.smoke");
const EDGE = stage("ink.fire.edge");

/** Of the burned shells, this share still smokes. */
const SMOKING = 1 / 9;

/** Smoke off one burned house in nine, while the fire is fresh: waning, under the fire cause, and never in a draft. */
export function smokeOver(input: DrawInput, sink: OpSink): void {
  const { harm, decline, town, t, sheet, pen, mood } = input;
  if (harm?.cause !== "fire" || decline !== "waning" || isDraft(input)) return;
  const soot = charInk(mood);
  for (const building of town.buildings) {
    const part = building.parts[0];
    if (!part || building.born > t) continue;
    const [cx, cy] = ringCentroid(part.ring);
    if (!sheet.visible(cx, cy, 30) || rand01(FIXED, SMOKE, hash32(0, EDGE, Math.round(cx), Math.round(cy)), 0) >= SMOKING) continue;
    if (houseHurt(input, building) !== "burned") continue;
    const key = keyAt(cx, cy, 77);
    const roll = (i: number) => rand01(FIXED, SMOKE, key, i);
    const length = 24 + 14 * roll(1);
    const [x, y] = [sheet.x(cx), sheet.y(cy)];
    const curl = (spread: number): number[] => {
      const points: number[] = [];
      for (let i = 0; i <= 8; i++) {
        const f = i / 8;
        // An S that widens and leans up and to the right.
        const sway = (f < 0.5 ? f * (0.5 - f) : -(f - 0.5) * (1 - f)) * length * 1.1;
        points.push(x + f * length * 0.55 + sway + spread * f * length * 0.14, y - f * length);
      }
      return points;
    };
    // A pale body under the two strands, or the smoke is lost against char and ash.
    pen.line(curl(0), false, { id: "smoke", weight: 3, rgb: mood.hand.paperRgb, alpha: 0.75, taper: true, key });
    for (const [strand, spread] of [[0, -1], [1, 1]] as const) pen.line(curl(spread), false, { id: "smoke", weight: 1, rgb: soot, alpha: 0.6, taper: true, key: key + strand });
    pen.line(blobPath(FIXED, key + 9, x + length * 0.62, y - length * 1.05, length * 0.14, length * 0.1, 7), false, { id: "smoke", weight: 0, rgb: soot, alpha: 0.5, key: key + 9 });
  }
  pen.flush(sink, "ink");
}
