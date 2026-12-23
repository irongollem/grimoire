/*
 * Plan buildings and landmarks (#1456). A terrace reads as one mass because the wall two houses share is
 * not drawn; every roof is shaded on the side away from a light in the north west, or hatched by the quill;
 * detail follows how large a footprint is on the sheet, so the same code draws a hamlet and a city of 50,000.
 * Everything is batched: shadows, roof washes and shade are a handful of ops however many dwellings stand.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { culturePart, frameAt, leafVeins, ringFrame, slabOf } from "@/mapwright/lib/ink/cultureBuildings";
import { inkCultureCity } from "@/mapwright/lib/ink/cultureCity";
import { roofInk, roofTint } from "@/mapwright/lib/ink/cultureTint";
import { drawPlanPatch, drawPlanShell, houseHurt, houseState, houseWhere, patchPigment } from "@/mapwright/lib/ink/declineBuildings";
import { scorchPlan } from "@/mapwright/lib/ink/declineFire";
import { awashPlan } from "@/mapwright/lib/ink/declineFloodHouses";
import { inkCultureYards } from "@/mapwright/lib/ink/cultureYard";
import { cityness } from "@/mapwright/lib/ink/hands";
import { inkLandmarks } from "@/mapwright/lib/ink/inkLandmarks";
import { inkTrees } from "@/mapwright/lib/ink/inkTrees";
import { keyAt, vertexJitter } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf, subpathsOf } from "@/mapwright/lib/ink/opList";
import type { Brush, DrawInput, OpSink, Pigment, Rgb, Shape, WashStroke, Weight } from "@/mapwright/lib/ink/types";
import { quantise } from "@/mapwright/lib/town/params";
import { type BuildingPart, type TownModel } from "@/mapwright/public/town";
import type { Culture } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";

const TONE = stage("ink.roof.tone");
const HIP = stage("ink.roof.hip");
const HATCH = stage("ink.roof.hatch");

/** Points toward the light, which is in the north west. */
const LIGHT: readonly [number, number] = [-0.62, -0.78];
/** A wall within this of another footprint is a party wall. */
const PARTY_WALL = 0.6;
/** Long side of a footprint, in units, from which it gets its roof drawn. */
const FULL = 5;
const BASIC = 2.5;
const SHADE_ALPHA = 0.22;
/** What a city's height adds to the shade, so the roofs stay dark with no paint under them. */
const SHADE_CITY = 0.15;
/** A slate or stone roof is told from tile by this much ink over it. */
const SLATE_ALPHA = 0.2;
/** At a city's height a roof is drawn this many units longer than it stands, but never past this share more. */
const SWELL_UNITS = 2.6;
const SWELL_MOST = 0.16;
/** Long side in units from which a footprint wobbles as far as the hand does. */
const WOBBLE_FULL = 14;
const HIP_SHARE = 0.4;
/** Long side in units from which a roof has room for hatching, and a footprint for a heavy or medium outline. */
const HATCHED = 8;
const HEAVY = 12;
const MEDIUM = 7.5;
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
  /** The builders' culture: absent is the human roof. */
  culture?: Culture;
  skip?: boolean[];
  /** Id of the pen strokes, so a test and the monk can tell a landmark from a house. */
  id: string;
}

export interface Roofing {
  input: DrawInput;
  sink: OpSink;
  /** Metres to sheet units, with the hand's wobble and corner jitter; `crisp` has neither (dwarven stone). */
  outline(ring: readonly Point[], crisp?: boolean): number[];
  wash(path: number[], pigment: Pigment, strength: number): void;
  /** The brush for things that wash for themselves (trees): batched with everything else. */
  brush: Brush;
  shadow(ring: readonly Point[], reach: number): void;
  /** A footprint's longest side in units, its middle and how much of a roof it earns. */
  measure(ring: readonly Point[]): { long: number; centre: Point; detail: Detail };
  /** Erases the footprint from the ink at the next `commit`. */
  erase(path: number[]): void;
  /** Darkens the footprint with a thin wash of the ink, over the erase. */
  slate(path: number[]): void;
  /** The ink of a culture's outlines under a night; null elsewhere. */
  hue: Rgb | null;
  /** Lays the culture's own colour over the footprint, over the erase; nothing for the human roof. */
  tint(path: number[]): void;
  part(part: BuildingPart, look: PartLook, key: number): void;
  /** Erase, shade, then the pen's strokes, in that order. */
  commit(): void;
  finish(): void;
  draft: boolean;
}

