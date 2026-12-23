/*
 * The fallen land (#1456, decision 12 "decline and ruins"): what decline does to the walls, bridges, roads, gardens
 * and fields, and the scrub and trees that creep in on free ground. Only ink: the model is never changed, and
 * `none` is the drawing before decline existed (every caller returns early on `isIntact`). Which thing falls is
 * `falls(...)` in `decline.ts` by the thing's id, never a roll of this file's own.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { fallenShare, falls, fallsAt, isIntact, RESISTANCE, towerFalls } from "@/mapwright/lib/ink/decline";
import { burntAt, charInk, charredAt, charTree } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { driftDiscs, frostOf, frostRubbleOps, frostTree } from "@/mapwright/lib/ink/declineFrost";
import { gridAt, insideRings } from "@/mapwright/lib/ink/inkGeometry";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import type { DrawInput, OpSink } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import { houseState, houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import type { Building, Wall } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const RUBBLE = stage("ink.decline.rubble");
const SCRUB = stage("ink.decline.scrub");
const TUFT = stage("ink.decline.tuft");

/** The share of the bridges in a flood that it has taken. */
const BRIDGE_IN_FLOOD = { none: 0, waning: 0.5, ruined: 0.9, abandoned: 1 } as const;
/** Metres of wall that stand or fall as one piece. */
export const WALL_PIECE = 24;
/** A wall in waning loses at most this many pieces. */
const WANING_GAPS = 2;
/** A piece within this share of a piece's length of a gate stands: the gate stays recognisable longest. */
const GATE_KEEP = 0.9;
/** Metres between candidate places for scrub and trees, least. */
const CELL = 12;
/** Metres a free place keeps from a road's centre line, before the crown's own radius. */
const ROAD_CLEAR = 3.2;
const BUILDING_CLEAR = 1.2;
const HASH_CELL = 24;

/** The same pieces of a wall in every layer and on every engine: cuts a run into pieces `step` metres long, the last shorter. */
export function cutRun(run: readonly Point[], step: number): Point[][] {
  const out: Point[][] = [];
  if (run.length < 2) return out;
  let current: Point[] = [run[0]];
  let need = step;
  for (let i = 0; i + 1 < run.length; i++) {
    const [ax, ay] = run[i];
    const [bx, by] = run[i + 1];
    const span = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    let at = 0;
    while (span - at >= need) {
      at += need;
      const p: Point = [ax + ((bx - ax) * at) / span, ay + ((by - ay) * at) / span];
      current.push(p);
      out.push(current);
      current = [p];
      need = step;
    }
    if (span - at > 1e-9) {
      need -= span - at;
      current.push([bx, by]);
    }
  }
  if (current.length > 1) out.push(current);
  return out;
}

/** What deciding a fall needs of a draw. */
type FallInput = Pick<DrawInput, "decline" | "cause" | "core" | "harm">;

/**
 * Whether green has come to a thing: under fire or flood by the plain share, because what they did not reach is
 * overgrown (or not) as any fallen town is, whatever share of its houses is left to fall.
 */
const overgrown = (input: FallInput, id: string, resistance: number, x: number, y: number): boolean =>
  input.harm?.cause ? falls(input.decline, id, resistance) : fallsAt(input.decline, input, id, resistance, x, y);

export interface BrokenWall {
  /** What still stands, consecutive pieces carried on as one run. */
  runs: Point[][];
  /** Where a piece fell and a piece (or the end of a run) is left standing beside it: rubble lies here. */
  rubble: Point[];
}

/** Whether no piece of this wall can have gone: stone stands in a painted fire, so only a palisade burns in a town that has not declined. */
export const wallStands = (input: Pick<DrawInput, "decline" | "harm">, wall: Wall): boolean => isIntact(input.decline) && !(input.harm?.fire && wall.kind === "palisade");

/** A wall with the pieces that fell taken out; `falls` by piece id, and the pieces by a gate stand. */
export function breakWall(input: FallInput, wall: Wall): BrokenWall {
  const { decline } = input;
  const runs: Point[][] = [];
  const rubble: Point[] = [];
  let gaps = 0;
  wall.runs.forEach((run, ri) => {
    const pieces = cutRun(run, WALL_PIECE);
    const gone = pieces.map((piece, i) => {
      const [mx, my] = piece[Math.floor(piece.length / 2)];
      const gate = wall.gates.some(({ at }) => (at[0] - mx) * (at[0] - mx) + (at[1] - my) * (at[1] - my) < (GATE_KEEP * WALL_PIECE) * (GATE_KEEP * WALL_PIECE));
      if (gate) return false;
      // Fire takes the stakes it reaches; stone stands in it.
      const burnt = wall.kind === "palisade" && burntAt(input, mx, my);
      if (!burnt && !fallsAt(decline, input, `wall:${wall.ring}:${ri}:${i}`, RESISTANCE.wall, mx, my)) return false;
      if (decline === "waning" && gaps >= WANING_GAPS) return false;
      gaps++;
      return true;
    });
    let standing: Point[] | null = null;
    pieces.forEach((piece, i) => {
      if (gone[i]) {
        if (standing) rubble.push(piece[0]);
        standing = null;
        return;
      }
      if (i > 0 && gone[i - 1]) rubble.push(piece[0]);
      if (standing) standing.push(...piece.slice(1));
      else {
        standing = piece.slice();
        runs.push(standing);
      }
    });
  });
  return { runs, rubble };
}

