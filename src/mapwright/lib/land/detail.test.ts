import { describe, expect, it } from "vitest";
import { good } from "@/mapwright/lib/land/detailFields";
import { DETAIL_WIDTH, FIELDS_WIDTH, HAMLET_SPACING, landDetail } from "@/mapwright/lib/land/detail";
import { landGround } from "@/mapwright/lib/land/ground";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { BIOMES, type LandDetail } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";

const recipe = rolledLand({ seed: 7 });
const model = landOf(recipe);
const ground = landGround(recipe);
/** A town on good ground: the middle of a view that has farms and hamlets to show. */
const centre = model.settlements.find((s) => {
  const here = ground.sample(s.x, s.y, 9);
  return s.tier === 1 && here.ridge < 0.1 && here.biome === BIOMES.indexOf("grass");
});
if (!centre) throw new Error("The test land has no town on grass.");
const view = (width: number): View => ({ cx: centre.x, cy: centre.y, width });
const key = (h: { id: string }) => h.id;

describe("a region of the land", () => {
  it("is the base land when the view is wider than the detail width", () => {
    // Bug: detail made for a view of the whole land, so every wide view pays for hamlets nobody can see.
    const wide = landDetail(model, recipe, view(DETAIL_WIDTH * 1.01));
    expect(wide.grid).toBe(model.grid);
    expect(wide.lod).toBe(model.grid.lod);
    expect([wide.hamlets, wide.tracks, wide.fields]).toEqual([[], [], []]);
    const near = landDetail(model, recipe, view(DETAIL_WIDTH * 0.5));
    expect(near.grid.lod).toBeLessThan(model.grid.lod);
  });

  it("refines the base fields: every coarse node of the window keeps the value the land has", () => {
    // Bug: a window that is a second generation, so zooming in moves the coast or the mountains.
    const detail = landDetail(model, recipe, view(60_000));
    const { grid } = detail;
    const base = model.grid;
    const stride = base.step / grid.step;
    let compared = 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const x = grid.ix0 + c;
        const y = grid.iy0 + r;
        if (x % stride !== 0 || y % stride !== 0) continue;
        const b = (y / stride - base.iy0) * base.cols + (x / stride - base.ix0);
        const w = r * grid.cols + c;
        for (const ch of ["height", "ridge", "warmth", "wetness", "biome", "cover", "shore", "edge", "realm"] as const) {
          expect(grid[ch][w], `${ch} at ${x},${y}`).toBe(base[ch][b]);
        }
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(20);
  });

  it("is the same from the same view, and changes nothing the base land drew", () => {
    // Bug: a detail pass that mutates the model (a hamlet pushed into settlements) or depends on call order.
    const before = JSON.stringify([model.settlements, model.roads, model.borders, model.realms, model.rivers, model.coast]);
    const heights = model.grid.height.slice();
    const a = landDetail(model, recipe, view(30_000));
    const b = landDetail(model, recipe, view(30_000));
    expect(b.hamlets).toEqual(a.hamlets);
    expect(b.tracks).toEqual(a.tracks);
    expect(b.fields).toEqual(a.fields);
    expect(b.grid.height).toEqual(a.grid.height);
    expect(JSON.stringify([model.settlements, model.roads, model.borders, model.realms, model.rivers, model.coast])).toBe(before);
    expect(model.grid.height).toEqual(heights);
  });

  it("shows a hamlet at every width narrower than the width it first shows at", () => {
    // Bug: a density that jumps about as the view narrows, so a hamlet blinks out when you zoom further in.
    const rect = (d: LandDetail, w: number) => d.hamlets.filter((h) => Math.abs(h.x - centre.x) <= w / 2 && Math.abs(h.y - centre.y) <= w / 2 / 1.4);
    const widths = [120_000, 60_000, 30_000, 15_000];
    const shown = widths.map((w) => landDetail(model, recipe, view(w)));
    for (let k = 0; k + 1 < widths.length; k++) {
      const narrower = new Set(shown[k + 1].hamlets.map(key));
      const inside = rect(shown[k], widths[k + 1]);
      for (const h of inside) expect(narrower.has(h.id), `${h.id} at ${widths[k + 1]}`).toBe(true);
    }
    // In the one narrowest rect, what shows only grows as the view narrows.
    const inNarrow = shown.map((d) => rect(d, widths[3]).length);
    for (let k = 0; k + 1 < inNarrow.length; k++) expect(inNarrow[k]).toBeLessThanOrEqual(inNarrow[k + 1]);
    expect(inNarrow[0]).toBeLessThan(inNarrow[3]);
    expect(shown[3].hamlets.length).toBeGreaterThan(2);
    expect(shown[0].hamlets.length).toBeGreaterThan(0);
  });

  it("puts hamlets on dry, low ground, clear of the coarse settlements", () => {
    // Bug: a hamlet in the sea, on a peak, or on top of a town.
    const detail = landDetail(model, recipe, view(30_000));
    expect(detail.hamlets.length).toBeGreaterThan(2);
    for (const h of detail.hamlets) {
      const here = ground.sample(h.x, h.y, 9);
      expect(here.height).toBeGreaterThan(0);
      expect(here.ridge).toBeLessThan(0.24);
      expect(h.tier).toBe(0);
      for (const s of model.settlements) expect(Math.hypot(s.x - h.x, s.y - h.y)).toBeGreaterThanOrEqual(HAMLET_SPACING);
    }
    expect(new Set(detail.hamlets.map((h) => h.id)).size).toBe(detail.hamlets.length);
  });

  it("runs a track from each hamlet to a road or a settlement, born after both", () => {
    // Bug: a track that ends in a field, or one drawn before the place it leaves.
    const detail = landDetail(model, recipe, view(30_000));
    expect(detail.tracks.length).toBeGreaterThan(0);
    const hamlets = new Map(detail.hamlets.map((h) => [h.id, h]));
    for (const track of detail.tracks) {
      const hamlet = hamlets.get(track.from);
      expect(hamlet).toBeDefined();
      expect(track.cls).toBe(0);
      expect(track.points[0]).toEqual([hamlet?.x, hamlet?.y]);
      const [ex, ey] = track.points[track.points.length - 1];
      const atPlace = model.settlements.some((s) => s.x === ex && s.y === ey);
      const onRoad = model.roads.some((r) => nearestOnPolyline(r.points, ex, ey).distance < 1);
      expect(atPlace || onRoad).toBe(true);
      expect(track.born).toBeGreaterThan(hamlet?.born ?? 1);
      expect(track.since).toHaveLength(track.points.length);
    }
  });

  it("works tilled fields and pasture round the settlements, none from far away and more as it narrows", () => {
    // Bug: fields drawn for the whole land, or a count that does not grow with the zoom.
    expect(landDetail(model, recipe, view(FIELDS_WIDTH * 1.2)).fields).toEqual([]);
    const some = landDetail(model, recipe, view(FIELDS_WIDTH * 0.7));
    const more = landDetail(model, recipe, view(10_000));
    const ownCount = (d: LandDetail) => d.fields.filter((f) => f.of === centre.id).length;
    expect(ownCount(more)).toBeGreaterThan(ownCount(some));
    const ids = new Set(more.fields.map((f) => `${f.of}:${f.ring[0][0]}`));
    // Every patch of a settlement the narrow view holds is still there when the view narrows.
    const near = (f: { ring: [number, number][] }) => Math.abs(f.ring[0][0] - centre.x) < 4000 && Math.abs(f.ring[0][1] - centre.y) < 4000;
    const nearSome = some.fields.filter(near);
    expect(nearSome.length).toBeGreaterThan(0);
    for (const f of nearSome) expect(ids.has(`${f.of}:${f.ring[0][0]}`), f.of).toBe(true);
    expect(more.fields.some((f) => f.kind === "tilled")).toBe(true);
    expect(more.fields.some((f) => f.kind === "pasture")).toBe(true);
  });

  it("works only open, level, good ground: no field in a wood, a desert or the sea", () => {
    // Bug: a field ploughed in the forest, which the picture then draws under the trees.
    const owners = model.settlements.filter((s) => s.tier <= 1).slice(0, 24);
    let checked = 0;
    for (const owner of owners) {
      const fields = landDetail(model, recipe, { cx: owner.x, cy: owner.y, width: 8000 }).fields;
      for (const f of fields) {
        const cx = f.ring.reduce((a, p) => a + p[0], 0) / 4;
        const cy = f.ring.reduce((a, p) => a + p[1], 0) / 4;
        const here = ground.sample(cx, cy, 9);
        expect(here.height).toBeGreaterThan(0);
        expect(here.cover).toBe(0);
        expect(here.ridge).toBeLessThan(0.15);
        expect(["grass", "steppe", "savanna"]).toContain(BIOMES[here.biome]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it("calls ground workable only where it is level and open", () => {
    // Bug: a patch ploughed up a mountainside because only the biome was asked.
    const { grid } = model;
    const at = (i: number): [number, number] => [(grid.ix0 + (i % grid.cols)) * grid.step, (grid.iy0 + Math.floor(i / grid.cols)) * grid.step];
    const grass = BIOMES.indexOf("grass");
    const flat = grid.biome.findIndex((b, i) => b === grass && grid.cover[i] === 0 && grid.ridge[i] < 0.05 && grid.height[i] > 0);
    const steep = grid.biome.findIndex((b, i) => b === grass && grid.cover[i] === 0 && grid.ridge[i] > 0.2 && grid.ridge[i] < 0.6);
    expect(flat).toBeGreaterThan(-1);
    expect(steep).toBeGreaterThan(-1);
    expect(good(ground, ...at(flat))).toBe(true);
    expect(good(ground, ...at(steep))).toBe(false);
  });

  it("is quick enough for a drag: a 40 km window in well under a second and a half", () => {
    // Bug: a region that regenerates the land (or samples every cell twice) and stalls the pan.
    landDetail(model, recipe, view(40_000));
    const start = performance.now();
    const detail = landDetail(model, recipe, view(40_000));
    const ms = performance.now() - start;
    expect(detail.grid.cols * detail.grid.rows).toBeGreaterThan(5000);
    expect(ms).toBeLessThan(1500);
  });
});
