/*
 * Cliffs, brushed or natural (#1456): the crest as an edge, hachures running down from it on the low side only, a shaded
 * face under them, and stairs where a standing road crosses. The crests arrive as `input.cliffs`, high ground on
 * the left of travel; nothing here changes the map. Ticks are placed by distance along the crest and keyed by
 * where they stand in metres, so a redraw or a pan leaves them as they were.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { flat, gridAt, insideAny, pathLength, pointAlong, touches, viewRect, washShape } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { chaikin } from "@/mapwright/lib/polyline";
import { CLIFF_FACE, type Cliff } from "@/mapwright/lib/strokes";
import { clamp, quantise, smoothstep } from "@/mapwright/lib/town/params";
import { roadRunsAt } from "@/mapwright/lib/town/view";
import { ROAD_CLASSES, ROAD_WIDTHS } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const TICK = stage("ink.cliff.tick");

/** Units between hachures, by hand: the monk hatches closer. */
const SPACING = { surveyor: 5, quill: 5, monk: 3.6 } as const;
/** A hachure is as long as the face is wide, between these many units. */
const TICK_LENGTH = [5, 14] as const;
/** Every other hachure stops this far down. */
const SHORT = 0.55;
/** How much a quill hachure's length strays. */
const STRAY = 0.3;
const FACE_WASH = { surveyor: 0.3, quill: 0.3, monk: 0.45 } as const;
/** The shadow under the crest, over the upper half of the face. */
const SHADE = 0.2;
/** Units a flight of stairs is never narrower than, by road class, and never shorter than. */
const STAIR_WIDTH = [3, 4, 5, 7] as const;
const STAIR_RUN = 10;
/** Units between treads, before the count is held to four to six. */
const TREAD = 2.6;
/** Metres: side of a cell of the segment index. */
const CELL = 4 * CLIFF_FACE;

interface Segment {
  a: Point;
  b: Point;
  /** Unit normal to the right of travel: the low side. */
  low: Point;
}

/** The crests' segments by the ground near them, each listed in every cell its face may reach. */
function indexOf(cliffs: readonly Cliff[]): Map<string, Segment[]> {
  const cells = new Map<string, Segment[]>();
  for (const { points } of cliffs) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length = Math.sqrt(dx * dx + dy * dy);
      if (length === 0) continue;
      const segment: Segment = { a, b, low: [-dy / length, dx / length] };
      for (const key of cellsOf(a, b, CLIFF_FACE)) {
        const held = cells.get(key);
        if (held) held.push(segment);
        else cells.set(key, [segment]);
      }
    }
  }
  return cells;
}

function cellsOf(a: Point, b: Point, pad: number): string[] {
  const out: string[] = [];
  const at = (v: number) => Math.floor(v / CELL);
  for (let x = at(Math.min(a[0], b[0]) - pad); x <= at(Math.max(a[0], b[0]) + pad); x++) {
    for (let y = at(Math.min(a[1], b[1]) - pad); y <= at(Math.max(a[1], b[1]) + pad); y++) out.push(`${x},${y}`);
  }
  return out;
}

/** Whether a spot, in metres, lies on a cliff's face: within its width of the crest, on the low side. */
export function onCliffFace(cliffs: readonly Cliff[]): (x: number, y: number) => boolean {
  const cells = indexOf(cliffs);
  return (x, y) => {
    let best = CLIFF_FACE * CLIFF_FACE;
    let low = false;
    for (const { a, b, low: n } of cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1);
      const [ox, oy] = [x - a[0] - dx * t, y - a[1] - dy * t];
      if (ox * ox + oy * oy > best) continue;
      best = ox * ox + oy * oy;
      low = ox * n[0] + oy * n[1] > 0;
    }
    return low;
  };
}

/** Above the water level and in no river, lake or sea as drawn: the height grid alone is too coarse for a river. */
export function dryIn(town: DrawInput["town"]): (p: Point) => boolean {
  const inWater = insideAny(town.water.map((body) => body.area));
  return (p) => gridAt(town.ground.height, p[0], p[1]) >= 0 && !inWater(p);
}

