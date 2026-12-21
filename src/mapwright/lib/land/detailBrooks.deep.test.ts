import { describe, expect, it } from "vitest";
import { BROOKS_FULL, BROOKS_WIDTH, landDetail } from "@/mapwright/lib/land/detail";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { regionModel, regionShape } from "@/mapwright/lib/land/regionShape";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";
import type { LandRiver } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";

const recipe = rolledLand({ seed: 7 });
const model = landOf(recipe);
/** A place with many brooks about it at a middling width, so the facts below have something to hold. */
const centre = model.settlements
  .filter((s) => s.tier >= 1)
  .map((s) => {
    const inBox = (width: number): number =>
      landDetail(model, recipe, { cx: s.x, cy: s.y, width }).brooks.reduce((sum, b) => sum + b.points.filter(([x, y]) => Math.abs(x - s.x) < 8_000 && Math.abs(y - s.y) < 5_000).length, 0);
    const wide = inBox(60_000);
    return { s, n: wide === 0 ? 0 : wide + 2 * inBox(BROOKS_FULL) };
  })
  .sort((a, b) => b.n - a.n)[0]?.s;
if (!centre) throw new Error("The test land has no town.");
const view = (width: number, dx = 0, dy = 0): View => ({ cx: centre.x + dx, cy: centre.y + dy, width });
const baseIds = new Set(model.rivers.map((r) => r.id));

/** Whether the brook runs on to a base river or brook, to a lake or to the sea, by way of the brooks it joins. */
function ends(brook: LandRiver, all: Map<string, LandRiver>): boolean {
  let at: LandRiver | undefined = brook;
  for (let hops = 0; hops < 200 && at; hops++) {
    if (!at.joins) return at.sea || at.lake !== undefined;
    if (baseIds.has(at.joins)) return true;
    at = all.get(at.joins);
  }
  return false;
}

describe("the brooks of a region", () => {
  it("are none in a view wider than the brook width, and the land's own brooks are untouched", () => {
    // Bug: tributaries drawn at a width where the base land's brooks already say all there is to say.
    expect(landDetail(model, recipe, view(BROOKS_WIDTH * 1.01)).brooks).toEqual([]);
    expect(landDetail(model, recipe, view(BROOKS_FULL / 2)).brooks.length).toBeGreaterThan(3);
  });

  it("flow into something: every one ends in a base river or brook, a lake or the sea, from a head, on land", () => {
    // Bug: a brook that stops in a field, or one that runs on into the sea by itself.
    const detail = landDetail(model, recipe, view(BROOKS_FULL));
    const all = new Map(detail.brooks.map((b) => [b.id, b]));
    expect(detail.brooks.length).toBeGreaterThan(8);
    for (const brook of detail.brooks) {
      expect(brook.brook).toBe(true);
      expect(brook.points.length).toBeGreaterThan(3);
      expect(brook.flow.length).toBe(brook.points.length);
      expect(ends(brook, all), brook.id).toBe(true);
      expect(brook.sea === (brook.joins === undefined && brook.lake === undefined), brook.id).toBe(true);
      if (brook.joins !== undefined) {
        const target = [...regionModel(model).rivers, ...detail.brooks].find((r) => r.id === brook.joins);
        expect(target, brook.id).toBeDefined();
        const [ex, ey] = brook.points[brook.points.length - 1];
        expect(nearestOnPolyline(target?.points ?? [], ex, ey).distance, brook.id).toBeLessThan(1);
      }
      // Never on the sea, bar the last point, which is where it meets the sea or a river's mouth.
      const shape = regionShape(model);
      for (const [x, y] of brook.points.slice(0, -1)) expect(shape.height(x, y), brook.id).toBeGreaterThan(0);
      // Flow grows downstream, so a head is where the least is carried.
      expect(brook.flow[0]).toBeLessThanOrEqual(brook.flow[brook.flow.length - 1]);
    }
  });

  it("grow in number as the view narrows, and a brook shown wide is still there narrower", () => {
    // Bug: a flicker, brooks that come and go between two zoom steps, or fewer of them the closer one looks.
    const inBox = (x: number, y: number) => Math.abs(x - centre.x) < 8_000 && Math.abs(y - centre.y) < 5_000;
    const widths = [BROOKS_WIDTH * 0.95, 100_000, 80_000, 60_000, 40_000, BROOKS_FULL];
    const lengths = widths.map((width) =>
      landDetail(model, recipe, view(width)).brooks.reduce((n, b) => n + b.points.filter(([x, y]) => inBox(x, y)).length, 0),
    );
    for (let i = 1; i < lengths.length; i++) expect(lengths[i], `at ${widths[i]}`).toBeGreaterThanOrEqual(lengths[i - 1]);
    expect(lengths[lengths.length - 1]).toBeGreaterThan(lengths[0]);
    expect(lengths[lengths.length - 1]).toBeGreaterThan(40);
    // The brooks of a wide view lie on the narrow view's.
    const wide = landDetail(model, recipe, view(60_000)).brooks;
    const near = landDetail(model, recipe, view(BROOKS_FULL)).brooks;
    let checked = 0;
    for (const brook of wide) {
      for (const [x, y] of brook.points.filter(([px, py]) => inBox(px, py))) {
        const close = near.some((b) => b.points.some(([bx, by]) => (bx - x) * (bx - x) + (by - y) * (by - y) < 700 * 700));
        expect(close, `${brook.id} at ${x},${y}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
    // Six land details and a sweep: about 5 s on a quiet machine, so the default 5 s limit flaked under load.
  }, 30_000);

  it("do not move with the window: the same brook is the same line from two views", () => {
    // Bug: a drainage worked out inside the window, so a brook changes its course when the view is dragged.
    const a = landDetail(model, recipe, view(30_000, 0, 0)).brooks;
    const b = landDetail(model, recipe, view(30_000, 6_000, -4_000)).brooks;
    const byId = new Map(b.map((x) => [x.id, x]));
    let shared = 0;
    for (const brook of a) {
      const other = byId.get(brook.id);
      if (!other) continue;
      expect(other.points).toEqual(brook.points);
      shared++;
    }
    expect(shared).toBeGreaterThan(3);
    expect(landDetail(model, recipe, view(30_000)).brooks).toEqual(a);
  });
});
