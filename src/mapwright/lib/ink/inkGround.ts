/*
 * The ground ink (#1456): everything under the buildings. Painter's order, bottom to top: relief hachures,
 * field strips, outlines and hedges, gardens, the wash of woods and water, banks and ripples, trails, road
 * casings and then the erase of each road's width (so junctions clean themselves), squares, bridges, walls.
 * Roads and bridges, water and walls are in their own files; the walls are re-exported here as this module's seam.
 *
 * Everything is keyed by position in metres and culled to the sheet, so a redraw of a grown town leaves what
 * was drawn as it was and a city of 50,000 costs what the sheet shows.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { chaikinClosed, cornered, gridAt, isDraft, nestedWinding, touches, viewRect, washShape } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt, vertexJitter } from "@/mapwright/lib/ink/inkNoise";
import { inkBridges, inkRoads } from "@/mapwright/lib/ink/inkRoads";
import { inkWalls } from "@/mapwright/lib/ink/inkWalls";
import { inkWater, washWater } from "@/mapwright/lib/ink/inkWater";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { GREEN_INK } from "@/mapwright/lib/ink/palette";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { chaikin } from "@/mapwright/lib/polyline";
import { idAt, quantise, smoothstep } from "@/mapwright/lib/town/params";
import type { Point } from "@/mapwright/public/types";

export { inkTowers, inkWall, inkWalls, wallStyleOf } from "@/mapwright/lib/ink/inkWalls";
export type { WallStyle } from "@/mapwright/lib/ink/inkWalls";

const GARDEN = stage("ink.ground.garden");
const HACHURE = stage("ink.ground.hachure");

const FIELD_DASH = [4.2, 3.2] as const;
const HEDGE_DASH = [5.5, 2.4] as const;
/** A hachure shorter than this many units is stubble, not slope. */
const SHORTEST_HACHURE = 3;
/** Share of the slope's hachures that are drawn: all of them read as stubble on every field. */
const HACHURE_SHARE = 0.4;
const FURROW_SPACING = 3.2;
const FURROW_INSET = 1.5;
/** Contour level of the woods in the cover grid. */
const WOOD_LEVEL = 0.4;
/** Units between the lobes of a wood's edge, and how far one strays. */
const WOOD_LOBE = 13;
const WOOD_STRAY = 5;
/** Units per metre below which a garden is wash only. */
const SHOW_GARDEN_EDGE = 0.55;

function key(x: number, y: number, extra = 0): number {
  return keyAt(x, y, extra);
}

function relief(input: DrawInput, sink: OpSink): void {
  const { town, t, sheet, hand, pen } = input;
  // From a city's height a hill is its wash; the strokes would only be grain.
  if (sheet.k < 0.8) return;
  const marks = town.outskirts.relief;
  for (let i = 0; i + 3 < marks.length; i += 4) {
    const [x, y, fx, fy] = [marks[i], marks[i + 1], marks[i + 2], marks[i + 3]];
    if (!sheet.visible(x, y, 20) || gridAt(town.ground.reach, x, y) <= t) continue;
    if (rand01(sheet.seed, HACHURE, quantise(x), quantise(y)) >= HACHURE_SHARE) continue;
    if (sheet.len(Math.sqrt((fx - x) * (fx - x) + (fy - y) * (fy - y))) < SHORTEST_HACHURE) continue;
    pen.line(
      sheet.ring(
        [
          [x, y],
          [fx, fy],
        ],
        hand.wobble,
      ),
      false,
      { id: idAt("relief:", x, y), weight: 0, alpha: 0.24, taper: true, key: key(x, y) },
    );
  }
  pen.flush(sink, "ink");
}

function fieldWash(shade: number): { pigment: "straw" | "green" | "earth"; strength: number } {
  if (shade < 0.3) return { pigment: "straw", strength: 0.3 };
  if (shade < 0.62) return { pigment: "green", strength: 0.27 };
  return { pigment: "earth", strength: shade < 0.85 ? 0.22 : 0.12 };
}