/** Whether a stone tower of this wall is a stump. */
export function towerFell(input: DrawInput, [x, y]: Point): boolean {
  // Under the fire cause nothing but the fire takes a thing down, and stone towers stand in it.
  return input.harm?.cause !== "fire" && towerFalls(input.decline, x, y);
}

/** A few stones lying where a wall broke or a tower fell. */
export function rubbleOps(input: DrawInput, sink: OpSink, at: readonly Point[], reach = 4): void {
  if (frostOf(input)) return frostRubbleOps(input, sink, at, reach);
  const { sheet, hand } = input;
  const discs: number[] = [];
  for (const [x, y] of at) {
    if (!sheet.visible(x, y, 10)) continue;
    for (let i = 0; i < 7; i++) {
      const roll = (extra: number) => rand01(sheet.seed, RUBBLE, quantise(x), quantise(y), i * 4 + extra);
      const [dx, dy] = direction(roll(0) * 2 * Math.PI);
      const away = (0.25 + 0.75 * roll(1)) * reach;
      discs.push(sheet.x(x + dx * away), sheet.y(y + dy * away), Math.max(0.9, sheet.len(0.7 + 0.9 * roll(2))));
    }
  }
  if (discs.length) {
    sink.push("ink", {
      t: "discs",
      xyr: Float32Array.from(discs),
      rgb: hand.paperRgb,
      alpha: 1,
      outline: { rgb: hand.ink, alpha: hand.inkAlpha, width: sheet.weight(0) },
    });
  }
}

/** Whether this bridge is broken: a span missing in the middle, a stump at each bank. */
export function bridgeBroken(input: FallInput, id: string, at: Point): boolean {
  // A bridge the flood is over goes by the flood's own share.
  if (wetAt(input, at[0], at[1])) return falls(input.decline, `bridge:${id}`, 1 - BRIDGE_IN_FLOOD[input.decline] / (fallenShare(input.decline) || 1));
  return fallsAt(input.decline, input, `bridge:${id}`, RESISTANCE.bridge, at[0], at[1]);
}

/** Grass tufts on the edges of the roads that are fading, as discs of green ink. */
export function tuftOps(input: DrawInput, sink: OpSink, run: Float32Array, id: string, fade: number): void {
  if (fade <= 0) return;
  const { sheet, mood, decline } = input;
  const discs: number[] = [];
  const step = Math.max(8, 9 / sheet.k);
  const count = run.length / 2;
  for (let i = 0; i + 1 < count; i++) {
    const [ax, ay, bx, by] = [run[2 * i], run[2 * i + 1], run[2 * i + 2], run[2 * i + 3]];
    const span = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    for (let s = 0; s < span; s += step) {
      const x = ax + ((bx - ax) * s) / (span || 1);
      const y = ay + ((by - ay) * s) / (span || 1);
      const [qx, qy] = [Math.round(x), Math.round(y)];
      if (!overgrown(input, `${id}:tuft:${qx}_${qy}`, RESISTANCE.tuft, x, y)) continue;
      if (input.harm) {
        const [mx, my] = [(x - sheet.width / 2) / sheet.k + sheet.view.cx, (y - sheet.height / 2) / sheet.k + sheet.view.cy];
        // No grass in the water, nor on a fresh burn.
        if (wetAt(input, mx, my) || (decline !== "abandoned" && burntAt(input, mx, my))) continue;
      }
      const across = (rand01(sheet.seed, TUFT, qx, qy) - 0.5) * 3.2 * fade;
      const nx = -(by - ay) / (span || 1);
      const ny = (bx - ax) / (span || 1);
      for (let j = 0; j < 3; j++) {
        const roll = rand01(sheet.seed, TUFT, qx, qy, 1 + j);
        discs.push(x + nx * across + (roll - 0.5) * 4, y + ny * across + (rand01(sheet.seed, TUFT, qx, qy, 5 + j) - 0.5) * 4, 0.8 + 0.5 * roll);
      }
    }
  }
  if (frostOf(input)) return driftDiscs(input, sink, discs);
  if (discs.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(discs), rgb: mood.greenInk, alpha: 0.75 });
}

