/*
 * Walls and gates (#1456), however many rings a town has: each ring is drawn the same way and the only thing
 * that tells one wall from another is its kind. A stone wall is a heavy double line with a paler core, towers
 * and twin-towered gates; a palisade is lighter, a line of stakes beside a ditch, with posts for a gate. The
 * landmark enclosures use the same two drawings through `inkWall`.
 */
import {
  circle,
  cornered,
  offsetPath,
  pathLength,
  pointAlong,
  ribbon,
  touches,
  viewRect,
  washShape,
} from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Wall } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

export type WallStyle = Wall["kind"];

/** Metres. */
const STONE_THICKNESS = 4.4;
const TICK_SPACING = 6.5;
const STAKE_SPACING = 2.2;
const DITCH_OFFSET = 3;
const GATE_CLEAR = 7;
const GATE_TOWER_OFFSET = 8.5;
const TOWER_RADIUS = 4.2;
const POST_OFFSET = 3.4;
const PALISADE_GATE_CLEAR = 3.6;
/** Units the corridor erase reaches beyond a wall's stroke. */
const HALO = 1;

/** The one place a wall's kind is read: never decide it from the population, the band or the time. */
export function wallStyleOf(wall: Wall): WallStyle {
  return wall.kind;
}

export interface WallPlan {
  id: string;
  /** Open runs, or one ring when `closed`. */
  runs: readonly (readonly Point[])[];
  closed: boolean;
  /** What is inside: the side away from it is the outside. */
  centre: Point;
}

function eraseStroke(sink: OpSink, input: DrawInput, paths: readonly ArrayLike<number>[], closed: boolean, width: number): void {
  sink.push("ink", {
    t: "stroke",
    shape: shapeOf(paths, closed),
    rgb: input.hand.paperRgb,
    alpha: 1,
    width,
    cap: "butt",
    join: "round",
    erase: true,
  });
}

function eraseDisc(sink: OpSink, input: DrawInput, circles: readonly number[][]): void {
  sink.push("ink", { t: "fill", shape: shapeOf(circles, true), rgb: input.hand.paperRgb, alpha: 1, erase: true });
}

/** A ring comes back to where it began; with `past` it runs on to its second point, so a ribbon has no seam. */
function closedPath(line: ArrayLike<number>, closed: boolean, past = false): number[] {
  const path = Array.from(line);
  if (closed) path.push(line[0], line[1]);
  if (closed && past) path.push(line[2], line[3]);
  return path;
}

/** Which side of `line` is out, as the sign to give `offsetPath`. */
function outsideSign(line: ArrayLike<number>, centre: readonly [number, number]): 1 | -1 {
  const mid = pointAlong(line, pathLength(line) / 2);
  // Left of the way of travel is (uy, -ux) with y down.
  const left = (mid.x - centre[0]) * -mid.uy + (mid.y - centre[1]) * mid.ux;
  return left >= 0 ? 1 : -1;
}

