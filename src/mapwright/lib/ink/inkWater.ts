/*
 * Rivers, lakes and shores (#1456): the wash that fills a river or a closed shore, the banks (heavy where the
 * ground faces away from the light in the north west, fine where it faces it), and the life on the water:
 * three dashed waterlines for the ruled hand, scattered ripples (dense near the banks) for the quill.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { coveredBy, uncovered } from "@/mapwright/lib/ink/confluence";
import { insideRings, isDraft, nestedWinding, openRing, pathLength, pointAlong, touches, viewRect } from "@/mapwright/lib/ink/inkGeometry";
import { freezeOf, iceSheet, type Freeze } from "@/mapwright/lib/ink/frostWater";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { DrawInput, OpSink, Sheet, Weight } from "@/mapwright/lib/ink/types";
import { arcLengths, chaikin } from "@/mapwright/lib/polyline";
import { direction } from "@/mapwright/lib/trig";
import { lerp, quantise } from "@/mapwright/lib/town/params";
import type { WaterBody } from "@/mapwright/public/town";
import type { Rect } from "@/mapwright/public/types";
import type { Point } from "@/mapwright/public/types";

const RIPPLE = stage("ink.water.ripple");
const REEDS = stage("ink.water.reeds");
const CRACK = stage("ink.water.crack");
const FLECK = stage("ink.water.fleck");
const FROST = stage("ink.water.frost");
/** Units of width below which a river is left plain: banks and water, nothing on it. */
const NARROW = 24;

const WATER_STRENGTH = 0.92;
/** Metres between the places a ripple may start along a river. */
const RIPPLE_STEP = 13;
/** Lateral place of a ripple as a fraction of the half width, and how likely one is there. */
const LANES: readonly { at: number; edge: boolean }[] = [
  { at: -0.78, edge: true },
  { at: -0.5, edge: true },
  { at: -0.25, edge: false },
  { at: 0, edge: false },
  { at: 0.25, edge: false },
  { at: 0.5, edge: true },
  { at: 0.78, edge: true },
];
const LANE_CHANCE = { edge: 0.58, mid: 0.3 };
/** The three waterlines: where between the banks, dash and gap in metres, alpha. */
const WATERLINES: readonly { at: number; dash: readonly [number, number]; alpha: number }[] = [
  { at: 0.25, dash: [22, 4], alpha: 0.6 },
  { at: 0.5, dash: [12, 7], alpha: 0.45 },
  { at: 0.75, dash: [6, 10], alpha: 0.3 },
];

/** The rings to fill: closed without the repeat, islands wound against the water round them. */
export function waterArea(body: WaterBody): Point[][] {
  return nestedWinding(body.area.map(openRing).filter((ring) => ring.length >= 3));
}

/** The wash of every water body: pigment pooled at its edge, and a knockout so no ground shows through. */
export function washWater(input: DrawInput): void {
  const { town, sheet, brush } = input;
  const rect = viewRect(sheet, 60);
  for (const body of town.water) {
    const rings = waterArea(body);
    if (!rings.some((ring) => touches(rect, ring))) continue;
    // Not smoothed: a ring clipped to the sheet has long straight edges, and cutting their corners would
    // show paper in the corners of a sea.
    const shape = shapeOf(rings.map((ring) => sheet.ring(ring, 0)), true);
    // Where another river covers its shore, the pigment does not pool: the two waters are one.
    const shores = body.kind === "river" ? shoresOf(rings, town.bounds) : [];
    const open = uncovered(shores, coveredBy(town.water, body));
    const mouth = open.reduce((n, line) => n + line.length, 0) < shores.reduce((n, line) => n + line.length, 0);
    brush.wash(shape, {
      ...(mouth && { rimAlong: shapeOf(open.map((line) => sheet.ring(line, 0)), false) }),
      id: `water:${body.id}`,
      pigment: "water",
      strength: WATER_STRENGTH,
      rim: true,
      knockout: true,
      key: keyAt(0, 0, stage(body.id)),
    });
  }
}

/** Metres within which a point counts as lying on the sheet's edge, where water was clipped. */
const CLIP_SLACK = 0.25;
/** Metres to the side of a shore at which to look for the water. */
const PROBE = 1.5;

