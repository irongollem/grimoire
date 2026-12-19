import { describe, expect, it, vi } from "vitest";
import { lockedHeight } from "@/mapwright/lib/land/detailCoast";
import { regionModel, regionShape } from "@/mapwright/lib/land/regionShape";
import { good } from "@/mapwright/lib/land/detailFields";
import { DETAIL_WIDTH, FIELDS_WIDTH, HAMLET_SPACING, landDetail } from "@/mapwright/lib/land/detail";
import { landGround } from "@/mapwright/lib/land/ground";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import { BIOMES, type LandDetail } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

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
/** A settled stretch of this land's coast, seen as frame 08 sees one. */
const FRAME = { cx: 104448, cy: -153600 };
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
        // Near the coast the height is the shaped coast's (detailCoast.ts); inland it is the base's own.
        const coastal = base.shore[b] + base.edge[b] <= 2;
        for (const ch of ["height", "ridge", "warmth", "wetness", "biome", "cover", "shore", "edge", "realm"] as const) {
          if (coastal && ch !== "realm") continue;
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
    const rect = (d: LandDetail, w: number) => d.hamlets.filter((h) => Math.abs(h.x - centre.x) <= w / 2 && Math.abs(h.y - centre.y) <= w / 2 / 1.4159);
    const widths = [169_000, 100_000, 60_000, 30_000];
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
      // The land's side of the coast is the base's, however the finer ground reads there (lockedHeight, as the generator does).
      expect(lockedHeight(regionShape(model).height(h.x, h.y), here.height)).toBeGreaterThan(0);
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
      const onRoad = regionModel(model, 1).roads.some((r) => nearestOnPolyline(r.points, ex, ey).distance < 1);
      expect(atPlace || onRoad).toBe(true);
      expect(track.born).toBeGreaterThan(hamlet?.born ?? 1);
      expect(track.since).toHaveLength(track.points.length);
    }
  });

  it("works tilled fields and pasture round the settlements, none from far away and more as it narrows", () => {
    // Bug: fields drawn for the whole land, or a count that does not grow with the zoom.
    expect(landDetail(model, recipe, view(FIELDS_WIDTH * 1.2)).fields).toEqual([]);
    const some = landDetail(model, recipe, view(FIELDS_WIDTH * 0.35));
    const more = landDetail(model, recipe, view(10_000));
    const ownCount = (d: LandDetail) => d.fields.filter((f) => f.of === centre.id).length;
    const wide = landDetail(model, recipe, view(FIELDS_WIDTH * 0.8));
    expect(ownCount(some)).toBeGreaterThanOrEqual(ownCount(wide));
    expect(ownCount(more)).toBeGreaterThan(ownCount(wide));
    const ids = new Set(more.fields.map((f) => `${f.of}:${f.ring[0][0]}`));
    // Every patch of a settlement the narrow view holds is still there when the view narrows.
    // Its settlement must be inside the narrow window too: a hamlet beyond it is not there to own a field.
    const owners = new Map([...model.settlements, ...some.hamlets].map((s) => [s.id, s]));
    const near = (f: { of: string }) => {
      const owner = owners.get(f.of);
      return owner !== undefined && Math.abs(owner.x - centre.x) < 4000 && Math.abs(owner.y - centre.y) < 3000;
    };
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
        // The corners stray, so the middle of them is some metres off the point that was asked: a field on the very
        // shore may have its middle in the wash, never ground 60 m round it too.
        const dry = [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]].some(([dx, dy]) => {
          const height = ground.sample(cx + dx, cy + dy, 9).height;
          return lockedHeight(regionShape(model).height(cx + dx, cy + dy), height) > 0;
        });
        expect(dry).toBe(true);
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
    expect(good(regionShape(model), ground, ...at(flat))).toBe(true);
    expect(good(regionShape(model), ground, ...at(steep))).toBe(false);
  });

  it("has frame 08 at its own width: villages, tracks and tilled fields on a view 169 km across, and more as it narrows", () => {
    // Bug: a region that starts below 169 km (the frame's own width), so the view the maintainer approved shows none
    // of its villages, tracks or fields, or a ramp that makes a narrower view show less than a wider one.
    const at = (width: number) => landDetail(model, recipe, { cx: FRAME.cx, cy: FRAME.cy, width });
    const widths = [169_000, 100_000, 60_000, 30_000];
    const shown = widths.map(at);
    expect(shown[0].hamlets.length).toBeGreaterThanOrEqual(10);
    expect(shown[0].tracks.length).toBeGreaterThanOrEqual(10);
    expect(shown[0].fields.length).toBeGreaterThan(0);
    expect(shown[0].fields.some((f) => f.kind === "tilled")).toBe(true);
    // In the one narrowest rect, each count only grows as the view narrows.
    const rect = { x0: FRAME.cx - 15_000, x1: FRAME.cx + 15_000, y0: FRAME.cy - 10_600, y1: FRAME.cy + 10_600 };
    const within = (x: number, y: number) => x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1;
    const counts = shown.map((d) => [
      d.hamlets.filter((h) => within(h.x, h.y)).length,
      d.tracks.filter((t) => within(t.points[0][0], t.points[0][1])).length,
      d.fields.filter((f) => within(f.ring[0][0], f.ring[0][1])).length,
    ]);
    for (let k = 0; k + 1 < widths.length; k++) {
      for (let c = 0; c < 3; c++) expect(counts[k][c], `count ${c} from ${widths[k]} to ${widths[k + 1]}`).toBeLessThanOrEqual(counts[k + 1][c]);
    }
    expect(counts[3][0]).toBeGreaterThan(counts[0][0]);
    // Whatever the wider view shows of a village stays: the same village, the same name, the same track.
    for (let k = 0; k + 1 < widths.length; k++) {
      const narrower = new Map(shown[k + 1].hamlets.map((h) => [h.id, h]));
      const tracks = new Set(shown[k + 1].tracks.map((t) => t.id));
      for (const h of shown[k].hamlets) {
        if (!within(h.x, h.y)) continue;
        expect(narrower.get(h.id)?.name, `${h.id} at ${widths[k + 1]}`).toBe(h.name);
        // A village cut off by water has no track at any width; one that has a track keeps it.
        if (shown[k].tracks.some((t) => t.id === `track-${h.id}`)) expect(tracks.has(`track-${h.id}`)).toBe(true);
      }
    }
  });

  it("names no two villages alike in a window of 120 km, and a village keeps its name when the window pans", () => {
    // Bug: a fresh set of taken names per hamlet (17 of 102 names repeated in one window), or names drawn in window
    // order, so a village is called something else once the view moves.
    for (const seed of [1, 3, 7]) {
      const own = rolledLand({ seed });
      const land = landOf(own);
      const around = land.settlements.find((s) => s.tier >= 1) ?? land.settlements[0];
      const here = landDetail(land, own, { cx: around.x, cy: around.y, width: 120_000 });
      const panned = landDetail(land, own, { cx: around.x + 31_000, cy: around.y + 17_000, width: 120_000 });
      for (const d of [here, panned]) {
        expect(d.hamlets.length).toBeGreaterThan(20);
        expect(new Set(d.hamlets.map((h) => h.name)).size, `seed ${seed}`).toBe(d.hamlets.length);
        const base = new Set(land.settlements.map((s) => s.name));
        for (const h of d.hamlets) expect(base.has(h.name), `${h.name} is a town's too`).toBe(false);
      }
      const names = new Map(here.hamlets.map((h) => [h.id, h.name]));
      let shared = 0;
      for (const h of panned.hamlets) {
        const was = names.get(h.id);
        if (was === undefined) continue;
        expect(h.name, h.id).toBe(was);
        shared++;
      }
      expect(shared).toBeGreaterThan(5);
    }
  }, 30_000);
});