function stone(input: DrawInput, sink: OpSink, plan: WallPlan, lines: Float32Array[], cornersM: Point[][]): void {
  const { sheet, hand, brush, pen } = input;
  const edge = sheet.weight(3) * hand.weightScale[3];
  const outer = Math.max(sheet.len(STONE_THICKNESS), 2 * edge + 1.4);
  const core = outer - 2 * edge;
  eraseStroke(sink, input, lines, plan.closed, outer + 2 * HALO);
  sink.push("ink", {
    t: "stroke",
    shape: shapeOf(lines, plan.closed),
    rgb: hand.ink,
    alpha: hand.inkAlpha,
    width: outer,
    cap: "butt",
    join: "round",
  });
  eraseStroke(sink, input, lines, plan.closed, core);
  const [x0, y0] = cornersM[0][0];
  brush.wash(washShape(lines.map((line) => ribbon(closedPath(line, plan.closed, true), core / 2, false))), {
    id: `${plan.id}:core`,
    pigment: "stone",
    strength: 0.9,
    knockout: true,
    key: keyAt(x0, y0),
  });
  if (!hand.wallTicks) return;
  cornersM.forEach((run, index) => {
    const path = plan.closed ? [...run, run[0]] : run;
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i];
      const [bx, by] = path[i + 1];
      const span = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
      const count = Math.floor(span / TICK_SPACING);
      for (let j = 1; j < count; j++) {
        const f = j / count;
        const mx = ax + (bx - ax) * f;
        const my = ay + (by - ay) * f;
        if (!sheet.visible(mx, my, 10)) continue;
        const ox = mx - plan.centre[0];
        const oy = my - plan.centre[1];
        const length = Math.sqrt(ox * ox + oy * oy) || 1;
        const start = outer / 2 + 0.5;
        const reach = start + Math.max(sheet.len(2.6), 1.6);
        const x = sheet.x(mx);
        const y = sheet.y(my);
        pen.tick(x + (ox / length) * start, y + (oy / length) * start, x + (ox / length) * reach, y + (oy / length) * reach, {
          id: `${plan.id}:tick:${index}:${quantise(mx)}_${quantise(my)}`,
          weight: 0,
          key: keyAt(mx, my, 1),
        });
      }
    }
  });
}

function palisade(input: DrawInput, sink: OpSink, plan: WallPlan, lines: Float32Array[]): void {
  const { sheet, hand, brush, pen } = input;
  const width = sheet.weight(2) * hand.weightScale[2];
  eraseStroke(sink, input, lines, plan.closed, width + 2 * HALO);
  const ditch = Math.max(sheet.len(DITCH_OFFSET), 5);
  const step = Math.max(sheet.len(STAKE_SPACING), hand.projection === "plan" ? width * 2.4 : 2.6);
  const radius = Math.max(0.9, width * 0.95);
  const height = Math.max(sheet.len(1.6), 2.2);
  const stakes: number[] = [];
  lines.forEach((line, index) => {
    const path = closedPath(line, plan.closed);
    const sign = outsideSign(path, [sheet.x(plan.centre[0]), sheet.y(plan.centre[1])]);
    const [mx, my] = plan.runs[index][0];
    const metres = (distance: number) => Math.round(distance / sheet.k);
    pen.line(line, plan.closed, {
      id: `${plan.id}:line:${index}`,
      weight: 2,
      key: keyAt(mx, my),
    });
    const length = pathLength(path);
    for (let s = 0; s < length; s += step) {
      const at = pointAlong(path, s);
      if (hand.projection === "plan") stakes.push(at.x, at.y, radius);
      else pen.tick(at.x, at.y, at.x, at.y - height, { id: `${plan.id}:stake:${index}:${metres(s)}`, weight: 1, key: keyAt(mx, my, 1000 + metres(s)) });
    }
    const far = offsetPath(path, sign * ditch);
    pen.line(far.slice(0, plan.closed ? far.length - 2 : far.length), plan.closed, {
      id: `${plan.id}:ditch:${index}`,
      weight: 1,
      alpha: 0.8,
      key: keyAt(mx, my, 2),
    });
    const spacing = Math.max(sheet.len(5), 6);
    for (let s = spacing / 2; s < length; s += spacing) {
      const at = pointAlong(path, s);
      const nx = -at.uy * sign;
      const ny = at.ux * sign;
      pen.tick(at.x + nx * ditch * 0.35, at.y + ny * ditch * 0.35, at.x + nx * ditch * 0.95, at.y + ny * ditch * 0.95, {
        id: `${plan.id}:ditchtick:${index}:${metres(s)}`,
        weight: 0,
        alpha: 0.6,
        key: keyAt(mx, my, 3000 + metres(s)),
      });
    }
    brush.wash(washShape([ribbon(offsetPath(path, sign * ditch * 0.85), Math.max(ditch * 0.45, 1), false)]), {
      id: `${plan.id}:ditchwash:${index}`,
      pigment: "earth",
      strength: 0.25,
      key: keyAt(mx, my, 4),
    });
  });
  if (stakes.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(stakes), rgb: hand.ink, alpha: hand.inkAlpha });
}

