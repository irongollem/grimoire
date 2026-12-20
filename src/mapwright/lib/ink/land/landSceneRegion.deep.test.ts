import { outOfLakes } from "@/mapwright/lib/ink/land/landLakes";
import { describe, expect, it, vi } from "vitest";
import { landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { landInput } from "@/mapwright/lib/ink/land/landSceneKit";
import { landDetail } from "@/mapwright/lib/land/detail";
import { heightAt } from "@/mapwright/lib/land/grid";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { SHEET_H, SHEET_W } from "@/mapwright/lib/land/params";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { View } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

describe("a region's drawing", () => {
  it("cuts its coast from the window's ground and shapes the rivers with it, so every mouth is on the coast", () => {
    // Bug: coast and rivers shaped apart: at region zoom a river stops short of the shore or runs out into the sea.
    let mouths = 0;
    for (const seed of [3, 7]) {
      const recipe = rolledLand({ seed });
      const model = landOf(recipe);
      const centres = [{ x: -96256, y: -32768 }, ...model.settlements.filter((s) => s.tier >= 1).slice(0, 3)];
      for (const width of [169_000, 100_000, 60_000, 30_000]) {
        for (const c of centres) {
          const view: View = { cx: c.x, cy: c.y, width };
          const detail = landDetail(model, recipe, view);
          const draw = landDrawOf(landInput({ model, view, detail, seed }));
          expect(draw.grid).toBe(detail.grid);
          expect(draw.coast).not.toEqual(outOfLakes(model.coast, model.lakes));
          for (const river of draw.model.rivers) {
            if (!river.sea || river.brook) continue;
            const [x, y] = river.points[river.points.length - 1];
            if (Math.abs(x - view.cx) > width / 2 || Math.abs(y - view.cy) > (width * SHEET_H) / SHEET_W / 2) continue;
            mouths++;
            if (heightAt(draw.grid, x, y) <= 0) continue;
            const near = Math.min(...draw.coast.map((line) => nearestOnPolyline(line, x, y).distance));
            expect(near, `${seed} ${river.id} at ${width}`).toBeLessThanOrEqual(400);
          }
        }
      }
    }
    expect(mouths).toBeGreaterThan(30);
  }, 60_000);
});
