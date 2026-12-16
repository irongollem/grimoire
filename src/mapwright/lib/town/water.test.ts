import { describe, expect, it } from "vitest";
import { nearestOnSegment } from "@/mapwright/lib/polyline";
import type { Course } from "@/mapwright/lib/strokes";
import type { TerrainWindow } from "@/mapwright/lib/terrain";
import { drainPuddles, indexCourses, SITE_COAST_ID, waterBodies } from "@/mapwright/lib/town/water";
import type { Point, Stroke } from "@/mapwright/public/types";

/** A window of 8 m nodes from the origin, dry (1) but for the nodes `wet` picks (-1). */
function sheet(wet: (c: number, r: number) => boolean, size = 9): TerrainWindow {
  const height = new Float32Array(size * size);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) height[r * size + c] = wet(c, r) ? -1 : 1;
  return { lod: 3, step: 8, ix0: 0, iy0: 0, cols: size, rows: size, channels: { height } };
}

function course(strokeId: string, points: Point[], half: number): Course {
  return { strokeId, points, halfWidth: points.map(() => half) };
}

const none = new Set<string>();
const bodies = (window: TerrainWindow, courses: Course[] = [], siteIds: ReadonlySet<string> = none) =>
  waterBodies({ courses, window, proposedIds: none, siteIds, painted: [] });

const pond = (c: number, r: number) => c >= 3 && c <= 4 && r >= 3 && r <= 4;

describe("waterBodies", () => {
  it("traces a pond as one closed shore halfway between wet and dry nodes", () => {
    const [lake, ...rest] = bodies(sheet(pond));
    expect(rest).toEqual([]);
    const shore = lake.banks[0];
    expect(shore).toHaveLength(9);
    expect(shore[0]).toEqual(shore[8]);
    // Nodes 3..4 at 8 m are wet, so the shore runs from 20 to 36.
    expect(Math.min(...shore.map(([x]) => x))).toBe(20);
    expect(Math.max(...shore.map(([, y]) => y))).toBe(36);
    expect(lake.id).toBe(`lake-${shore[0][0] * 2}_${shore[0][1] * 2}`);
  });

  it("keeps two ponds that only touch at a corner apart", () => {
    const window = sheet((c, r) => (c === 3 && r === 3) || (c === 4 && r === 4));
    expect(bodies(window).map((body) => body.banks[0].length)).toEqual([5, 5]);
  });

  it("drops a sliver of under four points", () => {
    expect(bodies(sheet((c, r) => c === 0 && r === 0))).toEqual([]);
  });

  it("leaves a river's own wet nodes to the river", () => {
    const river = course("r", [[-40, 28], [100, 28]], 6);
    const window = sheet((_, r) => r === 3 || r === 4);
    expect(bodies(window, [river]).map((body) => body.kind)).toEqual(["river"]);
  });

  it("offsets a river's banks by its half-width, left and right", () => {
    const [river] = bodies(sheet(() => false), [course("r", [[0, 40], [30, 40], [60, 40]], 5)]);
    expect(river.banks.map((line) => line.map(([, y]) => y))).toEqual([
      [35, 35, 35],
      [45, 45, 45],
    ]);
  });

  it("says where each river came from", () => {
    const courses = ["site-river-0", "proposed-river", "dm"].map((id, i) =>
      course(id, [[0, i * 100], [50, i * 100]], 5),
    );
    const out = waterBodies({
      courses,
      window: sheet(() => false),
      proposedIds: new Set(["site-river-0", "proposed-river"]),
      siteIds: new Set(["site-river-0"]),
      painted: [],
    });
    expect(out.map((body) => body.source)).toEqual(["site", "seed", "brush"]);
  });

  it("gives two rivers from one spring different ids", () => {
    const twins = [course("a", [[0, 0], [50, 0]], 5), course("b", [[0, 0], [0, 50]], 5)];
    const ids = bodies(sheet(() => false), twins).map((body) => body.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("calls a shore running off a coastal sheet the sea, and a pond still a lake", () => {
    const window = sheet((c, r) => r <= 1 || (c >= 3 && c <= 4 && r >= 5 && r <= 6));
    const kinds = bodies(window, [], new Set([SITE_COAST_ID])).map((body) => body.kind);
    expect(kinds).toEqual(["sea", "lake"]);
    expect(bodies(window).map((body) => body.kind)).toEqual(["lake", "lake"]);
  });
});

describe("drainPuddles", () => {
  /** Wet nodes left after draining, on 8 m nodes (64 square metres each). */
  const left = (wet: (c: number, r: number) => boolean, courses: Course[] = [], painted: Stroke[] = []) => {
    const window = sheet(wet, 12);
    drainPuddles(window, courses, painted);
    return window.channels.height!.filter((h) => h < 0).length;
  };
  const block = (wide: number, high: number) => (c: number, r: number) => c >= 2 && c < 2 + wide && r >= 2 && r < 2 + high;

  it("drains a patch under 1500 square metres and keeps one over", () => {
    // 23 nodes are 1472 square metres, 24 are 1536.
    expect(left((c, r) => block(6, 4)(c, r) && !(c === 2 && r === 2))).toBe(0);
    expect(left(block(6, 4))).toBe(24);
  });

  it("counts nodes that touch at a corner as one patch", () => {
    const two = (c: number, r: number) => block(3, 4)(c, r) || (c >= 5 && c < 8 && r >= 6 && r < 10);
    expect(left(two)).toBe(24);
  });

  it("never drains painted water", () => {
    const dab: Stroke = { id: "p", kind: "water", paths: [[[24, 24]]], radius: 10 };
    expect(left(block(3, 3), [], [dab])).toBe(9);
  });

  it("does not let a river's nodes make a patch beside it a lake", () => {
    // Rows 1 to 4 are within 8 m of the bank, so the four nodes of row 5 are a patch on their own; 28 stay.
    const river = course("r", [[-40, 20], [140, 20]], 6);
    const wet = (c: number, r: number) => r === 2 || r === 3 || (r >= 4 && r <= 5 && c >= 2 && c <= 5);
    expect(left(wet, [river])).toBe(28);
  });
});

describe("indexCourses", () => {
  it("finds the same nearest edge as checking every segment, near and far", () => {
    const points: Point[] = Array.from({ length: 60 }, (_, i): Point => [i * 47 - 1400, ((i * i * 31) % 900) - 450]);
    // A wide stretch far along: its edge can be nearer than a narrow one in a closer cell.
    const rivers = [{ strokeId: "r", points, halfWidth: points.map((_, i) => (i > 45 ? 250 : 3)) }];
    const index = indexCourses(rivers);
    for (const [x, y] of [[0, 0], [-1400, -450], [700, 900], [-3000, 2500], [260, -300]]) {
      let best = Infinity;
      for (let i = 1; i < points.length; i++) {
        const hit = nearestOnSegment(points[i - 1], points[i], x, y);
        const { halfWidth } = rivers[0];
        best = Math.min(best, hit.distance - (halfWidth[i - 1] + hit.t * (halfWidth[i] - halfWidth[i - 1])));
      }
      expect(index.nearest(x, y).gap).toBe(best);
    }
  });

  it("looks past a nearer thin river for a wide one whose bank is closer", () => {
    const index = indexCourses([
      course("thin", [[150, 0], [150, 50]], 3),
      course("wide", [[-350, 0], [-350, 50]], 250),
    ]);
    // 147 m to the thin one's edge, 100 m to the wide one's.
    expect(index.nearest(0, 25).gap).toBe(100);
  });
});
