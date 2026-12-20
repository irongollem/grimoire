/*
 * A flat fake Ground for the tests of the town stages (#1456): flat unless told otherwise, no woods, and at
 * most one straight river that flows west to east.
 */
import type { Course } from "@/mapwright/lib/strokes";
import { TOWN_HALF } from "@/mapwright/lib/town/params";
import type { Ground } from "@/mapwright/lib/town/stageTypes";
import type { Grid, WaterBody } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres between the points of the fake river. */
const COURSE_STEP = 20;
const GRID_STEP = TOWN_HALF / 10;
const FLAT = 5;

export function testGround(
  options: {
    river?: { y: number; halfWidth: number } | null;
    heightAt?: (x: number, y: number) => number;
  } = {},
): Ground {
  const { river = null, heightAt = () => FLAT } = options;

  function grid(value: (x: number, y: number) => number): Grid {
    const nodes = (2 * TOWN_HALF) / GRID_STEP + 1;
    const values: number[] = [];
    for (let r = 0; r < nodes; r++) {
      for (let c = 0; c < nodes; c++) values.push(value(-TOWN_HALF + c * GRID_STEP, -TOWN_HALF + r * GRID_STEP));
    }
    return { x0: -TOWN_HALF, y0: -TOWN_HALF, step: GRID_STEP, cols: nodes, rows: nodes, values };
  }

  let mainCourse: Course | null = null;
  const water: WaterBody[] = [];
  if (river) {
    const points: Point[] = [];
    for (let x = -TOWN_HALF; x <= TOWN_HALF; x += COURSE_STEP) points.push([x, river.y]);
    const halfWidth = points.map(() => river.halfWidth);
    mainCourse = { strokeId: "river", points, halfWidth };
    water.push({
      id: "river",
      kind: "river",
      source: "seed",
      course: { points, halfWidth },
      banks: [
        points.map(([x, y]): Point => [x, y - river.halfWidth]),
        points.map(([x, y]): Point => [x, y + river.halfWidth]),
      ],
      area: [
        [
          [-TOWN_HALF, river.y - river.halfWidth],
          [TOWN_HALF, river.y - river.halfWidth],
          [TOWN_HALF, river.y + river.halfWidth],
          [-TOWN_HALF, river.y + river.halfWidth],
          [-TOWN_HALF, river.y - river.halfWidth],
        ],
      ],
    });
  }

  return {
    bounds: { x0: -TOWN_HALF, y0: -TOWN_HALF, x1: TOWN_HALF, y1: TOWN_HALF },
    height: heightAt,
    cover: () => 0,
    clear: () => 0,
    brushedForest: () => false,
    cliff: () => false,
    crags: [],
    hilly: false,
    waterGap: (_x, y) => (river ? Math.abs(y - river.y) - river.halfWidth : Infinity),
    side: (_x, y) => (!river || y < river.y ? 1 : -1),
    mainCourse,
    water,
    heightGrid: grid(heightAt),
    coverGrid: grid(() => 0),
  };
}
