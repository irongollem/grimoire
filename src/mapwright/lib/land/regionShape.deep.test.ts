import { describe, expect, it, vi } from "vitest";
import { outOfLakes } from "@/mapwright/lib/ink/land/landLakes";
import { riverWidth } from "@/mapwright/lib/ink/land/landLines";
import { landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { LAND_SIZE, landInput } from "@/mapwright/lib/ink/land/landSceneKit";
import { landDetail } from "@/mapwright/lib/land/detail";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { heightAt } from "@/mapwright/lib/land/grid";
import { inLake } from "@/mapwright/lib/land/lakes";
import { seaOf } from "@/mapwright/lib/land/ocean";
import { DETAIL_WIDTH, FRAME_WIDTH } from "@/mapwright/lib/land/detailParams";
import { regionAmount, regionModel, regionShape } from "@/mapwright/lib/land/regionShape";
import { SHEET_W } from "@/mapwright/lib/land/params";
import { arcLengths, nearestOnPolyline, resample } from "@/mapwright/lib/polyline";
import type { LandModel } from "@/mapwright/public/land";
import type { Point, View } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const SEEDS = [7, 11, 33];
const lands = SEEDS.map((seed) => {
  const recipe = rolledLand({ seed });
  const model = landOf(recipe);
  return { seed, recipe, model, drawn: regionModel(model, 1) };
});

/** Degrees between the ways two steps run. */
function degrees(a: Point, b: Point): number {
  const cos = (a[0] * b[0] + a[1] * b[1]) / Math.sqrt((a[0] * a[0] + a[1] * a[1]) * (b[0] * b[0] + b[1] * b[1]));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

const step = (from: Point, to: Point): Point => [to[0] - from[0], to[1] - from[1]];

/** The angle at each tributary's mouth between the way it arrives and the way its river runs on, over 600 m. */
function joinAngles(land: LandModel): number[] {
  const byId = new Map(land.rivers.map((r) => [r.id, r]));
  return land.rivers.flatMap((river) => {
    const into = river.joins === undefined ? undefined : byId.get(river.joins);
    if (!into) return [];
    const own = resample(river.points, 150);
    const theirs = resample(into.points, 150);
    const end = own[own.length - 1];
    const hit = nearestOnPolyline(theirs, end[0], end[1]).segment;
    // A mouth at the very end of the river it joins has no way on to measure against.
    if (own.length < 6 || hit + 5 >= theirs.length) return [];
    return [degrees(step(own[own.length - 5], end), step(theirs[hit], theirs[hit + 4]))];
  });
}

/** The share of a land's courses, in 2 km stretches, that run due north, south, east or west. */
function ruled(land: LandModel): number {
  let due = 0;
  let all = 0;
  for (const river of land.rivers) {
    const cut = resample(river.points, 2000);
    for (let i = 1; i < cut.length; i++) {
      const [dx, dy] = step(cut[i - 1], cut[i]).map(Math.abs);
      all++;
      if (Math.min(dx, dy) < 0.05 * Math.max(dx, dy)) due++;
    }
  }
  return due / all;
}

/** Whether a node of the open sea lies within two of the grid's steps of a point. */
function seaWithin(sea: Uint8Array, model: LandModel, x: number, y: number): boolean {
  const { cols, rows, step, ix0, iy0 } = model.grid;
  const c = Math.round(x / step) - ix0;
  const r = Math.round(y / step) - iy0;
  for (let rr = Math.max(0, r - 2); rr <= Math.min(rows - 1, r + 2); rr++) {
    for (let cc = Math.max(0, c - 2); cc <= Math.min(cols - 1, c + 2); cc++) if (sea[rr * cols + cc] === 1) return true;
  }
  return false;
}

describe("a region's courses", () => {
  it("meets every river at an angle, never square", () => {
    // Bug: the base's four-way drainage drawn as it is: tributaries arriving at 90 degrees.
    for (const { seed, model, drawn } of lands) {
      const before = joinAngles(model);
      const after = joinAngles(drawn);
      expect(after.length, `seed ${seed}`).toBeGreaterThan(20);
      const square = (angles: number[]) => angles.filter((a) => a > 70).length / angles.length;
      expect(square(before), `seed ${seed} base`).toBeGreaterThan(0.3);
      expect(square(after), `seed ${seed}`).toBeLessThan(0.05);
    }
  });

  it("leaves the lattice's straight legs behind", () => {
    // Bug: courses drawn as the base laid them, running due north or east for kilometres and turning square.
    for (const { seed, model, drawn } of lands) {
      expect(ruled(model), `seed ${seed} base`).toBeGreaterThan(0.35);
      expect(ruled(drawn), `seed ${seed}`).toBeLessThan(0.25);
    }
  });

  it("keeps every river within a line's width of where the whole land draws it", () => {
    // Bug: a meander so wide that zooming in moves the river off the line the DM saw.
    // The whole land is 640 km on a 1600-unit sheet: its widest river line is some 4 units, 1.5 km.
    const room = riverWidth(Number.MAX_VALUE, false, SHEET_W) * (SHEET_W / LAND_SIZE.width);
    expect(room).toBeLessThan(1_600);
    for (const { seed, model, drawn } of lands) {
      const byId = new Map(model.rivers.map((r) => [r.id, r]));
      model.rivers.forEach((river, i) => {
        // A tributary's last reach turns into the river it joins: that river's line is its own there.
        const into = river.joins === undefined ? undefined : byId.get(river.joins);
        const courses = into ? [river.points, into.points] : [river.points];
        const end = river.points[river.points.length - 1];
        let off = 0;
        for (const [x, y] of drawn.rivers[i].points) {
          // A mouth is carried to the coast as the region draws it.
          if (river.sea && (x - end[0]) * (x - end[0]) + (y - end[1]) * (y - end[1]) < 2_500 * 2_500) continue;
          off = Math.max(off, Math.min(...courses.map((c) => nearestOnPolyline(c, x, y).distance)));
        }
        expect(off, `seed ${seed} ${river.id}`).toBeLessThan(room);
      });
    }
  });

  it("carries a river into the lake it runs to or out of", () => {
    // Bug: a lake's shore rounded away from the river's pinned end, leaving a gap of dry land between them.
    let ends = 0;
    for (const { seed, drawn } of lands) {
      for (const river of drawn.rivers) {
        const points: [Point, string][] = [];
        if (river.lake) points.push([river.points[river.points.length - 1], river.lake]);
        if (river.from) points.push([river.points[0], river.from]);
        for (const [[x, y], id] of points) {
          const lake = drawn.lakes.find((l) => l.id === id);
          if (!lake) continue;
          ends++;
          const shore = nearestOnPolyline([...lake.ring, lake.ring[0]], x, y).distance;
          expect(inLake([lake], x, y) || shore < 100, `seed ${seed} ${river.id}`).toBe(true);
        }
      }
    }
    expect(ends).toBeGreaterThan(40);
  });

  it("cuts no coast beside a lake whose bed lies below the sea", () => {
    // Bug: the window's coast cut round the bed as well as the lake's own rounded shore, two lines side by side.
    let lakes = 0;
    for (const { seed, recipe, model } of lands) {
      const deep = model.lakes.filter((lake) => lake.level < 0 || lake.ring.some(([x, y]) => heightAt(model.grid, x, y) <= 0));
      const sea = seaOf(model.grid);
      for (const lake of deep.slice(0, 4)) {
        const [cx, cy] = lake.ring[0];
        const view: View = { cx, cy, width: 100_000 };
        const draw = landDrawOf(landInput({ model, view, detail: landDetail(model, recipe, view), seed }));
        lakes++;
        for (const [x, y] of draw.coast.flat()) {
          if (Math.abs(x - cx) > 20_000 || Math.abs(y - cy) > 14_000) continue;
          // A coast point on the lake's bed, as the base has it, is a second shore.
          const [bx, by] = regionShape(model).unwarp(x, y);
          // Where the sea itself comes up to a lake, its shore is a coast in its own right.
          if (seaWithin(sea, model, bx, by)) continue;
          expect(inLake(model.lakes, bx, by), `seed ${seed} ${lake.id} coast at ${x},${y}`).toBe(false);
        }
      }
    }
    expect(lakes).toBeGreaterThan(3);
  });

  it("draws the same course and the same coast however the view is panned", () => {
    // Bug: a course or a coast made from what the window holds, so it swims as the map is dragged.
    const { model, recipe, seed } = lands[0];
    const centre = model.settlements.find((s) => s.tier >= 1) as LandModel["settlements"][number];
    const drawAt = (view: View) => landDrawOf(landInput({ model, view, detail: landDetail(model, recipe, view), seed }));
    for (const width of [169_000, 40_000]) {
      const here: View = { cx: centre.x, cy: centre.y, width };
      const panned: View = { cx: centre.x + width * 0.13, cy: centre.y + width * 0.07, width };
      const a = drawAt(here);
      const b = drawAt(panned);
      expect(b.model.rivers).toEqual(a.model.rivers);
      expect(b.model.lakes).toEqual(a.model.lakes);
      // Every coast point well inside both windows is on the other's coast.
      const seen = ([x, y]: Point): boolean => [here, panned].every((v) => Math.abs(x - v.cx) < width * 0.4 && Math.abs(y - v.cy) < width * 0.25);
      let shared = 0;
      for (const point of a.coast.flat().filter(seen)) {
        const near = Math.min(...b.coast.map((line) => nearestOnPolyline(line, point[0], point[1]).distance));
        expect(near, `coast at ${point} width ${width}`).toBeLessThan(1);
        shared++;
      }
      expect(shared).toBeGreaterThan(50);
    }
  });

  it("is the whole land's own lines on a view too wide to be a region", () => {
    // Bug: the shaping applied to the whole-land map, which would move every land already kept.
    const { model, recipe } = lands[0];
    expect(regionModel(model, 0)).toBe(model);
    const view = { cx: 0, cy: 0, width: SHEET_W };
    const draw = landDrawOf(landInput({ model, view, detail: landDetail(model, recipe, view) }));
    expect(draw.model).toBe(model);
    expect(draw.coast).toEqual(outOfLakes(model.coast, model.lakes));
  });

  it("brings the shaping in by degrees as the view narrows", () => {
    // Bug: courses that jump from the lattice to their meanders at one width.
    const { model, drawn } = lands[0];
    const i = model.rivers.findIndex((r) => !r.brook && arcLengths(r.points).slice(-1)[0] > 40_000);
    const far = (amount: number) => {
      let off = 0;
      for (const [x, y] of regionModel(model, amount).rivers[i].points) off += nearestOnPolyline(drawn.rivers[i].points, x, y).distance;
      return off / regionModel(model, amount).rivers[i].points.length;
    };
    expect([regionAmount(SHEET_W), regionAmount(DETAIL_WIDTH), regionAmount(FRAME_WIDTH)]).toEqual([0, 0, 1]);
    const between = regionAmount((DETAIL_WIDTH + FRAME_WIDTH) / 2);
    expect(between > 0 && between < 1).toBe(true);
    expect(far(0.5)).toBeGreaterThan(far(0.95));
    expect(far(0.95)).toBeGreaterThan(far(1));
  });
});
