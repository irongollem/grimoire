import { describe, expect, it } from "vitest";
import { landGround } from "@/mapwright/lib/land/ground";
import { rolledLand } from "@/mapwright/lib/land/landKit";
import { SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";
import { LAND_SHEET } from "@/mapwright/public/land";

describe("the sheet's frame", () => {
  it("keeps four per cent of the sheet's width and height in sea on every side, at every seed", () => {
    // Bug: a coast that runs off the left or top of the frame because the fade to sea reached land at the rim.
    const margin = 0.04;
    for (let seed = 1; seed <= 20; seed++) {
      const ground = landGround(rolledLand({ seed, landmass: 0.9, broken: 0.9 }));
      const lod = 10;
      const step = 1 << lod;
      for (let y = LAND_SHEET.y0; y <= LAND_SHEET.y1; y += step) {
        for (let x = LAND_SHEET.x0; x <= LAND_SHEET.x1; x += step) {
          const inset = Math.min(0.5 - Math.abs(x / SHEET_W), 0.5 - Math.abs(y / SHEET_H));
          if (inset >= margin) continue;
          expect(ground.sample(x, y, lod).height, `seed ${seed} at ${x},${y}`).toBeLessThanOrEqual(0);
        }
      }
    }
  });
});
