/*
 * Where a standing road of hill country climbs (#1456): treads across it where it is too steep to walk level, and
 * a retaining wall on its downhill side where it runs along a slope. Read from the heights at draw time, only for
 * a town of hills or mountains; nothing is stored.
 */
import { gridAt, insideAny, touches, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { chaikin } from "@/mapwright/lib/polyline";
import { quantise } from "@/mapwright/lib/town/params";
import { roadRunsAt } from "@/mapwright/lib/town/view";
import { ROAD_CLASSES, ROAD_WIDTHS } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Metres between the places a road is looked at, and to each side the ground is read across. */
const EVERY = 8;
const SPAN = 12;
/** Rise over run along the road past which it is stepped, and across it past which it is walled. */
export const STEPPED = 0.2;
export const WALLED = 0.2;
/** Units between treads, and metres a wall stands out from the road's edge. */
const TREAD = 3;
const WALL_OUT = 2;
/** Places a wall runs past, at least: a shorter one reads as a stray line. */
const WALL_LEAST = 5;
/** Units of the ticks that run down a wall's face. */
const WALL_TICK = 3;

export function inkClimbs(input: DrawInput, sink: OpSink): void {
  const { town, t, sheet, pen } = input;
  if (!town.hilly) return;
  const rect = viewRect(sheet, 40);
  const height = (x: number, y: number) => gridAt(town.ground.height, x, y);
  const inWater = insideAny(town.water.map((body) => body.area));
  const wet = (p: Point) => height(p[0], p[1]) < 0 || inWater(p);

  for (const road of town.roads) {
    if (road.kind === "bridge" || !touches(rect, road.points)) continue;
    for (const run of roadRunsAt(road, t)) {
      const points = run.points.length > 2 ? chaikin(run.points, 2) : run.points;
      const cls = ROAD_CLASSES.indexOf(run.roadClass);
      const half = Math.max(sheet.len(ROAD_WIDTHS[cls]), 3) / 2;
      let wall: Point[] = [];
      let side = 0;
      const close = () => {
        if (wall.length >= WALL_LEAST) {
          const [wx, wy] = wall[0];
          const id = `retain:${quantise(wx)}_${quantise(wy)}`;
          const line = wall.map(([x, y]): Point => [sheet.x(x), sheet.y(y)]);
          pen.line(line.flat(), false, { id, weight: 2, key: keyAt(wx, wy, 40) });
          for (let i = 1; i < line.length; i++) {
            const [px, py] = line[i - 1];
            const [qx, qy] = line[i];
            const run = Math.sqrt((qx - px) * (qx - px) + (qy - py) * (qy - py));
            if (!(run > 0)) continue;
            // Down the face: away from the road, to the side the wall was set out on.
            const nx = (-(qy - py) / run) * side * WALL_TICK;
            const ny = ((qx - px) / run) * side * WALL_TICK;
            const mx = (px + qx) / 2;
            const my = (py + qy) / 2;
            pen.tick(mx, my, mx + nx, my + ny, { id: `${id}:${i}`, weight: 1, key: keyAt(wx, wy, 41 + i) });
          }
        }
        wall = [];
      };
      for (let i = 0; i + 1 < points.length; i++) {
        const [ax, ay] = points[i];
        const dx = points[i + 1][0] - ax;
        const dy = points[i + 1][1] - ay;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (!(length > 0)) continue;
        const ux = dx / length;
        const uy = dy / length;
        const count = Math.max(1, Math.round(length / EVERY));
        for (let k = 0; k < count; k++) {
          const x = ax + (dx * (k + 0.5)) / count;
          const y = ay + (dy * (k + 0.5)) / count;
          const along = (height(x + ux * SPAN, y + uy * SPAN) - height(x - ux * SPAN, y - uy * SPAN)) / (2 * SPAN);
          const across = (height(x - uy * SPAN, y + ux * SPAN) - height(x + uy * SPAN, y - ux * SPAN)) / (2 * SPAN);
          // The water is asked only where something would be drawn: it walks every body's outline.
          const steepEither = Math.abs(along) > STEPPED || Math.abs(across) > WALLED;
          const dry = steepEither && sheet.visible(x, y, 40) && !wet([x, y]);
          if (dry && Math.abs(along) > STEPPED) {
            const steps = Math.max(2, Math.round(sheet.len(length / count) / TREAD));
            for (let s = 0; s < steps; s++) {
              const off = ((s + 0.5) / steps - 0.5) * (length / count);
              const px = sheet.x(x + ux * off);
              const py = sheet.y(y + uy * off);
              pen.tick(px - uy * half, py + ux * half, px + uy * half, py - ux * half, {
                id: `climb:${quantise(x)}_${quantise(y)}:${s}`,
                weight: 1,
                key: keyAt(x, y, 20 + s),
              });
            }
          }
          // The downhill side: `across` rises to the left of travel in map metres (y down).
          const down = dry && Math.abs(across) > WALLED ? (across > 0 ? -1 : 1) : 0;
          if (down !== side) close();
          side = down;
          if (down !== 0) {
            const out = half / sheet.k + WALL_OUT;
            wall.push([x - uy * down * out, y + ux * down * out]);
          }
        }
      }
      close();
    }
  }
  pen.flush(sink, "ink");
}