function fields(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush } = input;
  const rect = viewRect(sheet, 60);
  const draft = isDraft(input);
  const near = town.outskirts.fields.filter((field) => field.ring.length >= 3 && touches(rect, field.ring));
  for (const field of near) {
    const [x, y] = field.ring[0];
    brush.wash(washShape([sheet.ring(field.ring, 0)]), { id: idAt("field:", x, y), ...fieldWash(field.shade), key: key(x, y) });
  }
  for (const field of near) {
    const [x, y] = field.ring[0];
    if (field.shade < 0.85 && !draft) {
      for (const strip of field.strips) {
        if (strip.length < 2) continue;
        const line = strip.length > 2 ? chaikin(strip, 2) : strip;
        pen.line(sheet.ring(line, hand.wobble), false, {
          id: idAt("strip:", strip[0][0], strip[0][1]),
          weight: 0,
          alpha: 0.22,
          key: key(strip[0][0], strip[0][1]),
        });
      }
    }
    pen.line(sheet.ring(field.ring, hand.wobble), true, {
      id: idAt("fieldedge:", x, y),
      weight: 1,
      rgb: GREEN_INK,
      alpha: 0.62,
      breaks: true,
      key: key(x, y, 1),
      ...(hand.pen === "ruled" && { dash: FIELD_DASH }),
    });
  }
  for (const hedge of town.outskirts.hedges) {
    if (hedge.points.length < 2 || !touches(rect, hedge.points)) continue;
    const [x, y] = hedge.points[0];
    pen.line(sheet.ring(chaikin(hedge.points, 1), hand.wobble), false, {
      id: idAt("hedge:", x, y),
      weight: 1,
      rgb: GREEN_INK,
      alpha: 0.7,
      dash: HEDGE_DASH,
      breaks: true,
      key: key(x, y, 2),
    });
  }
  pen.flush(sink, "ink");
}

/** Lines across a ring, parallel to its longest side, clipped to it and kept clear of its edge. */
function furrows(ring: readonly Point[]): [number, number, number, number][] {
  let best = 0;
  let ux = 1;
  let uy = 0;
  ring.forEach(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length];
    const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (length > best) {
      best = length;
      ux = (bx - ax) / length;
      uy = (by - ay) / length;
    }
  });
  const across = ring.map(([x, y]) => -x * uy + y * ux);
  const low = Math.min(...across);
  const count = Math.floor((Math.max(...across) - low) / FURROW_SPACING);
  const lines: [number, number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const level = low + ((i + 0.5) * (Math.max(...across) - low)) / count;
    const along: number[] = [];
    ring.forEach(([ax, ay], j) => {
      const [bx, by] = ring[(j + 1) % ring.length];
      const a = -ax * uy + ay * ux;
      const b = -bx * uy + by * ux;
      if ((a - level) * (b - level) <= 0 && a !== b) {
        const f = (level - a) / (b - a);
        along.push((ax + (bx - ax) * f) * ux + (ay + (by - ay) * f) * uy);
      }
    });
    if (along.length < 2) continue;
    const from = Math.min(...along) + FURROW_INSET;
    const to = Math.max(...along) - FURROW_INSET;
    if (to <= from) continue;
    lines.push([from * ux - level * uy, from * uy + level * ux, to * ux - level * uy, to * uy + level * ux]);
  }
  return lines;
}

function gardens(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush } = input;
  const rect = viewRect(sheet, 20);
  const draft = isDraft(input);
  const tones: { paths: number[][]; at: Point | null }[] = [
    { paths: [], at: null },
    { paths: [], at: null },
  ];
  for (const lot of town.lots) {
    const garden = lot.garden;
    if (!garden || !touches(rect, garden.ring)) continue;
    const [x, y] = garden.ring[0];
    const tone = tones[rand01(sheet.seed, GARDEN, quantise(x), quantise(y)) < 0.5 ? 0 : 1];
    tone.paths.push(Array.from(sheet.ring(garden.ring, 0)));
    tone.at ??= [x, y];
    // At city scale a garden is a stain of wash: an outline would be the larger part of it.
    if (sheet.k < SHOW_GARDEN_EDGE) continue;
    pen.line(sheet.ring(garden.ring, hand.wobble), true, {
      id: idAt("garden:", x, y),
      weight: 0,
      rgb: GREEN_INK,
      alpha: 0.55,
      key: key(x, y),
    });
    if (draft || sheet.k <= 1.25) continue;
    for (const [ax, ay, bx, by] of furrows(garden.ring)) {
      pen.tick(sheet.x(ax), sheet.y(ay), sheet.x(bx), sheet.y(by), {
        id: idAt("furrow:", ax, ay),
        weight: 0,
        alpha: 0.24,
        key: key(ax, ay, 3),
      });
    }
  }
  tones.forEach(({ paths, at }, i) => {
    if (!at) return;
    brush.wash(washShape(paths), { id: `gardens:${i}`, pigment: "green", strength: i === 0 ? 0.24 : 0.2, key: key(at[0], at[1], i) });
  });
  pen.flush(sink, "ink");
}