/** The unbroken dry stretches of a line. */
function dryRuns(points: readonly Point[], dry: (p: Point, i: number) => boolean): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (const [i, point] of points.entries()) {
    if (dry(point, i)) run.push(point);
    else {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** The face wash, the crest, the hachures and, for the monk, the foot of the face. Flushes the pen. */
export function inkCliffs(input: DrawInput, sink: OpSink): void {
  const { cliffs, town, sheet, hand, pen, brush } = input;
  if (!cliffs?.length) return;
  const monk = hand.id === "monk";
  const ruled = hand.pen === "ruled";
  const reach = 2 * CLIFF_FACE + TICK_LENGTH[1] / sheet.k;
  const rect = viewRect(sheet, reach);
  const dry = dryIn(town);
  const spacing = (SPACING[hand.id] * (sheet.k < 0.8 ? 2 : 1)) / sheet.k;
  const long = clamp(sheet.len(CLIFF_FACE), TICK_LENGTH[0], TICK_LENGTH[1]) / sheet.k;

  cliffs.forEach(({ strokeId, points }, n) => {
    if (points.length < 2 || !touches(rect, points)) return;
    const path = flat(points);
    const total = pathLength(path);
    // The ground falls away gently at a cliff's two ends, and so does the drawing of it.
    const end = Math.min(4 * CLIFF_FACE, total / 2);
    const drop = (along: number) => smoothstep(0, end, Math.min(along, total - along));
    /** The point `down` metres from the crest on the low side. */
    const below = (along: number, down: number): Point => {
      const at = pointAlong(path, along);
      return [at.x - at.uy * down, at.y + at.ux * down];
    };

    /** How far of `down` can be drawn from here before the water, to the nearest quarter. */
    const toShore = (along: number, down: number): number =>
      down * ([1, 0.75, 0.5, 0.25].find((part) => dry(below(along, down * part))) ?? 0);

    let walked = 0;
    // Each vertex's foot, and the foot of its wash, which stops at the water's edge.
    const feet: Point[] = [];
    const shores: Point[] = [];
    points.forEach((point, i) => {
      if (i > 0) {
        const [dx, dy] = [point[0] - points[i - 1][0], point[1] - points[i - 1][1]];
        walked += Math.sqrt(dx * dx + dy * dy);
      }
      // Just short of a vertex's distance, so the foot takes the normal of the segment arriving there.
      const along = Math.max(0, walked - 1e-6);
      const depth = CLIFF_FACE * drop(walked);
      feet.push(below(along, depth));
      shores.push(below(along, toShore(along, depth)));
    });

    let run: number[] = [];
    let under: number[][] = [];
    const lay = () => {
      if (run.length >= 4) {
        /** The face from the crest down to `depth` of the way to its foot. */
        const band = (depth: number) => {
          const ring = [...run];
          for (let i = under.length - 1; i >= 0; i--) {
            const [fx, fy] = under[i];
            ring.push(run[2 * i] + (fx - run[2 * i]) * depth, run[2 * i + 1] + (fy - run[2 * i + 1]) * depth);
          }
          return washShape([ring]);
        };
        const [x, y] = points[0];
        const id = `cliff:${strokeId}:${n}`;
        brush.wash(band(1), { id, pigment: "earth", strength: FACE_WASH[hand.id], key: keyAt(x, y, 1) });
        brush.wash(band(0.5), { id: `${id}:shade`, pigment: "shadow", strength: SHADE, key: keyAt(x, y, 5) });
      }
      run = [];
      under = [];
    };
    points.forEach((point, i) => {
      if (!dry(point) || !sheet.visible(point[0], point[1], reach)) return lay();
      run.push(sheet.x(point[0]), sheet.y(point[1]));
      under.push([sheet.x(shores[i][0]), sheet.y(shores[i][1])]);
    });
    lay();

    for (const crest of dryRuns(points, dry)) {
      const [x, y] = crest[0];
      pen.line(sheet.ring(crest, hand.wobble), false, {
        id: `cliff:${strokeId}:crest:${quantise(x)}_${quantise(y)}`,
        weight: 2,
        key: keyAt(x, y, 2),
      });
    }
    if (monk) {
      // A drowned crest has no foot either.
      for (const foot of dryRuns(feet, (foot, i) => dry(foot) && dry(points[i]))) {
        const [x, y] = foot[0];
        pen.line(sheet.ring(foot, hand.wobble), false, {
          id: `cliff:${strokeId}:foot:${quantise(x)}_${quantise(y)}`,
          weight: 0,
          alpha: 0.7,
          breaks: true,
          key: keyAt(x, y, 3),
        });
      }
    }

    for (let i = 0, along = spacing / 2; along < total; i++, along += spacing) {
      const [x, y] = below(along, 0);
      if (!sheet.visible(x, y, reach)) continue;
      const stray = ruled ? 1 : 1 + STRAY * (2 * rand01(sheet.seed, TICK, quantise(x), quantise(y)) - 1);
      const length = long * (i % 2 ? SHORT : 1) * (0.35 + 0.65 * drop(along)) * stray;
      const shown = toShore(along, length);
      if (!dry([x, y]) || shown === 0) continue;
      const [tx, ty] = below(along, shown);
      pen.tick(sheet.x(x), sheet.y(y), sheet.x(tx), sheet.y(ty), {
        id: `cliff:${strokeId}:tick:${quantise(x)}_${quantise(y)}`,
        weight: 1,
        alpha: 0.75,
        taper: !ruled,
        key: keyAt(x, y, 4),
      });
    }
  });
  pen.flush(sink, "ink");
}

/** Treads across every standing road where it meets a crest, running down the face. Call after the roads. */
export function inkCliffStairs(input: DrawInput, sink: OpSink): void {
  const { cliffs, town, t, sheet, pen } = input;
  if (!cliffs?.length) return;
  const cells = indexOf(cliffs);
  const rect = viewRect(sheet, 2 * CLIFF_FACE);
  const dry = dryIn(town);
  for (const road of town.roads) {
    if (road.kind === "bridge" || !touches(rect, road.points)) continue;
    for (const run of roadRunsAt(road, t)) {
      const points = run.points.length > 2 ? chaikin(run.points, 2) : run.points;
      const cls = ROAD_CLASSES.indexOf(run.roadClass);
      const width = Math.max(sheet.len(ROAD_WIDTHS[cls]), STAIR_WIDTH[cls]);
      for (let i = 0; i + 1 < points.length; i++) {
        const [a, b] = [points[i], points[i + 1]];
        const near = new Set(cellsOf(a, b, 0).flatMap((key) => cells.get(key) ?? []));
        for (const crest of near) {
          const at = meeting(a, b, crest.a, crest.b);
          if (!at || !sheet.visible(at[0], at[1], 2 * CLIFF_FACE) || !dry(at)) continue;
          flight(input, at, [b[0] - a[0], b[1] - a[1]], crest.low, width);
        }
      }
    }
  }
  pen.flush(sink, "ink");
}

/** Where two segments cross, each open at its far end so a shared vertex is met once. */
function meeting(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const cross = rx * sy - ry * sx;
  if (cross === 0) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / cross;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / cross;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [a[0] + rx * t, a[1] + ry * t] : null;
}

function flight({ sheet, pen }: DrawInput, at: Point, heading: Point, low: Point, width: number): void {
  const length = Math.sqrt(heading[0] * heading[0] + heading[1] * heading[1]);
  const facing = (heading[0] * low[0] + heading[1] * low[1]) / length;
  // The road's own direction, turned to point downhill.
  const ux = (facing < 0 ? -heading[0] : heading[0]) / length;
  const uy = (facing < 0 ? -heading[1] : heading[1]) / length;
  // A road slanting across the face has further to climb, up to twice the face's width.
  const span = Math.max(sheet.len(CLIFF_FACE / Math.max(Math.abs(facing), 0.5)), STAIR_RUN);
  const treads = clamp(Math.round(span / TREAD), 4, 6);
  const [x0, y0] = [sheet.x(at[0]), sheet.y(at[1])];
  for (let i = 0; i < treads; i++) {
    const s = ((i + 0.5) / treads) * span;
    const [x, y] = [x0 + ux * s, y0 + uy * s];
    pen.tick(x + (uy * width) / 2, y - (ux * width) / 2, x - (uy * width) / 2, y + (ux * width) / 2, {
      id: `stair:${quantise(at[0])}_${quantise(at[1])}:${i}`,
      weight: 1,
      key: keyAt(at[0], at[1], 10 + i),
    });
  }
}