function onClip([ax, ay]: Point, [bx, by]: Point, bounds: Rect): boolean {
  const near = (a: number, b: number, edge: number) => Math.abs(a - edge) < CLIP_SLACK && Math.abs(b - edge) < CLIP_SLACK;
  return near(ax, bx, bounds.x0) || near(ax, bx, bounds.x1) || near(ay, by, bounds.y0) || near(ay, by, bounds.y1);
}

/** The outline of the rings as open lines, leaving out where the sheet's edge cut them. */
function shoresOf(rings: readonly Point[][], bounds: Rect): Point[][] {
  return rings.flatMap((ring) => {
    const n = ring.length;
    const cut = ring.findIndex((point, i) => onClip(point, ring[(i + 1) % n], bounds));
    if (cut < 0) return [[...ring, ring[0]]];
    const lines: Point[][] = [];
    let run: Point[] = [];
    for (let step = 1; step <= n; step++) {
      const i = (cut + step) % n;
      const next = ring[(i + 1) % n];
      if (onClip(ring[i], next, bounds)) {
        if (run.length > 1) lines.push(run);
        run = [];
      } else {
        if (run.length === 0) run.push(ring[i]);
        run.push(next);
      }
    }
    if (run.length > 1) lines.push(run);
    return lines;
  });
}

/** The shore lines a body is inked along. */
function shoreLines({ town }: DrawInput, body: WaterBody, area: readonly Point[][]): Point[][] {
  return body.kind === "river" ? uncovered(shoresOf(area, town.bounds), coveredBy(town.water, body)) : body.banks;
}

interface Piece {
  weight: Weight;
  points: Point[];
}

/**
 * A shore cut into stretches by how it faces the light. `outward` turns the way the line runs into the way the
 * land lies. Heavy on the shadow side (south east), fine on the lit side, medium where it turns.
 */
function gradedPieces(points: readonly Point[], outward: (ux: number, uy: number) => [number, number]): Piece[] {
  const n = points.length - 1;
  if (n < 1) return [];
  const raw: number[] = [];
  for (let i = 0; i < n; i++) {
    const dx = points[i + 1][0] - points[i][0];
    const dy = points[i + 1][1] - points[i][1];
    const length = Math.sqrt(dx * dx + dy * dy) || 1;
    const [ox, oy] = outward(dx / length, dy / length);
    raw.push((ox + oy) * Math.SQRT1_2);
  }
  const weights = raw.map((_, i): Weight => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) {
      sum += raw[j];
      count++;
    }
    const light = sum / count;
    return light > 0.3 ? 3 : light > -0.3 ? 2 : 1;
  });
  const pieces: Piece[] = [];
  let open: Piece | null = null;
  for (let i = 0; i < n; i++) {
    if (open && open.weight === weights[i]) {
      open.points.push(points[i + 1]);
    } else {
      open = { weight: weights[i], points: [points[i], points[i + 1]] };
      pieces.push(open);
    }
  }
  return pieces;
}

/**
 * Which side of the shore is land: looked for once, beside its middle, as a shore keeps one side. Looked for
 * from the unsmoothed shore, which lies on the water's outline; the smoothed line cuts into the water at bends.
 */
function landSide(line: readonly Point[], area: readonly Point[][]): (ux: number, uy: number) => [number, number] {
  const i = Math.max(0, Math.floor(line.length / 2) - 1);
  const [ax, ay] = line[i];
  const [bx, by] = line[i + 1];
  const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) || 1;
  const left: Point = [(ax + bx) / 2 + ((by - ay) / length) * PROBE, (ay + by) / 2 - ((bx - ax) / length) * PROBE];
  const sign = insideRings(area, left) ? -1 : 1;
  return (ux, uy) => [uy * sign, -ux * sign];
}

/** Units per metre under which a sheet is a city's, and a river's banks are drawn a pen heavier to be found. */
const CITY_SCALE = 1.25;
const HEAVIER: Record<Weight, Weight> = { 0: 1, 1: 2, 2: 3, 3: 3 };

/**
 * A river's shores are the outline of its water (its banks cross themselves in a tight bend); a lake's or the
 * sea's are its own, which leave out where a river runs in.
 */