type Edges = { top: number; right: number; bottom: number; left: number };

/** The outline segments of one cell of the grid, as pairs of the edges they join. */
function cellSegments(index: number, centre: boolean, { top, right, bottom, left }: Edges): [number, number][] {
  switch (index) {
    case 1:
    case 14:
      return [[left, top]];
    case 2:
    case 13:
      return [[top, right]];
    case 3:
    case 12:
      return [[left, right]];
    case 4:
    case 11:
      return [[right, bottom]];
    case 6:
    case 9:
      return [[top, bottom]];
    case 7:
    case 8:
      return [[left, bottom]];
    case 5:
      return centre
        ? [
            [top, right],
            [left, bottom],
          ]
        : [
            [left, top],
            [right, bottom],
          ];
    default:
      return centre
        ? [
            [left, top],
            [right, bottom],
          ]
        : [
            [top, right],
            [left, bottom],
          ];
  }
}

/** Closed outlines at `level`, in grid index space with a ring of nothing round the edge. */
function contours(values: ArrayLike<number>, cols: number, rows: number, level: number): Point[][] {
  const pc = cols + 2;
  const pr = rows + 2;
  const node = (i: number, j: number) => (i >= 1 && i <= cols && j >= 1 && j <= rows ? values[(j - 1) * cols + (i - 1)] : 0);
  const horizontal = (i: number, j: number) => (j * pc + i) * 2;
  const vertical = (i: number, j: number) => (j * pc + i) * 2 + 1;
  const segments: [number, number][] = [];
  for (let j = 0; j + 1 < pr; j++) {
    for (let i = 0; i + 1 < pc; i++) {
      const tl = node(i, j);
      const tr = node(i + 1, j);
      const br = node(i + 1, j + 1);
      const bl = node(i, j + 1);
      const top = horizontal(i, j);
      const right = vertical(i + 1, j);
      const bottom = horizontal(i, j + 1);
      const left = vertical(i, j);
      const index = (tl >= level ? 1 : 0) | (tr >= level ? 2 : 0) | (br >= level ? 4 : 0) | (bl >= level ? 8 : 0);
      if (index === 0 || index === 15) continue;
      const centre = (tl + tr + br + bl) / 4 >= level;
      segments.push(...cellSegments(index, centre, { top, right, bottom, left }));
    }
  }
  const at = (edge: number): Point => {
    const vert = edge % 2 === 1;
    const cell = (edge - (vert ? 1 : 0)) / 2;
    const i = cell % pc;
    const j = (cell - i) / pc;
    const [a, b] = vert ? [node(i, j), node(i, j + 1)] : [node(i, j), node(i + 1, j)];
    const f = b === a ? 0.5 : (level - a) / (b - a);
    return vert ? [i - 1, j - 1 + f] : [i - 1 + f, j - 1];
  };
  const byEdge = new Map<number, number[]>();
  segments.forEach(([a, b], s) => {
    for (const edge of [a, b]) byEdge.set(edge, [...(byEdge.get(edge) ?? []), s]);
  });
  const used = new Uint8Array(segments.length);
  const loops: Point[][] = [];
  for (let s = 0; s < segments.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const [start, first] = segments[s];
    const loop: Point[] = [at(start)];
    let edge = first;
    while (edge !== start) {
      loop.push(at(edge));
      const next = (byEdge.get(edge) ?? []).find((other) => !used[other]);
      if (next === undefined) break;
      used[next] = 1;
      edge = segments[next][0] === edge ? segments[next][1] : segments[next][0];
    }
    if (loop.length >= 4) loops.push(loop);
  }
  return loops;
}

