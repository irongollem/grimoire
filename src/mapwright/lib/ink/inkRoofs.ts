/*
 * Plan buildings, landmarks and trees (#1456). A terrace reads as one mass because the wall two houses share is
 * not drawn; every roof is shaded on the side away from a light in the north west, or hatched by the quill;
 * detail follows how large a footprint is on the sheet, so the same code draws a hamlet and a city of 50,000.
 * Everything is batched: shadows, roof washes and shade are a handful of ops however many dwellings stand.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { inkLandmarks } from "@/mapwright/lib/ink/inkLandmarks";
import { keyAt, vertexJitter } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf, subpathsOf } from "@/mapwright/lib/ink/opList";
import { TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import { GREEN_INK } from "@/mapwright/lib/ink/palette";
import type { Brush, DrawInput, OpSink, Pigment, Shape, WashStroke, Weight } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { TREE_KINDS, type BuildingPart, type TownModel, type TreeKind } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

const TONE = stage("ink.roof.tone");
const HIP = stage("ink.roof.hip");
const HATCH = stage("ink.roof.hatch");
const FAR = stage("ink.tree.far");

/** Points toward the light, which is in the north west. */
const LIGHT: readonly [number, number] = [-0.62, -0.78];
/** A wall within this of another footprint is a party wall. */
const PARTY_WALL = 0.6;
/** Long side of a footprint, in units, from which it gets its roof drawn. */
const FULL = 5;
const BASIC = 2.5;
const SHADE_ALPHA = 0.22;
/** Long side in units from which a footprint wobbles as far as the hand does. */
const WOBBLE_FULL = 14;
const HIP_SHARE = 0.4;
/** Long side in units from which a roof has room for hatching, and a footprint for a heavy or medium outline. */
const HATCHED = 8;
const HEAVY = 12;
const MEDIUM = 7.5;
const TREE_CELL = 16;
/** A crown this small on the sheet is a dot, and a wood is only its edge. */
const TINY_CROWN = 1.6;
const REACH_FOR_EDGE = 2.4;
const ORCHARD_CROWN = 0.8;
/** A wood seen from far off is drawn with these shares of its crowns, or it is a sheet of stipple. */
export const FAR_EDGE_SHARE = 0.32;
export const FAR_HEART_SHARE = 0.05;
const FAR_CROWN = 5;
const FAR_SHEET = 0.8;

/** Whether a wood is seen from too far for each of its trees: a small crown, or a city's height. */
export function isFar(crown: number, k: number): boolean {
  return crown < FAR_CROWN || k < FAR_SHEET;
}

export type Detail = "full" | "basic" | "mini";

export function detailOf(longSide: number): Detail {
  if (longSide >= FULL) return "full";
  return longSide >= BASIC ? "basic" : "mini";
}

/** Positive area in the sheet's y-down frame, which is how the batches are wound. */
export function signedArea(path: ArrayLike<number>): number {
  let sum = 0;
  const n = path.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    sum += path[2 * i] * path[2 * j + 1] - path[2 * j] * path[2 * i + 1];
  }
  return sum / 2;
}

export function oriented(path: number[]): number[] {
  if (signedArea(path) >= 0) return path;
  const out: number[] = [];
  for (let i = path.length - 2; i >= 0; i -= 2) out.push(path[i], path[i + 1]);
  return out;
}

export function centroidOf(ring: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of ring) {
    x += p[0];
    y += p[1];
  }
  return [x / ring.length, y / ring.length];
}

/** The side of a line along (dx, dy) that faces away from the light: +1 is the left-hand normal (-dy, dx). */
export function shadeSign(dx: number, dy: number): 1 | -1 {
  return -dy * LIGHT[0] + dx * LIGHT[1] < 0 ? 1 : -1;
}

export interface Axis {
  a: Point;
  b: Point;
  /** The ridge ran along the edge of the footprint (an apse): the axis is drawn through its middle instead. */
  boundary: boolean;
}