/**
 * One wall in the style it is built in. Flushes the pen before and after, so what it erases is only what was
 * drawn earlier.
 */
export function inkWall(input: DrawInput, sink: OpSink, plan: WallPlan, style: WallStyle): void {
  const { sheet, hand, pen } = input;
  const rect = viewRect(sheet, 30);
  const runs = plan.runs.filter((run) => run.length >= 2 && touches(rect, run));
  if (runs.length === 0) return;
  const corners = runs.map((run) => cornered(run, hand.cornerJitter, sheet.seed));
  const lines = corners.map((run) => sheet.ring(run, hand.wobble));
  pen.flush(sink, "ink");
  if (style === "palisade") palisade(input, sink, { ...plan, runs }, lines);
  else stone(input, sink, { ...plan, runs }, lines, corners);
  pen.flush(sink, "ink");
}

/** Round towers: a paper disc, stone wash and a fine outline. Not drawn by a hand that stands buildings up. */
export function inkTowers(input: DrawInput, sink: OpSink, id: string, centres: readonly Point[], radiusMetres = TOWER_RADIUS): void {
  const { sheet, hand, brush, pen } = input;
  if (hand.projection !== "plan") return;
  const near = centres.filter(([x, y]) => sheet.visible(x, y, 20));
  if (near.length === 0) return;
  const radius = Math.max(sheet.len(radiusMetres), 2.4);
  const discs = near.map(([x, y]) => circle(sheet.x(x), sheet.y(y), radius));
  pen.flush(sink, "ink");
  eraseDisc(sink, input, discs);
  brush.wash(washShape(discs), { id: `${id}:wash`, pigment: "stone", strength: 0.9, knockout: true, key: keyAt(near[0][0], near[0][1], 5) });
  near.forEach(([x, y], i) => pen.line(discs[i], true, { id: `${id}:${quantise(x)}_${quantise(y)}`, weight: 1, key: keyAt(x, y, 6) }));
  pen.flush(sink, "ink");
}

function inkGate(input: DrawInput, sink: OpSink, wall: Wall, style: WallStyle): void {
  const { sheet, hand, pen } = input;
  for (const gate of wall.gates) {
    const [gx, gy] = gate.at;
    if (!sheet.visible(gx, gy, 20)) continue;
    const [cos, sin] = direction(gate.angle);
    const x = sheet.x(gx);
    const y = sheet.y(gy);
    pen.flush(sink, "ink");
    if (style === "palisade") {
      eraseDisc(sink, input, [circle(x, y, Math.max(sheet.len(PALISADE_GATE_CLEAR), 2.2))]);
      const post = sheet.len(POST_OFFSET);
      const thick = Math.max(2, sheet.weight(2) * hand.weightScale[2] * 1.4);
      const posts = [x - cos * post, y - sin * post, thick, x + cos * post, y + sin * post, thick];
      sink.push("ink", { t: "discs", xyr: Float32Array.from(posts), rgb: hand.ink, alpha: hand.inkAlpha });
    } else {
      eraseDisc(sink, input, [circle(x, y, Math.max(sheet.len(GATE_CLEAR), 4))]);
      inkTowers(input, sink, `${wall.id}:gate`, [
        [gx - cos * GATE_TOWER_OFFSET, gy - sin * GATE_TOWER_OFFSET],
        [gx + cos * GATE_TOWER_OFFSET, gy + sin * GATE_TOWER_OFFSET],
      ]);
    }
  }
}

/** Every wall at this moment, inner ring first, each with its own gates and towers. */
export function inkWalls(input: DrawInput, sink: OpSink): void {
  const { town } = input;
  const walls = town.walls.slice().sort((a, b) => a.ring - b.ring);
  for (const wall of walls) {
    const style = wallStyleOf(wall);
    inkWall(input, sink, { id: `wall:${wall.ring}`, runs: wall.runs, closed: false, centre: town.centre }, style);
    inkGate(input, sink, wall, style);
    if (style === "stone") inkTowers(input, sink, `wall:${wall.ring}:tower`, wall.towers);
  }
}