/** The mean of each node and its neighbours, so a wood's outline does not follow the grid's squares. */
function softened(values: readonly number[], cols: number, rows: number): number[] {
  return values.map((_, i) => {
    const c = i % cols;
    const r = (i - c) / cols;
    let sum = 0;
    let count = 0;
    for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
      for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) {
        const weight = (x === c ? 2 : 1) * (y === r ? 2 : 1);
        sum += values[y * cols + x] * weight;
        count += weight;
      }
    }
    return sum / count;
  });
}

/** A closed outline stepped off every `step` metres and pushed about, so the edge is lobed like foliage. */
function lobed(loop: readonly Point[], step: number, stray: number, seed: number): Point[] {
  const out: Point[] = [];
  let left = 0;
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i];
    const [bx, by] = loop[(i + 1) % loop.length];
    const span = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    for (; left < span; left += step) {
      const x = ax + ((bx - ax) * left) / span;
      const y = ay + ((by - ay) * left) / span;
      const [jx, jy] = vertexJitter(seed, x, y);
      out.push([x + jx * stray, y + jy * stray]);
    }
    left -= span;
  }
  return out.length >= 3 ? chaikinClosed(out, 2) : [...loop];
}

/** The woods as one wash with a pooled rim: the cover grid's outline, softened, clearings left open. */
function canopy(input: DrawInput): void {
  const { town, t, sheet, brush } = input;
  const { cover, reach } = town.ground;
  const worn = (x: number, y: number) => 1 - smoothstep(t - 0.12, t + 0.06, gridAt(reach, x, y));
  const values = cover.values.map((v, i) => {
    const x = cover.x0 + (i % cover.cols) * cover.step;
    const y = cover.y0 + Math.floor(i / cover.cols) * cover.step;
    return v > 0 ? v * (1 - worn(x, y)) : 0;
  });
  const smooth = softened(values, cover.cols, cover.rows);
  const rect = viewRect(sheet, 80);
  const loops = contours(smooth, cover.cols, cover.rows, WOOD_LEVEL)
    .map((loop) => loop.map(([gx, gy]): Point => [cover.x0 + gx * cover.step, cover.y0 + gy * cover.step]))
    .map((loop) => lobed(chaikinClosed(loop, 2), WOOD_LOBE / sheet.k, WOOD_STRAY / sheet.k, sheet.seed));
  const seen = nestedWinding(loops).filter((loop) => touches(rect, loop));
  if (seen.length === 0) return;
  const [x, y] = seen[0][0];
  const shape = shapeOf(seen.map((loop) => sheet.ring(loop, 0)), true);
  brush.wash(shape, { id: "canopy", pigment: "green", strength: 0.3, rim: true, key: key(x, y) });
}

function squares(input: DrawInput, sink: OpSink): void {
  const { town, sheet, hand, pen, brush } = input;
  const rect = viewRect(sheet, 20);
  for (const square of town.squares) {
    const stage = square.stages[square.stages.length - 1];
    if (!stage || stage.ring.length < 3 || !touches(rect, stage.ring)) continue;
    const ring = cornered(stage.ring, hand.cornerJitter, sheet.seed);
    const [x, y] = stage.ring[0];
    const shape = washShape([sheet.ring(ring, 0)]);
    brush.wash(shape, { id: `${square.id}:paper`, pigment: "paper", strength: 1, knockout: true, key: key(x, y, 6) });
    if (stage.kind === "green") brush.wash(shape, { id: `${square.id}:green`, pigment: "green", strength: 0.35, key: key(x, y, 7) });
    const outline = sheet.ring(ring, hand.wobble);
    sink.push("ink", { t: "fill", shape: shapeOf([outline], true), rgb: hand.paperRgb, alpha: 1, erase: true });
    pen.edges(outline, true, { id: `square:${square.id}`, weight: 2, key: key(x, y, 8) });
    pen.flush(sink, "ink");
  }
}

/** The ground layer's wash and ink. Flushes the pen and the brush: nothing of it is left pending. */
export function inkGround(input: DrawInput, sink: OpSink): void {
  relief(input, sink);
  fields(input, sink);
  gardens(input, sink);
  canopy(input);
  washWater(input);
  inkWater(input, sink);
  inkRoads(input, sink);
  squares(input, sink);
  inkBridges(input, sink);
  inkWalls(input, sink);
  input.brush.flush(sink);
}