export function axisOf(ring: readonly Point[], ridge: readonly [Point, Point]): Axis {
  const [r0, r1] = ridge;
  const len = Math.sqrt((r1[0] - r0[0]) * (r1[0] - r0[0]) + (r1[1] - r0[1]) * (r1[1] - r0[1]));
  if (len === 0) return { a: r0, b: r1, boundary: false };
  const nx = -(r1[1] - r0[1]) / len;
  const ny = (r1[0] - r0[0]) / len;
  const off = ring.map(([x, y]) => (x - r0[0]) * nx + (y - r0[1]) * ny);
  const lo = Math.min(...off);
  const hi = Math.max(...off);
  if (lo < -0.05 && hi > 0.05) return { a: r0, b: r1, boundary: false };
  const sign = hi > -lo ? 1 : -1;
  const far = Math.max(hi, -lo);
  const mid: Point = [(r0[0] + r1[0]) / 2, (r0[1] + r1[1]) / 2];
  return { a: mid, b: [mid[0] + nx * sign * far, mid[1] + ny * sign * far], boundary: true };
}

/** The part of a convex ring on the side of the line a to b that is turned from the light. */
export function shadedHalf(ring: readonly Point[], axis: Axis): Point[] {
  const dx = axis.b[0] - axis.a[0];
  const dy = axis.b[1] - axis.a[1];
  const s = shadeSign(dx, dy);
  const nx = -dy * s;
  const ny = dx * s;
  const out: Point[] = [];
  const side = (p: Point) => (p[0] - axis.a[0]) * nx + (p[1] - axis.a[1]) * ny;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const sp = side(p);
    const sq = side(q);
    if (sp >= 0) out.push(p);
    if (sp >= 0 !== sq >= 0) {
      const f = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
    }
  }
  return out;
}

/** Where a ray from inside a convex ring leaves it, as a distance along the unit direction. */
function rayExit(ring: readonly Point[], px: number, py: number, dx: number, dy: number): number {
  let best = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    const ex = bx - ax;
    const ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - px) * ey - (ay - py) * ex) / den;
    const u = ((ax - px) * dy - (ay - py) * dx) / den;
    if (t > best && u >= 0 && u <= 1) best = t;
  }
  return best;
}

function hullOf(points: Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = (list: Point[]) => {
    const chain: Point[] = [];
    for (const p of list) {
      while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) chain.pop();
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return [...build(sorted), ...build(sorted.reverse())];
}

export function longestEdge(ring: readonly Point[]): number {
  let best = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[(i + 1) % ring.length];
    best = Math.max(best, (bx - ax) * (bx - ax) + (by - ay) * (by - ay));
  }
  return Math.sqrt(best);
}

/** A flat list of x,y pairs of a metres ring. */
const flat = (ring: readonly Point[]) => ring.flatMap(([x, y]) => [x, y]);

export interface PartLook {
  detail: Detail;
  hip: boolean;
  weight: Weight;
  skip?: boolean[];
  /** Id of the pen strokes, so a test and the monk can tell a landmark from a house. */
  id: string;
}

export interface Roofing {
  input: DrawInput;
  sink: OpSink;
  /** Metres to sheet units, with the hand's wobble and corner jitter. */
  outline(ring: readonly Point[]): number[];
  wash(path: number[], pigment: Pigment, strength: number): void;
  /** The brush for things that wash for themselves (trees): batched with everything else. */
  brush: Brush;
  shadow(ring: readonly Point[], reach: number): void;
  /** A footprint's longest side in units, its middle and how much of a roof it earns. */
  measure(ring: readonly Point[]): { long: number; centre: Point; detail: Detail };
  /** Erases the footprint from the ink at the next `commit`. */
  erase(path: number[]): void;
  part(part: BuildingPart, look: PartLook, key: number): void;
  /** Erase, shade, then the pen's strokes, in that order. */
  commit(): void;
  finish(): void;
  draft: boolean;
}