function bankLines(input: DrawInput, body: WaterBody): void {
  const { sheet, hand, pen, mood } = input;
  const rect = viewRect(sheet, 30);
  const area = waterArea(body);
  const lines = shoreLines(input, body, area);
  lines.forEach((bank, index) => {
    if (bank.length < 2 || !touches(rect, bank)) return;
    const line = chaikin(bank, 2);
    for (const piece of gradedPieces(line, landSide(bank, area))) {
      if (!touches(rect, piece.points)) continue;
      const [x, y] = piece.points[0];
      pen.line(sheet.ring(piece.points, hand.wobble), false, {
        id: `bank:${body.id}:${index}:${quantise(x)}_${quantise(y)}`,
        weight: body.kind === "river" && sheet.k < CITY_SCALE ? HEAVIER[piece.weight] : piece.weight,
        breaks: piece.weight === 1 && sheet.k >= CITY_SCALE,
        ...(mood.bankInk && { rgb: mood.bankInk }),
        key: keyAt(x, y, piece.weight),
      });
    }
  });
}

/** Metres of ice margin on a lake or sea, where the water lies still. */
const STILL_MARGIN = 5;
/** Units a margin is least drawn at, in the metre scale of a city sheet, and the least of a lake's above a river's. */
const LEAST_MARGIN = { river: 3.2, still: 5.5 };
/** A river's margin in metres: a little, and more the wider (so the slower) it runs, to a most. */
const RIVER_MARGIN = { base: 1.4, perMetre: 0.12, most: 6 };
/** Metres between the hatch ticks across a margin, where the paint lays no colour of its own to show it. */
const FROST_TICK = 7;

/** Units of frozen margin along a body's banks: wider on a lake than on a narrow, quick river, and never too fine to see. */
function marginOf(body: WaterBody, sheet: Sheet): number {
  const half = body.course?.halfWidth;
  if (!half || !half.length) return Math.max(sheet.len(STILL_MARGIN), LEAST_MARGIN.still);
  const width = (2 * half.reduce((sum, w) => sum + w, 0)) / half.length;
  return Math.max(sheet.len(Math.min(RIVER_MARGIN.most, RIVER_MARGIN.base + RIVER_MARGIN.perMetre * width)), LEAST_MARGIN.river);
}

/**
 * Winter on open water: the banks freeze first, a pale margin inside the water's edge (two passes, the outer
 * faint, so it thins into the open water) and a few short ticks across it, which carry it on a sheet whose paint
 * lays no colour. Water that is already ice or lava, and every other season, has none.
 */
function frozenBanks(input: DrawInput, body: WaterBody, sink: OpSink): void {
  const { sheet, pen, mood } = input;
  if (mood.mood.season !== "winter" || mood.mood.water !== "water") return;
  const rect = viewRect(sheet, 30);
  const area = waterArea(body);
  if (!area.some((ring) => touches(rect, ring))) return;
  const clip = shapeOf(area.map((ring) => sheet.ring(ring, 0)), true);
  const margin = marginOf(body, sheet);
  const lines = shoreLines(input, body, area);
  lines.forEach((bank, index) => {
    if (bank.length < 2 || !touches(rect, bank)) return;
    const path = sheet.ring(chaikin(bank, 2), 0);
    const shape = shapeOf([path], false);
    // The strokes lie centred on the bank; the clip leaves what falls on the water.
    for (const [share, alpha] of [[1, 0.5], [0.6, 0.75]] as const) {
      sink.push("ink", { t: "stroke", shape, clip, rgb: mood.frost, alpha, width: 2 * margin * share, cap: "round", join: "round" });
    }
    const inward = landSide(bank, area);
    const length = pathLength(path);
    const step = Math.max(3, sheet.len(FROST_TICK));
    for (let d = step / 2; d < length; d += step) {
      const at = pointAlong(path, d);
      const [ox, oy] = inward(at.ux, at.uy);
      if (rand01(sheet.seed, FROST, quantise(at.x), quantise(at.y), index) > 0.65) continue;
      const reach = margin * (0.45 + 0.4 * rand01(sheet.seed, FROST, quantise(at.x), quantise(at.y), 99));
      pen.tick(at.x, at.y, at.x - ox * reach, at.y - oy * reach, {
        id: `frost:${body.id}:${index}:${quantise(at.x)}_${quantise(at.y)}`,
        weight: 0,
        rgb: mood.waterInk,
        alpha: 0.65,
        key: keyAt(at.x, at.y, 3),
      });
    }
  });
}