export function createRoofing(input: DrawInput, sink: OpSink): Roofing {
  const { sheet, hand, pen, brush, mood } = input;
  const { k } = sheet;
  const city = cityness(k);
  const draft = input.quality === "draft";
  const groups = new Map<string, { paths: number[][]; stroke: WashStroke }>();
  let erased: number[][] = [];
  let shaded: number[][] = [];
  let slated: number[][] = [];
  let tinted: number[][] = [];
  const tone = roofTint(input.culture, mood, city);
  const hue = roofInk(input.culture, mood, city);

  // What was batched before us (the ground's lines) must be down before footprints are erased from it.
  brush.flush(sink);
  pen.flush(sink, "ink");

  const group = (stroke: WashStroke) => {
    // Every drop shadow is one group; soot has its own, or it would take the shadows' strength.
    const bucket = stroke.pigment === "shadow" ? (stroke.id.startsWith("char") ? stroke.id : 0) : Math.round(stroke.strength * 5);
    const id = `${stroke.pigment}|${bucket}|${stroke.rim === true}|${stroke.knockout === true}`;
    let found = groups.get(id);
    if (!found) {
      found = { paths: [], stroke: { ...stroke, id: stroke.id, key: keyAt(0, 0, stage(id)) } };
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
  const outline = (ring: readonly Point[], crisp = false) => {
    if (crisp) return project(ring);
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

  /** A dwarven roof is a flat slab: a parapet round its rim, a step on a large one and the stone's courses. */
  function drawSlab(part: BuildingPart, look: PartLook, key: number, axis: Axis): void {
    const { ring } = part;
    const g = ringFrame(ring);
    const stroke = (extra: number, alpha: number) => ({ id: `${look.id}-roof`, weight: 0 as Weight, alpha, key: key + extra, ...(hue && { rgb: hue }) });
    const seg = (a: Point, b: Point, extra: number, alpha: number) => pen.tick(sheet.x(a[0]), sheet.y(a[1]), sheet.x(b[0]), sheet.y(b[1]), stroke(extra, alpha));
    if (look.detail === "basic") {
      // A small hall is one dark block of stone with its one course, so a town of them reads from far.
      return seg(frameAt(g, 0, -g.hs * 0.7), frameAt(g, 0, g.hs * 0.7), 1, 0.7);
    }
    const slab = slabOf(ring, k, sheet.seed, draft);
    pen.edges(project(slab.parapet), true, stroke(30, 0.8));
    if (slab.step.length) pen.edges(project(slab.step), true, stroke(31, 0.8));
    // The dark rim and the stone's bond.
    // One path a house, and only below a city's height, where each one more costs the ink a measurable share.
    if (city < 0.5) shaded.push(oriented(project(slab.rim)));
    slab.joints.forEach(([a, b], i) => seg(a, b, 200 + i, 0.32));
    slab.courses.forEach(([a, b], i) => seg(a, b, 40 + i, 0.55));
    if (hand.roof === "shade") {
      const shade = shadedHalf(ring, axis);
      if (shade.length >= 3) shaded.push(oriented(project(shade)));
    }
  }

  function drawRoof(part: BuildingPart, look: PartLook, key: number): void {
    const { ring, ridge } = part;
    const axis = axisOf(ring, ridge);
    const ridgeWeight: Weight = sheet.closeness > 0.3 || city > 0.5 ? 1 : 0;
    const stroke = (extra: number, weight: Weight, alpha = 0.55 + 0.25 * city) => ({
      id: `${look.id}-roof`,
      weight,
      alpha,
      key: key + extra,
      ...(hue && { rgb: hue }),
    });
    const tick = (a: Point, b: Point, extra: number, weight: Weight, alpha?: number) =>
      pen.tick(sheet.x(a[0]), sheet.y(a[1]), sheet.x(b[0]), sheet.y(b[1]), stroke(extra, weight, alpha));

    if (look.detail === "mini") return;
    if (look.culture === "dwarven") return drawSlab(part, look, key, axis);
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
    if (look.culture === "elven" && !draft && look.detail === "full") {
      leafVeins(ring, ridgeB[0] - ridgeA[0], ridgeB[1] - ridgeA[1]).forEach(([a, b], i) => tick(a, b, 60 + i, 0, 0.5));
    }

    if (hand.roof === "shade") {
      if (shade.length >= 3) shaded.push(oriented(project(shade)));
      return;
    }
    if (hand.roof !== "hatch" || draft || longestEdge(ring) * k < HATCHED - 3.5 * city) return;
    const dx = ridgeB[0] - ridgeA[0];
    const dy = ridgeB[1] - ridgeA[1];
    const span = Math.sqrt(dx * dx + dy * dy);
    if (span === 0) return;
    const s = shadeSign(dx, dy);
    const nx = (-dy / span) * s;
    const ny = (dx / span) * s;
    const spacing = Math.max(1.7, (2.2 - 0.3 * city) / k);
    const count = Math.max(3, Math.round(span / spacing));
    const [cqx, cqy] = [quantise(ridgeA[0]), quantise(ridgeA[1])];
    for (let i = 0; i <= count; i++) {
      if (rand01(sheet.seed, HATCH, cqx, cqy, i) < 0.12) continue;
      const f = (i + 0.15) / (count + 0.3);
      const px = ridgeA[0] + dx * f;
      const py = ridgeA[1] + dy * f;
      const reach = rayExit(ring, px, py, nx, ny) * (0.75 + 0.3 * rand01(sheet.seed, HATCH, cqx, cqy, 64 + i));
      if (reach > 0) tick([px, py], [px + nx * reach, py + ny * reach], 8 + i, 0, 0.6 + 0.25 * city);
    }
  }

  return {
    input,
    sink,
    outline,
    wash: (path, pigment, strength) => {
      const target = group({ id: "roof", pigment: mood.roof(pigment), strength, knockout: true, key: 0 });
      target.paths.push(oriented(path));
    },
    brush: batched,
    hue,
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
    slate: (path) => {
      slated.push(oriented(path));
    },
    tint: (path) => {
      // A city's houses are tens of thousands, and one more fill over them is a third more ink: its roofs are told apart by the wash and the outlines, and only the dwarves' stone takes the tint (in the place of the slate).
      if (tone && (city < 0.5 || input.culture === "dwarven")) tinted.push(oriented(path));
    },
    part: (part, look, key) => {
      drawRoof(part, look, key);
    },
    commit: () => {
      if (erased.length) sink.push("ink", { t: "fill", shape: shapeOf(erased, true), rgb: hand.paperRgb, alpha: 1, erase: true });
      if (slated.length) sink.push("ink", { t: "fill", shape: shapeOf(slated, true), rgb: mood.deep, alpha: SLATE_ALPHA * mood.shade });
      if (tinted.length && tone) sink.push("ink", { t: "fill", shape: shapeOf(tinted, true), rgb: tone.rgb, alpha: tone.alpha });
      if (shaded.length) {
        sink.push("ink", { t: "fill", shape: shapeOf(shaded, true), rgb: mood.deep, alpha: (SHADE_ALPHA + SHADE_CITY * city) * mood.shade });
      }
      erased = [];
      shaded = [];
      slated = [];
      tinted = [];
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

/** The part grown about its own middle: at a city's height a house is drawn larger than it stands, or it is a speck. */
export function swollen(part: BuildingPart, k: number): BuildingPart {
  const long = longestEdge(part.ring) * k;
  const more = long === 0 ? 0 : cityness(k) * Math.min(SWELL_MOST, SWELL_UNITS / long);
  if (more === 0) return part;
  const [cx, cy] = centroidOf(part.ring);
  const grow = ([x, y]: Point): Point => [cx + (x - cx) * (1 + more), cy + (y - cy) * (1 + more)];
  return { ...part, ring: part.ring.map(grow), ridge: [grow(part.ridge[0]), grow(part.ridge[1])] };
}

/** The roof's pigment under a culture, whether it is stone (slate over it in a city) and how much of its colour is laid: dwarves roof in stone, halflings in thatch, elves in leaf green. */
function cultureRoof(culture: Culture, human: Pigment, thatch: Pigment): { pigment: Pigment; stone: boolean; soften: number } {
  if (culture === "dwarven") return { pigment: "stone", stone: true, soften: 1 };
  if (culture === "elven") return { pigment: "green", stone: false, soften: 0.85 };
  if (culture === "halfling") return { pigment: "straw", stone: false, soften: 1 };
  return { pigment: human, stone: thatch === "stone", soften: 1 };
}

function drawBuildings(roofing: Roofing, town: TownModel): void {
  const { sheet, hand } = roofing.input;
  const parts: { part: BuildingPart; building: TownModel["buildings"][number]; index: number }[] = [];
  for (const building of town.buildings) {
    const [cx, cy] = centroidOf(building.parts[0]?.ring ?? []);
    if (!building.parts.length || !sheet.visible(cx, cy, 16)) continue;
    building.parts.forEach((part, index) => parts.push({ part, building, index }));
  }
  // Party walls are read from the houses as they stand, not as they are drawn.
  const skips = partyWalls(parts.map((p) => p.part));
  const k = sheet.k;
  const city = cityness(k);
  const inCity = city > 0.5;

  const culture = roofing.input.culture;
  const { decline } = roofing.input;
  // From a city's height a culture shows in its blocks; laid first so the washes under the roofs stay under them.
  inkCultureCity(roofing, town.blocks, roofing.input.t);
  parts.forEach(({ part: standing, building, index }, i) => {
    const [cx, cy] = centroidOf(building.parts[0].ring);
    const swell = swollen(standing, k);
    const long = longestEdge(swell.ring) * k;
    const detail = detailOf(long);
    // Each culture draws the same footprint in its own shape; the human ring is the model's own.
    const part = culturePart(culture, swell, long);
    const { pigment: thatch, strength: tone } = roofTone(sheet.seed, cx, cy, building.zone, building.shade);
    // A small roof is mostly outline: its colour is laid stronger, or a city reads as confetti.
    const small = long < MEDIUM;
    const strength = Math.min(1, (small ? tone + 0.45 : tone) + 0.3 * city);
    // Straw and earth roofs a few units across are lost in the worn ground; terracotta still says "house".
    const human = (small || inCity) && thatch !== "stone" ? "roof" : thatch;
    const { pigment, stone, soften } = cultureRoof(culture, human, thatch);
    // Dwarven stone is ruled heavier than anything thatched, from the smallest hall up.
    const weight: Weight = inCity || long >= (culture === "dwarven" ? MEDIUM : HEAVY) ? 2 : small && culture !== "dwarven" ? 0 : 1;
    const path = roofing.outline(part.ring, culture === "dwarven");
    const base = flat(part.ring).map((v, n) => (n % 2 === 0 ? sheet.x(v) : sheet.y(v)));
    const state = decline ? houseState(decline, building.id, houseWhere(roofing.input, building)) : "whole";
    const hurt = houseHurt(roofing.input, building);
    const scorched = hurt === "scorched";
    if (state === "shell") {
      // No roof, no shadow, no wash: the ground shows through the walls.
      roofing.erase(base);
      drawPlanShell(roofing, { id: building.id, ring: part.ring, path, weight, key: keyAt(cx, cy, index), city: inCity, long, ...(hurt && { hurt }) });
      return;
    }
    roofing.shadow(part.ring, 1 + 0.6 * city);
    // An elven house has walls under its leaf: the model's footprint, pale, with its own thin outline.
    const body = culture === "elven" && city < 0.5 && part.ring !== swell.ring ? swell.ring : null;
    if (body) {
      const bodyBase = flat(body).map((v, n) => (n % 2 === 0 ? sheet.x(v) : sheet.y(v)));
      roofing.wash(bodyBase, "stone", 1);
      roofing.erase(bodyBase);
      roofing.input.pen.edges(roofing.outline(body), true, { id: "building-body", weight: 1, key: keyAt(cx, cy, index + 7), alpha: 0.9 });
    }
    // From a city's height a mended roof is one wash in the patch colour: a second wash per house breaks the wash groups.
    roofing.wash(base, state === "patched" && inCity && !scorched ? patchPigment(pigment) : pigment, strength * soften);
    roofing.erase(base);
    if (inCity && stone && culture !== "dwarven") roofing.slate([...base]);
    roofing.tint(base);
    const key = keyAt(cx, cy, index);
    const hip = part.ring.length === 4 && rand01(sheet.seed, HIP, quantise(cx), quantise(cy), 0) < HIP_SHARE;
    // A mended roof has lost its ridge and its hatching: a plain slope with a patch of another colour on it.
    roofing.part(part, { detail: state === "patched" ? "mini" : detail, hip, weight, id: "building", ...(culture !== "human" && { culture }) }, key);
    if (scorched) scorchPlan(roofing, part.ring, key);
    else if (state === "patched" && !inCity) drawPlanPatch(roofing, part.ring, pigment, key);
    const faint = small && !inCity && hand.pen === "ruled";
    roofing.input.pen.edges(path, true, { id: "building", weight, key, ...(faint && { alpha: 0.72 }), ...(roofing.hue && { rgb: roofing.hue }) }, part.ring.length === skips[i].length ? skips[i] : undefined);
    if (hurt === "awash" || (hurt === "drowned" && state === "whole")) awashPlan(roofing, path, key);
  });
  roofing.commit();
}

export function inkRoofs(input: DrawInput, sink: OpSink): void {
  const roofing = createRoofing(input, sink);
  drawBuildings(roofing, input.town);
  inkLandmarks(roofing);
  inkTrees(roofing, input.town, sink);
  inkCultureYards(roofing, input.town, input.t);
  roofing.finish();
}