export function createRoofing(input: DrawInput, sink: OpSink): Roofing {
  const { sheet, hand, pen, brush } = input;
  const { k } = sheet;
  const draft = input.quality === "draft";
  const groups = new Map<string, { paths: number[][]; stroke: WashStroke }>();
  let erased: number[][] = [];
  let shaded: number[][] = [];

  // What was batched before us (the ground's lines) must be down before footprints are erased from it.
  brush.flush(sink);
  pen.flush(sink, "ink");

  const group = (stroke: WashStroke) => {
    const bucket = stroke.pigment === "shadow" ? 0 : Math.round(stroke.strength * 5);
    const id = `${stroke.pigment}|${bucket}|${stroke.rim === true}|${stroke.knockout === true}`;
    let found = groups.get(id);
    if (!found) {
      found = { paths: [], stroke: { ...stroke, id: stroke.id, key: keyAt(0, 0, groups.size + 1) } };
      groups.set(id, found);
    }
    return found;
  };

  const batched: Brush = {
    wash: (shape: Shape, stroke: WashStroke) => {
      const target = group(stroke);
      for (const sub of subpathsOf(shape)) target.paths.push(oriented(Array.from(sub)));
    },
    flush: () => {},
  };

  /** A small footprint has less room to stray: a hand wobbles a barn more than a hovel. */
  const outline = (ring: readonly Point[]) => {
    const room = Math.min(1, (longestEdge(ring) * k) / WOBBLE_FULL);
    const out = Array.from(sheet.ring(ring, hand.wobble * room));
    if (hand.cornerJitter > 0) {
      const jitter = hand.cornerJitter * k * room;
      ring.forEach(([mx, my], i) => {
        const [jx, jy] = vertexJitter(sheet.seed, mx, my);
        out[2 * i] += jx * jitter;
        out[2 * i + 1] += jy * jitter;
      });
    }
    return out;
  };
  const project = (points: readonly Point[]) => points.flatMap(([x, y]) => [sheet.x(x), sheet.y(y)]);

  function drawRoof(part: BuildingPart, look: PartLook, key: number): void {
    const { ring, ridge } = part;
    const axis = axisOf(ring, ridge);
    const ridgeWeight: Weight = sheet.closeness > 0.3 ? 1 : 0;
    const stroke = (extra: number, weight: Weight, alpha = 0.55) => ({
      id: `${look.id}-roof`,
      weight,
      alpha,
      key: key + extra,
    });
    const tick = (a: Point, b: Point, extra: number, weight: Weight, alpha?: number) =>
      pen.tick(sheet.x(a[0]), sheet.y(a[1]), sheet.x(b[0]), sheet.y(b[1]), stroke(extra, weight, alpha));

    if (look.detail === "mini") return;
    if (look.detail === "basic") return tick(axis.a, axis.b, 1, 0);

    const [r0, r1] = [axis.a, axis.b];
    const rect = ring.length === 4 && !axis.boundary;
    let ridgeA = r0;
    let ridgeB = r1;
    let shade: Point[];
    if (rect) {
      const len = Math.sqrt((r1[0] - r0[0]) * (r1[0] - r0[0]) + (r1[1] - r0[1]) * (r1[1] - r0[1]));
      const ux = (r1[0] - r0[0]) / len;
      const uy = (r1[1] - r0[1]) / len;
      const [cx, cy] = centroidOf(ring);
      const along = ring.map(([x, y]) => (x - cx) * ux + (y - cy) * uy);
      const across = ring.map(([x, y]) => (y - cy) * ux - (x - cx) * uy);
      const hl = (Math.max(...along) - Math.min(...along)) / 2;
      const hs = (Math.max(...across) - Math.min(...across)) / 2;
      const s = shadeSign(ux, uy);
      // The left-hand normal of (ux, uy) is (-uy, ux).
      const at = (e: number, side: number): Point => [
        cx + ux * hl * e - uy * hs * side,
        cy + uy * hl * e + ux * hs * side,
      ];
      const hip = look.hip;
      const inset = hip ? Math.min(hs * 0.75, hl * 0.5) : 0;
      ridgeA = at(-1 + inset / hl, 0);
      ridgeB = at(1 - inset / hl, 0);
      shade = [at(-1, s), at(1, s), ridgeB, ridgeA];
      if (hip) {
        for (const side of [-1, 1]) {
          tick(ridgeA, at(-1, side), 2 + side, ridgeWeight);
          tick(ridgeB, at(1, side), 4 + side, ridgeWeight);
        }
      }
    } else {
      shade = shadedHalf(ring, axis);
    }
    tick(ridgeA, ridgeB, 0, ridgeWeight);

    if (hand.roof === "shade") {
      if (shade.length >= 3) shaded.push(oriented(project(shade)));
      return;
    }
    if (hand.roof !== "hatch" || draft || longestEdge(ring) * k < HATCHED) return;
    const dx = ridgeB[0] - ridgeA[0];
    const dy = ridgeB[1] - ridgeA[1];
    const span = Math.sqrt(dx * dx + dy * dy);
    if (span === 0) return;
    const s = shadeSign(dx, dy);
    const nx = (-dy / span) * s;
    const ny = (dx / span) * s;
    const spacing = Math.max(1.7, 2.2 / k);
    const count = Math.max(3, Math.round(span / spacing));
    const [cqx, cqy] = [quantise(ridgeA[0]), quantise(ridgeA[1])];
    for (let i = 0; i <= count; i++) {
      if (rand01(sheet.seed, HATCH, cqx, cqy, i) < 0.12) continue;
      const f = (i + 0.15) / (count + 0.3);
      const px = ridgeA[0] + dx * f;
      const py = ridgeA[1] + dy * f;
      const reach = rayExit(ring, px, py, nx, ny) * (0.75 + 0.3 * rand01(sheet.seed, HATCH, cqx, cqy, 64 + i));
      if (reach > 0) tick([px, py], [px + nx * reach, py + ny * reach], 8 + i, 0, 0.6);
    }
  }

  return {
    input,
    sink,
    outline,
    wash: (path, pigment, strength) => {
      const target = group({ id: "roof", pigment, strength, knockout: true, key: 0 });
      target.paths.push(oriented(path));
    },
    brush: batched,
    measure: (ring) => {
      const long = longestEdge(ring) * k;
      return { long, centre: centroidOf(ring), detail: detailOf(long) };
    },
    shadow: (ring, reach) => {
      const { shadow } = hand;
      if (!shadow) return;
      const moved = ring.map(([x, y]): Point => [x + shadow.dx * reach, y + shadow.dy * reach]);
      const target = group({ id: "shadow", pigment: "shadow", strength: shadow.alpha, key: 0 });
      target.paths.push(oriented(project(hullOf([...ring, ...moved]))));
    },
    erase: (path) => {
      erased.push(path);
    },
    part: (part, look, key) => {
      drawRoof(part, look, key);
    },
    commit: () => {
      if (erased.length) sink.push("ink", { t: "fill", shape: shapeOf(erased, true), rgb: hand.paperRgb, alpha: 1, erase: true });
      if (shaded.length) sink.push("ink", { t: "fill", shape: shapeOf(shaded, true), rgb: hand.ink, alpha: SHADE_ALPHA });
      erased = [];
      shaded = [];
      pen.flush(sink, "ink");
    },
    finish: () => {
      for (const { paths, stroke } of groups.values()) {
        brush.wash(shapeOf(paths, true), { ...stroke, strength: stroke.pigment === "shadow" ? stroke.strength : Math.round(stroke.strength * 5) / 5 });
      }
      groups.clear();
      brush.flush(sink);
    },
    draft,
  };
}