/** A garden or a field gone to scrub (under frost, to snow): by the id of the lot or the field, at the place it lies. */
export function scrubbed(input: DrawInput, id: string, at: Point): boolean {
  return overgrown(input, id, 0, at[0], at[1]);
}

/** Whether a lot's garden has gone wild: its house's own state, so the garden agrees with the roof (under frost, at the house's centroid); a lot with no house by the lot's id. */
export function lotFallen(input: DrawInput, house: Building | undefined, lotId: string, at: Point): boolean {
  return house ? houseState(input.decline, house.id, houseWhere(input, house)) !== "whole" : scrubbed(input, lotId, at);
}

/** Tufts of scrub in a ring of metres, a few for a garden: at the hand's own green. */
export function scrubIn(input: DrawInput, sink: OpSink, ring: readonly Point[], count: number): void {
  const { sheet, mood } = input;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const discs: number[] = [];
  for (let i = 0; i < count * 3 && discs.length < count * 9; i++) {
    const [qx, qy] = [quantise(x0), quantise(y0)];
    const x = x0 + (x1 - x0) * rand01(sheet.seed, SCRUB, qx, qy, 2 * i);
    const y = y0 + (y1 - y0) * rand01(sheet.seed, SCRUB, qx, qy, 2 * i + 1);
    if (!insideRings([ring as Point[]], [x, y])) continue;
    const r = Math.max(0.9, sheet.len(0.7 + 0.6 * rand01(sheet.seed, SCRUB, qx, qy, 40 + i)));
    discs.push(sheet.x(x), sheet.y(y), r, sheet.x(x) + r * 1.1, sheet.y(y) - r * 0.4, r * 0.7, sheet.x(x) - r, sheet.y(y) - r * 0.2, r * 0.65);
  }
  if (frostOf(input)) return driftDiscs(input, sink, discs, 0.9);
  if (discs.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(discs), rgb: mood.greenInk, alpha: 0.6 });
}

interface Boxed {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Even-odd over the water's rings, with their edges filed by band of y so a point reads only the edges that cross its row. */
export function waterTest(rings: readonly (readonly Point[])[]): (x: number, y: number) => boolean {
  const bands = new Map<number, number[]>();
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay === by) continue;
      for (let band = Math.floor(Math.min(ay, by) / HASH_CELL); band <= Math.floor(Math.max(ay, by) / HASH_CELL); band++) {
        const list = bands.get(band);
        if (list) list.push(ax, ay, bx, by);
        else bands.set(band, [ax, ay, bx, by]);
      }
    }
  }
  return (x, y) => {
    const edges = bands.get(Math.floor(y / HASH_CELL));
    let hit = false;
    for (let i = 0; edges && i < edges.length; i += 4) {
      const [ax, ay, bx, by] = [edges[i], edges[i + 1], edges[i + 2], edges[i + 3]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
    return hit;
  };
}

/** Where the free ground is: not under a building, not on a road, not in water, and reached by the town. */
function freeGround(input: DrawInput): (x: number, y: number, clear: number) => boolean {
  const { town, t } = input;
  const cells = new Map<number, Boxed[]>();
  const at = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
  const file = (box: Boxed) => {
    for (let cy = Math.floor(box.y0 / HASH_CELL); cy <= Math.floor(box.y1 / HASH_CELL); cy++) {
      for (let cx = Math.floor(box.x0 / HASH_CELL); cx <= Math.floor(box.x1 / HASH_CELL); cx++) {
        const list = cells.get(at(cx, cy));
        if (list) list.push(box);
        else cells.set(at(cx, cy), [box]);
      }
    }
  };
  for (const building of town.buildings) {
    for (const part of building.parts) {
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const [x, y] of part.ring) {
        box.x0 = Math.min(box.x0, x);
        box.y0 = Math.min(box.y0, y);
        box.x1 = Math.max(box.x1, x);
        box.y1 = Math.max(box.y1, y);
      }
      file({ x0: box.x0 - BUILDING_CLEAR, y0: box.y0 - BUILDING_CLEAR, x1: box.x1 + BUILDING_CLEAR, y1: box.y1 + BUILDING_CLEAR });
    }
  }
  // A road as a chain of small boxes round its centre line, so a crown keeps off the way it grows beside.
  for (const road of town.roads) {
    if (road.kind === "bridge") continue;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [ax, ay] = road.points[i];
      const [bx, by] = road.points[i + 1];
      const span = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
      const steps = Math.max(1, Math.ceil(span / 6));
      for (let j = 0; j <= steps; j++) {
        const x = ax + ((bx - ax) * j) / steps;
        const y = ay + ((by - ay) * j) / steps;
        file({ x0: x - ROAD_CLEAR, y0: y - ROAD_CLEAR, x1: x + ROAD_CLEAR, y1: y + ROAD_CLEAR });
      }
    }
  }
  const inWater = waterTest(town.water.flatMap((body) => body.area));
  return (x, y, clear) => {
    if (gridAt(town.ground.reach, x, y) > t) return false;
    for (const box of cells.get(at(Math.floor(x / HASH_CELL), Math.floor(y / HASH_CELL))) ?? []) {
      if (x > box.x0 - clear && x < box.x1 + clear && y > box.y0 - clear && y < box.y1 + clear) return false;
    }
    return !inWater(x, y);
  };
}