/**
 * Frost's banks: a dust of rime along the shore (winter on top of frost: a wide drift of snow), laid under the bank
 * line. The ice itself is `iceSheet`'s; this is the land's edge.
 */
function dustedBanks(input: DrawInput, body: WaterBody, sink: OpSink, freeze: Freeze): void {
  const { sheet, mood } = input;
  const rect = viewRect(sheet, 30);
  const area = waterArea(body);
  const margin = marginOf(body, sheet);
  const lines = shoreLines(input, body, area);
  for (const bank of lines) {
    if (bank.length < 2 || !touches(rect, bank)) continue;
    const shape = shapeOf([sheet.ring(chaikin(bank, 2), 0)], false);
    const [share, alpha, rgb] = freeze.winter ? [1.7, 0.85, mood.snowTone] : [0.9, 0.6, mood.frost];
    sink.push("ink", { t: "stroke", shape, rgb, alpha, width: 2 * margin * share, cap: "round", join: "round" });
  }
}

function waterlines(input: DrawInput, body: WaterBody): void {
  const { sheet, hand, pen, mood } = input;
  const { water } = mood.mood;
  const [a, b] = body.banks;
  // The banks are laid point for point with the course, so a line between them runs parallel to both.
  if (!a || !b || a.length !== b.length) return;
  // Between banks this close, dashes turn the water grey.
  const half = body.course?.halfWidth;
  if (half && sheet.len((2 * half.reduce((sum, w) => sum + w, 0)) / half.length) < NARROW) return;
  const rect = viewRect(sheet, 30);
  const covered = coveredBy(input.town.water, body, "marks");
  WATERLINES.forEach(({ at, dash, alpha }, index) => {
    // A frozen river keeps its middle line only; the others are the water moving.
    if (water === "ice" && index !== 1) return;
    const between = a.map(([x, y], i): Point => [lerp(x, b[i][0], at), lerp(y, b[i][1], at)]);
    uncovered([chaikin(between, 2)], covered).forEach((line, piece) => {
      if (!touches(rect, line)) return;
      pen.line(sheet.ring(line, hand.wobble), false, {
        id: `waterline:${body.id}:${index}${piece > 0 ? `:${piece}` : ""}`,
        weight: 0,
        rgb: mood.waterInk,
        // On lava these are the crust, dark and heavy.
        alpha: water === "lava" ? Math.min(1, alpha + 0.3) : alpha,
        dash: dash.map((metres) => Math.max(1.5, sheet.len(metres))),
        key: keyAt(line[0][0], line[0][1], index),
      });
    });
  });
}

function ripples(input: DrawInput, body: WaterBody): void {
  const { sheet, pen, mood } = input;
  const { water } = mood.mood;
  // Ice is stiller; lava's are a few bright flecks.
  const stirred = water === "ice" ? 0.3 : 1;
  const course = body.course;
  if (!course || course.points.length < 2) return;
  const lengths = arcLengths(course.points);
  const total = lengths[lengths.length - 1];
  const count = Math.max(1, Math.floor(total / RIPPLE_STEP));
  const covered = coveredBy(input.town.water, body, "marks");
  let segment = 0;
  for (let s = 0; s < count; s++) {
    const at = (total * (s + 0.5)) / count;
    while (segment < course.points.length - 2 && lengths[segment + 1] < at) segment++;
    const [ax, ay] = course.points[segment];
    const [bx, by] = course.points[segment + 1];
    const span = lengths[segment + 1] - lengths[segment] || 1;
    const f = (at - lengths[segment]) / span;
    const cx = lerp(ax, bx, f);
    const cy = lerp(ay, by, f);
    if (!sheet.visible(cx, cy, 30)) continue;
    const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) || 1;
    const ux = (bx - ax) / length;
    const uy = (by - ay) / length;
    const half = lerp(course.halfWidth[segment], course.halfWidth[segment + 1] ?? course.halfWidth[segment], f);
    // Between banks this close, ripples and bank lines twist into one rope.
    if (sheet.len(2 * half) < NARROW) continue;
    const qx = quantise(cx);
    const qy = quantise(cy);
    LANES.forEach((lane, index) => {
      const roll = (extra: number) => rand01(sheet.seed, RIPPLE, qx, qy, index * 5 + extra);
      if (roll(0) >= (lane.edge ? LANE_CHANCE.edge : LANE_CHANCE.mid) * stirred) return;
      const lateral = lane.at * half * (0.9 + 0.2 * roll(1));
      const slide = (roll(2) - 0.5) * RIPPLE_STEP * 0.8;
      const mx = cx - uy * lateral + ux * slide;
      const my = cy + ux * lateral + uy * slide;
      const wavelength = (3.2 + 3.8 * roll(3)) * (0.75 + 0.5 * sheet.closeness);
      const sway = 1.1 + 0.5 * roll(4);
      const px = sheet.x(mx);
      const py = sheet.y(my);
      if (covered([mx, my])) return;
      const points: number[] = [];
      for (let j = -2; j <= 2; j++) {
        const bend = j % 2 === 0 ? 0 : j < 0 ? sway : -sway;
        points.push(px + ux * (j / 2) * wavelength - uy * bend, py + uy * (j / 2) * wavelength + ux * bend);
      }
      pen.line(points, false, {
        id: `ripple:${lane.edge ? "edge" : "mid"}:${qx}_${qy}_${index}`,
        weight: 0,
        rgb: water === "lava" ? [255, 200, 104] : mood.waterInk,
        alpha: water === "lava" ? 0.85 : 0.62,
        key: keyAt(mx, my, index),
      });
    });
  }
}