/** Roof colour by zone and the building's own shade: the core is deepest, the farms are thatch. */
const TONES: Record<string, readonly (readonly [Pigment, number])[]> = {
  core: [["roof", 0.8], ["stone", 1]],
  mid: [["roof", 0.55], ["earth", 0.85], ["stone", 1]],
  outer: [["earth", 0.45], ["roof", 0.7], ["straw", 1]],
  farm: [["straw", 0.55], ["earth", 1]],
};
const ZONE_DEPTH: Record<string, number> = { core: 0.8, mid: 0.6, outer: 0.45, farm: 0.4 };

export function roofTone(seed: number, x: number, y: number, zone: string, shade: number): { pigment: Pigment; strength: number } {
  const [qx, qy] = [quantise(x), quantise(y)];
  const pick = rand01(seed, TONE, qx, qy, 0);
  const pigment = (TONES[zone] ?? TONES.mid).find(([, upTo]) => pick < upTo)?.[0] ?? "roof";
  const strength = ZONE_DEPTH[zone] + (shade - 0.5) * 0.45 + (rand01(seed, TONE, qx, qy, 1) - 0.5) * 0.25;
  return { pigment, strength: Math.max(0.1, Math.min(1, strength)) };
}

interface PartSpot {
  ring: readonly Point[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Edges of parts whose middle sits on or beside another footprint: the walls two houses share. */
export function partyWalls(parts: readonly { ring: readonly Point[] }[]): boolean[][] {
  const cell = 8;
  const cells = new Map<number, number[]>();
  const spots: PartSpot[] = parts.map(({ ring }) => {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    return { ring, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  });
  const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
  spots.forEach((s, i) => {
    for (let cy = Math.floor((s.y0 - PARTY_WALL) / cell); cy <= Math.floor((s.y1 + PARTY_WALL) / cell); cy++) {
      for (let cx = Math.floor((s.x0 - PARTY_WALL) / cell); cx <= Math.floor((s.x1 + PARTY_WALL) / cell); cx++) {
        const key = cellKey(cx, cy);
        const list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
    }
  });
  const near = (spot: PartSpot, x: number, y: number) => {
    const { ring } = spot;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const ex = bx - ax;
      const ey = by - ay;
      const len2 = ex * ex + ey * ey;
      const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / len2));
      const dx = x - (ax + ex * u);
      const dy = y - (ay + ey * u);
      if (dx * dx + dy * dy <= PARTY_WALL * PARTY_WALL) return true;
    }
    return inside;
  };
  return spots.map((spot, self) =>
    spot.ring.map((p, i) => {
      const q = spot.ring[(i + 1) % spot.ring.length];
      const mx = (p[0] + q[0]) / 2;
      const my = (p[1] + q[1]) / 2;
      const others = cells.get(cellKey(Math.floor(mx / cell), Math.floor(my / cell))) ?? [];
      return others.some((o) => o !== self && near(spots[o], mx, my));
    }),
  );
}

function drawBuildings(roofing: Roofing, town: TownModel): void {
  const { sheet } = roofing.input;
  const parts: { part: BuildingPart; building: TownModel["buildings"][number]; index: number }[] = [];
  for (const building of town.buildings) {
    const [cx, cy] = centroidOf(building.parts[0]?.ring ?? []);
    if (!building.parts.length || !sheet.visible(cx, cy, 16)) continue;
    building.parts.forEach((part, index) => parts.push({ part, building, index }));
  }
  const skips = partyWalls(parts.map((p) => p.part));
  const k = sheet.k;

  parts.forEach(({ part, building, index }, i) => {
    const [cx, cy] = centroidOf(building.parts[0].ring);
    const detail = detailOf(longestEdge(part.ring) * k);
    const long = longestEdge(part.ring) * k;
    const { pigment: thatch, strength: tone } = roofTone(sheet.seed, cx, cy, building.zone, building.shade);
    // A small roof is mostly outline: its colour is laid stronger and its line finer, or a city reads as confetti.
    const small = long < MEDIUM;
    const strength = small ? Math.min(1, tone + 0.45) : tone;
    // Straw and earth roofs a few units across are lost in the worn ground; terracotta still says "house".
    const pigment = small && thatch !== "stone" ? "roof" : thatch;
    const weight: Weight = long >= HEAVY ? 2 : small ? 0 : 1;
    const path = roofing.outline(part.ring);
    const base = flat(part.ring).map((v, n) => (n % 2 === 0 ? sheet.x(v) : sheet.y(v)));
    roofing.shadow(part.ring, 1);
    roofing.wash(base, pigment, strength);
    roofing.erase(base);
    const key = keyAt(cx, cy, index);
    const hip = part.ring.length === 4 && rand01(sheet.seed, HIP, quantise(cx), quantise(cy), 0) < HIP_SHARE;
    roofing.part(part, { detail, hip, weight, id: "building" }, key);
    roofing.input.pen.edges(path, true, { id: "building", weight, key, ...(small && { alpha: 0.72 }) }, skips[i]);
  });
  roofing.commit();
}

/** The one place a tree's sixth number becomes a kind; a model older than the kinds has only woods. */
export function treeKindOf(code: number | undefined): TreeKind {
  return TREE_KINDS[code ?? 0] ?? "wood";
}

function drawTrees(roofing: Roofing, town: TownModel, sink: OpSink): void {
  const { sheet, hand, pen, furniture } = roofing.input;
  const { trees } = town.outskirts;
  const count = Math.floor(trees.length / TREE_STRIDE);
  if (!count) return;
  const at = (i: number, n: number) => trees[TREE_STRIDE * i + n];
  const kinds = Array.from({ length: count }, (_, i) => treeKindOf(at(i, 5)));
  // Only a wood has a heart and a rim; a lone tree and an orchard tree are each drawn whole.
  const cells = new Map<number, number[]>();
  const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);
  for (let i = 0; i < count; i++) {
    if (kinds[i] !== "wood") continue;
    const key = cellKey(Math.floor(at(i, 0) / TREE_CELL), Math.floor(at(i, 1) / TREE_CELL));
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  const dots: number[] = [];
  const k = sheet.k;

  for (let i = 0; i < count; i++) {
    const [x, y, r] = [at(i, 0), at(i, 1), at(i, 2)];
    if (!sheet.visible(x, y, r + 4)) continue;
    let inside = false;
    if (kinds[i] === "wood") {
      const cx = Math.floor(x / TREE_CELL);
      const cy = Math.floor(y / TREE_CELL);
      const quadrants = [false, false, false, false];
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (const j of cells.get(cellKey(gx, gy)) ?? []) {
            if (j === i) continue;
            const dx = at(j, 0) - x;
            const dy = at(j, 1) - y;
            const reach = REACH_FOR_EDGE * (r + at(j, 2));
            if (dx * dx + dy * dy <= reach * reach) quadrants[Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 1) : dy > 0 ? 2 : 3] = true;
          }
        }
      }
      inside = quadrants.every(Boolean);
    }
    // An orchard is kept: small round crowns, where a wild tree takes the hand's own shape.
    const orchard = kinds[i] === "orchard";
    const sr = r * k * (orchard ? ORCHARD_CROWN : 1);
    const key = keyAt(x, y, 7);
    const style = orchard ? "disc" : hand.tree;
    if (kinds[i] === "wood" && isFar(sr, k)) {
      if (rand01(sheet.seed, FAR, quantise(x), quantise(y)) >= (inside ? FAR_HEART_SHARE : FAR_EDGE_SHARE)) continue;
    }
    const stamp = () => furniture.tree(pen, roofing.brush, sheet.x(x), sheet.y(y), sr, style, !inside, key);
    if (sr >= TINY_CROWN) {
      if (!inside || !roofing.draft) stamp();
    } else if (kinds[i] !== "wood") {
      dots.push(sheet.x(x), sheet.y(y), Math.max(0.6, sr));
    } else if (!inside) {
      stamp();
    }
  }
  if (dots.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(dots), rgb: GREEN_INK, alpha: 0.8 });
  roofing.commit();
}

export function inkRoofs(input: DrawInput, sink: OpSink): void {
  const roofing = createRoofing(input, sink);
  drawBuildings(roofing, input.town);
  inkLandmarks(roofing);
  drawTrees(roofing, input.town, sink);
  roofing.finish();
}