/**
 * Scrub and small trees that come back onto the free ground between the shells: scrub in a ruined town and an
 * abandoned one, trees as well (larger in an abandoned one, standing in the streets and inside the walls).
 */
export function inkOvergrowth(input: DrawInput, sink: OpSink): void {
  const { sheet, decline, mood, hand, pen, brush } = input;
  if (isIntact(decline) || decline === "waning") return;
  const size = Math.max(CELL, 8 / sheet.k);
  const halfX = sheet.view.width / 2 + 20;
  const halfY = (sheet.view.width * sheet.height) / sheet.width / 2 + 20;
  const rangeX = [Math.floor((sheet.view.cx - halfX) / size), Math.floor((sheet.view.cx + halfX) / size)];
  const rangeY = [Math.floor((sheet.view.cy - halfY) / size), Math.floor((sheet.view.cy + halfY) / size)];
  let free: ReturnType<typeof freeGround> | null = null;
  const scrub: number[] = [];
  const trees: { x: number; y: number; r: number; key: number }[] = [];
  const bigTrees = decline === "abandoned";
  for (let cy = rangeY[0]; cy <= rangeY[1]; cy++) {
    for (let cx = rangeX[0]; cx <= rangeX[1]; cx++) {
      const x = (cx + 0.15 + 0.7 * rand01(sheet.seed, SCRUB, cx, cy, 0)) * size;
      const y = (cy + 0.15 + 0.7 * rand01(sheet.seed, SCRUB, cx, cy, 1)) * size;
      const grows = overgrown(input, `scrub:${cx}_${cy}`, RESISTANCE.scrub, x, y);
      const tree = overgrown(input, `tree:${cx}_${cy}`, RESISTANCE.tree, x, y);
      if (!grows && !tree) continue;
      if (input.harm && (wetAt(input, x, y) || (decline !== "abandoned" && burntAt(input, x, y)))) continue;
      if (!sheet.visible(x, y, 6)) continue;
      free ??= freeGround(input);
      const roll = rand01(sheet.seed, SCRUB, cx, cy, 2);
      if (tree) {
        const r = (bigTrees ? 2.4 + 1.8 * roll : 1.6 + 0.8 * roll) * (1 + 0.5 * rand01(sheet.seed, SCRUB, cx, cy, 3));
        if (free(x, y, r)) trees.push({ x, y, r: r * sheet.k, key: keyAt(x, y, 9) });
      } else if (free(x, y, 1)) {
        const r = Math.max(0.9, sheet.len(0.7 + 0.7 * roll));
        const [px, py] = [sheet.x(x), sheet.y(y)];
        scrub.push(px, py, r, px + r * 1.2, py - r * 0.4, r * 0.75, px - r * 0.9, py - r * 0.1, r * 0.7);
      }
    }
  }
  if (scrub.length) {
    if (frostOf(input)) driftDiscs(input, sink, scrub);
    else sink.push("ink", { t: "discs", xyr: Float32Array.from(scrub), rgb: mood.greenInk, alpha: mood.bare ? 0.45 : 0.7 });
  }
  trees.sort((a, b) => a.y - b.y || a.x - b.x);
  for (const tree of trees) {
    const [px, py] = [sheet.x(tree.x), sheet.y(tree.y)];
    if (decline !== "abandoned" && charredAt(input, tree.x, tree.y)) charTree(pen, px, py, Math.max(tree.r, 2.4), hand.tree, tree.key, charInk(mood));
    else if (frostOf(input)) frostTree(pen, brush, px, py, Math.max(tree.r, 2.4), hand.tree, tree.key, mood);
    else input.furniture.tree(pen, brush, px, py, Math.max(tree.r, 2.4), hand.tree, tree.key, mood);
  }
  pen.flush(sink, "ink");
}