/** Metres between the places a crack or a fleck may start, and the least that many to a view. */
const MARK_CELL = 14;
/** Ice cracks start on a wider lattice: fewer, longer and bolder. */
const CRACK_CELL = 22;
/** Metres of one jointed stretch of an ice crack. */
const CRACK_STEP = 10;
const MARK_MOST = 64;

/**
 * What a frozen or burning water carries over all of its face, lakes and rivers alike: cracks in ice, dark crust
 * flecks and bright cooling ones on lava. Placed on a lattice of the map by position, so a pan keeps them.
 */
function surface(input: DrawInput, body: WaterBody, sink: OpSink, freeze: Freeze | null): void {
  const { sheet, pen, mood } = input;
  const water = freeze ? "ice" : mood.mood.water;
  if (water === "water") return;
  const rect = viewRect(sheet, 10);
  const area = waterArea(body);
  const rings = area.filter((ring) => touches(rect, ring));
  if (!rings.length) return;
  let cell = water === "ice" ? CRACK_CELL : MARK_CELL;
  while (((rect.x1 - rect.x0) / cell) * ((rect.y1 - rect.y0) / cell) > MARK_MOST * MARK_MOST) cell *= 2;
  const bodyKey = stage(body.id);
  const flecks: number[] = [];
  const bright: number[] = [];
  for (let iy = Math.floor(rect.y0 / cell); iy * cell < rect.y1; iy++) {
    for (let ix = Math.floor(rect.x0 / cell); ix * cell < rect.x1; ix++) {
      const roll = (extra: number) => rand01(sheet.seed, water === "ice" ? CRACK : FLECK, ix, iy, extra);
      if (roll(0) > (freeze ? freeze.cracks : water === "ice" ? 0.5 : 0.55)) continue;
      const mx = (ix + roll(1)) * cell;
      const my = (iy + roll(2)) * cell;
      if (!insideRings(rings, [mx, my])) continue;
      if (water === "lava") {
        const x = sheet.x(mx);
        const y = sheet.y(my);
        (roll(3) < 0.5 ? flecks : bright).push(x, y, sheet.len(0.5 + 0.9 * roll(4)) + 0.5);
        continue;
      }
      // A crack: four jointed strokes of ten metres or more, stopping where they would leave the water, and a branch
      // off each of the first two joints. Fewer than there were and each one bold, so it reads at the sheet's size.
      const length = CRACK_STEP * (1 + 0.6 * roll(4));
      const crack = (from: Point, angle: number, steps: number, key: number): Point[] => {
        const joints: Point[] = [from];
        const points: number[] = [sheet.x(from[0]), sheet.y(from[1])];
        let [ux, uy] = direction(angle);
        let [cx, cy] = from;
        for (let step = 0; step < steps; step++) {
          const [bc, bs] = direction((rand01(sheet.seed, CRACK, ix, iy, 8 + step + key) - 0.5) * 1.3);
          [ux, uy] = [ux * bc - uy * bs, ux * bs + uy * bc];
          // Where the water ends the stretch is cut short, down to a quarter of itself, before the crack stops.
          let reach = length;
          while (reach > length / 4 && !insideRings(rings, [cx + ux * reach, cy + uy * reach])) reach /= 2;
          const next: Point = [cx + ux * reach, cy + uy * reach];
          if (!insideRings(rings, next)) break;
          [cx, cy] = next;
          joints.push(next);
          points.push(sheet.x(cx), sheet.y(cy));
        }
        if (points.length < 4) return joints;
        pen.line(points, false, { id: `crack:${body.id}:${ix}_${iy}:${key}`, weight: freeze?.crackWeight ?? 1, rgb: mood.crack, alpha: 1, key: keyAt(mx, my, bodyKey + key) });
        return joints;
      };
      const angle = roll(3) * 6.2832;
      const joints = crack([mx, my], angle, 4, 0);
      [1, 2].forEach((joint, i) => {
        const at = joints[joint];
        if (at) crack(at, angle + (roll(5 + i) < 0.5 ? 1 : -1) * (0.7 + 0.5 * roll(7 + i)), 2, 20 + 20 * i);
      });
    }
  }
  if (flecks.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(flecks), rgb: [92, 24, 12], alpha: 0.55 });
  if (bright.length) sink.push("ink", { t: "discs", xyr: Float32Array.from(bright), rgb: [255, 206, 112], alpha: 0.8 });
}

/** Bank lines and the marks on the water; the pen is flushed to the ink layer at the end. */
/** Metres between the clumps of reed along a lake's edge, and the share of places that have one. */
const REED_STEP = 14;
const REED_CHANCE = 0.6;
/** Units: the height of a reed. */
const REED = 4.5;

/**
 * The reeds of a lake the land hands the town, which is what tells it from the sea. None where the town has built
 * on the water, or in the snows.
 */
function reeds(input: DrawInput, body: WaterBody): void {
  const { town, sheet, pen, mood } = input;
  if (body.kind !== "lake" || body.source !== "site" || freezeOf(input)) return;
  const built = town.landmarks.map(({ at, radius }) => ({ at, reach: radius + 20 }));
  for (const bank of body.banks) {
    for (let i = 1; i < bank.length; i++) {
      const [ax, ay] = bank[i - 1];
      const [bx, by] = bank[i];
      const count = Math.round(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) / REED_STEP);
      for (let k = 0; k < count; k++) {
        const x = ax + ((bx - ax) * (k + 0.5)) / count;
        const y = ay + ((by - ay) * (k + 0.5)) / count;
        if (!sheet.visible(x, y, 20) || rand01(sheet.seed, REEDS, quantise(x), quantise(y)) >= REED_CHANCE) continue;
        if (built.some(({ at, reach }) => (at[0] - x) * (at[0] - x) + (at[1] - y) * (at[1] - y) < reach * reach)) continue;
        const [px, py] = [sheet.x(x), sheet.y(y)];
        for (const [j, lean] of [-2, 0, 2].entries()) {
          pen.tick(px + lean * 0.8, py + 1, px + lean * 1.8, py - REED + Math.abs(lean), {
            id: `reed:${quantise(x)}_${quantise(y)}:${j}`,
            weight: 0,
            rgb: mood.waterInk,
            key: keyAt(x, y, 60 + j),
          });
        }
      }
    }
  }
}

export function inkWater(input: DrawInput, sink: OpSink): void {
  const { town, hand, pen } = input;
  const draft = isDraft(input);
  for (const body of town.water) {
    const freeze = freezeOf(input);
    if (freeze) {
      const area = waterArea(body);
      if (area.some((ring) => touches(viewRect(input.sheet, 30), ring))) {
        iceSheet(input, body, sink, freeze, area);
        dustedBanks(input, body, sink, freeze);
      }
    } else frozenBanks(input, body, sink);
    bankLines(input, body);
    reeds(input, body);
    surface(input, body, sink, freeze);
    // A frozen river does not flow: no waterlines, no ripples.
    if (freeze) continue;
    if (body.kind !== "river" || !body.course) continue;
    if (hand.water === "waterlines") waterlines(input, body);
    else if (!draft) ripples(input, body);
  }
  pen.flush(sink, "ink");
}
