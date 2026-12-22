/*
 * What frost looks like (#1456 story 16, "the fall is something I need literally, as in Icewind Dale: the population
 * is dying from frost"). Where the plain decline lays scrub and green rubble on what has fallen, a frost decline lays
 * snow and ice: emptied houses and fields are buried, a patched roof carries a heavy cap, scrub is a drift, a tree is
 * a frosted fir, a road that has faded is drifted over. The pale is the mood's own `snow` pigment, so it is blue-white
 * by night and warm at dusk, and a contour in a blue-grey shade keeps it readable on parchment in every paint. Which
 * things fall is `decline.ts`'s answer (`fallsAt`, weighted by reach); this file only draws. A winter lies deeper.
 * Nothing here is called unless `frostOf(input)`: the plain decline and `none` never reach it.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { frameOf, type HouseSpec, type Kit } from "@/mapwright/lib/ink/standingFrame";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { mix } from "@/mapwright/lib/ink/palette";
import type { Brush, DrawInput, OpSink, Pen, Rgb } from "@/mapwright/lib/ink/types";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import { direction } from "@/mapwright/lib/trig";
import { lerp } from "@/mapwright/lib/town/params";
import type { DeclineCause } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";

const SNOW = stage("ink.frost.snow");

/** How much deeper a winter's snow lies on a frost-struck town than a summer's frost does: more drifts, heavier. */
const WINTER_DEPTH = 1.7;

/** Whether the decline's cause is frost: false for the plain decline. */
export const frostOf = (ctx: { cause?: DeclineCause }): boolean => ctx.cause === "frost";

/** The snow's own colour in this mood: white by day, blue-white at night. */
export const snowOf = (mood: MoodSpec): Rgb => mood.pigment("snow");

/** The cold blue-grey that edges a drift and shades its lee; dark enough to read on pale paper, and on dark paper too. */
export const shadeOf = (mood: MoodSpec): Rgb => mix(snowOf(mood), mood.mood.light === "night" ? [30, 40, 72] : [62, 86, 128], 0.58);

/** 1 in a frost that is not in winter; more in winter, which already has the ground under snow and so lies deeper. */
export const depthOf = (mood: MoodSpec): number => (mood.mood.season === "winter" ? WINTER_DEPTH : 1);

const flat = (points: readonly Point[]): number[] => points.flatMap(([x, y]) => [x, y]);

/** A drift's outline: an ellipse with a wavering rim, in sheet units. */
export function blobPath(seed: number, key: number, cx: number, cy: number, rx: number, ry: number, steps = 9): number[] {
  const out: number[] = [];
  for (let i = 0; i < steps; i++) {
    const [dx, dy] = direction((2 * Math.PI * i) / steps);
    const wobble = 0.78 + 0.4 * rand01(seed, SNOW, key, i);
    out.push(cx + dx * rx * wobble, cy + dy * ry * wobble);
  }
  return out;
}

/** A ring's points pulled toward its middle by `scale`: the snow lies inside the wall, not over it. */
function shrunk(path: readonly number[], scale: number): number[] {
  let cx = 0;
  let cy = 0;
  const n = path.length / 2;
  for (let i = 0; i < path.length; i += 2) {
    cx += path[i];
    cy += path[i + 1];
  }
  cx /= n;
  cy /= n;
  return path.map((v, i) => (i % 2 === 0 ? cx + (v - cx) * scale : cy + (v - cy) * scale));
}

/** A drift in the pen's own marks and the brush's snow: three overlapping mounds, a lee line under each. Sheet units. */
export function driftAt(pen: Pen, brush: Brush, seed: number, mood: MoodSpec, cx: number, cy: number, r: number, key: number): void {
  const shade = shadeOf(mood);
  const lobes = depthOf(mood) > 1 ? 4 : 3;
  for (let i = 0; i < lobes; i++) {
    const ox = (rand01(seed, SNOW, key, 20 + i) - 0.5) * 1.5 * r;
    const oy = (rand01(seed, SNOW, key, 30 + i) - 0.5) * 0.7 * r;
    const rx = r * (0.5 + 0.35 * rand01(seed, SNOW, key, 40 + i));
    const blob = blobPath(seed, key + i, cx + ox, cy + oy, rx, rx * 0.55);
    brush.wash(shapeOf([blob], true), { id: "frost-drift", pigment: "snow", strength: 0.95, key: key + i });
    pen.line(blob, true, { id: "frost-drift", weight: 0, alpha: 0.5, rgb: shade, key: key + i });
    pen.tick(cx + ox - rx * 0.6, cy + oy + rx * 0.42, cx + ox + rx * 0.7, cy + oy + rx * 0.4, { id: "frost-lee", weight: 0, alpha: 0.55, rgb: shade, key: key + 60 + i });
  }
}

/** Drifts as discs in the ink layer: the hummocks of scrub's place, tufts along a drifted road. Each triple is x, y, r. */
export function driftDiscs(input: Pick<DrawInput, "sheet" | "mood">, sink: OpSink, xyr: readonly number[], alpha = 0.95): void {
  const { sheet, mood } = input;
  if (!xyr.length) return;
  const out = [...xyr];
  if (depthOf(mood) > 1) {
    // Winter: a second, smaller hummock beside every one.
    for (let i = 0; i + 2 < xyr.length; i += 3) out.push(xyr[i] + xyr[i + 2] * 0.9, xyr[i + 1] + xyr[i + 2] * 0.25, xyr[i + 2] * 0.7);
  }
  sink.push("ink", {
    t: "discs",
    xyr: Float32Array.from(out),
    rgb: snowOf(mood),
    alpha,
    outline: { rgb: shadeOf(mood), alpha: 0.55, width: sheet.weight(0) },
  });
}

/** Stones of a fallen wall, buried: pale mounds with a blue-grey rim, larger than the plain rubble. */
export function frostRubbleOps(input: DrawInput, sink: OpSink, at: readonly Point[], reach: number): void {
  const { sheet, mood } = input;
  const discs: number[] = [];
  for (const [x, y] of at) {
    if (!sheet.visible(x, y, 10)) continue;
    for (let i = 0; i < 5; i++) {
      const roll = (extra: number) => rand01(sheet.seed, SNOW, Math.round(x), Math.round(y), i * 4 + extra);
      const [dx, dy] = direction(roll(0) * 2 * Math.PI);
      const away = (0.1 + 0.6 * roll(1)) * reach;
      discs.push(sheet.x(x + dx * away), sheet.y(y + dy * away), Math.max(1.3, sheet.len(1.3 + 1.1 * roll(2))) * depthOf(mood));
    }
  }
  driftDiscs(input, sink, discs);
}

/** A tree of a frost-struck place: a fir under snow. Plan (disc, cloud) from above, the monk's from the side. */
export function frostTree(pen: Pen, brush: Brush, x: number, y: number, r: number, style: "disc" | "cloud" | "standing", key: number, mood: MoodSpec): void {
  const ink = mood.greenInk;
  const shade = shadeOf(mood);
  if (style !== "standing") {
    // From above: a dark star of boughs under a round of snow.
    const spikes = r > 3 ? 7 : 5;
    for (let i = 0; i < spikes; i++) {
      const [dx, dy] = direction((2 * Math.PI * (i + 0.5 * rand01(0, SNOW, key, i))) / spikes);
      pen.tick(x, y, x + dx * r, y + dy * r, { id: "frost-fir", weight: 0, rgb: ink, alpha: 0.85, key: key + i });
    }
    brush.wash(shapeOf([blobPath(0, key, x - r * 0.05, y - r * 0.1, r * 0.55, r * 0.5, 7)], true), { id: "frost-fir", pigment: "snow", strength: 0.9, key });
    return;
  }
  // From the side: trunk and three tiers, each with its snow on the upper slope.
  pen.tick(x, y + r * 0.9, x + r * 0.05, y + r * 1.5, { id: "frost-fir", weight: r > 3.2 ? 2 : 1, rgb: ink, key: key ^ 1 });
  for (let tier = 0; tier < 3; tier++) {
    const top = y - r * (1.45 - 0.5 * tier);
    const base = y + r * (0.15 + 0.35 * tier) - r * 0.2;
    const half = r * (0.5 + 0.28 * tier);
    const body = [x, top, x + half, base, x - half, base];
    brush.wash(shapeOf([body], true), { id: "frost-fir", pigment: "green", strength: 0.55, key: key + tier });
    pen.line(body, true, { id: "frost-fir", weight: 0, rgb: ink, alpha: 0.8, key: key + tier });
    const cap = [x, top, x + half * 0.62, lerp(top, base, 0.58), x + half * 0.1, lerp(top, base, 0.5), x - half * 0.3, lerp(top, base, 0.62), x - half * 0.62, lerp(top, base, 0.58)];
    brush.wash(shapeOf([cap], true), { id: "frost-fir", pigment: "snow", strength: 0.95, key: key + 10 + tier });
    pen.line(cap, true, { id: "frost-lee", weight: 0, rgb: shade, alpha: 0.4, key: key + 10 + tier });
  }
}

/** The shell of a plan house, buried: the wall capped with snow, the room a drift. `path` is the outline in sheet units. */
export function frostShellPlan(input: DrawInput, brushWash: (path: number[], pigment: "snow", strength: number) => void, path: number[], key: number, long: number, skip?: readonly boolean[]): void {
  const { pen, mood } = input;
  const snow = snowOf(mood);
  const shade = shadeOf(mood);
  // The wall's top is white: a thin pale line over the dark one, running with its gaps.
  pen.edges(path, true, { id: "frost-cap", weight: 0, rgb: snow, alpha: 0.92, breaks: true, key: key + 3 }, skip);
  if (long < 5) return brushWash(shrunk(path, 0.9), "snow", 0.9);
  const room = shrunk(path, 0.84);
  brushWash(room, "snow", 1);
  pen.line(shrunk(path, 0.66), true, { id: "frost-drift", weight: 0, alpha: 0.5, rgb: shade, key: key + 4 });
  const n = Math.round((long >= 8 ? 3 : 2) * depthOf(mood));
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < path.length; i += 2) {
    cx += path[i];
    cy += path[i + 1];
  }
  cx /= path.length / 2;
  cy /= path.length / 2;
  for (let i = 0; i < n; i++) {
    const px = cx + (rand01(input.sheet.seed, SNOW, key, 50 + i) - 0.5) * long * 0.5;
    const py = cy + (rand01(input.sheet.seed, SNOW, key, 60 + i) - 0.5) * long * 0.3;
    const run = 0.35 * long * (0.6 + 0.5 * rand01(input.sheet.seed, SNOW, key, 70 + i));
    pen.tick(px - run / 2, py + run * 0.1, px + run / 2, py, { id: "frost-lee", weight: 0, alpha: 0.6, rgb: shade, key: key + 80 + i });
  }
}

/** A mended plan roof under a heavy cap of snow: most of the slope, edged and shaded. `ring` is in sheet units. */
export function frostCapPlan(input: DrawInput, brushWash: (path: number[], pigment: "snow", strength: number) => void, ring: readonly number[], key: number): void {
  const { pen, mood } = input;
  const cap = shrunk(ring, 0.8);
  brushWash(cap, "snow", 1);
  pen.edges(cap, true, { id: "frost-cap", weight: 0, rgb: shadeOf(mood), alpha: 0.5, key: key + 2 });
  pen.tick(cap[0], cap[1], cap[4], cap[5], { id: "frost-lee", weight: 0, rgb: shadeOf(mood), alpha: 0.45, key: key + 3 });
}

/**
 * The shell of a house in elevation, buried: a thick cap of snow along the broken top of every wall, a drift banked
 * against the foot and filling the room, higher in winter. `tops` are the walls' broken tops, as the shell drew them.
 */
export function frostShellElevation(kit: Kit, spec: HouseSpec, tops: readonly (readonly Point[])[]): void {
  const { pen, brush, mood, seed } = kit;
  const frame = frameOf(spec);
  const { key, size } = spec;
  const shade = shadeOf(mood);
  const deep = depthOf(mood);
  const thick = size >= 22 ? 2 : 1;
  // The cap: a white band laid on the broken top, with a blue-grey lee line under it.
  for (const [i, top] of tops.entries()) {
    const lip = size * 0.035;
    const cap = [...top.map(([x, y]): Point => [x, y - lip * 0.3]), ...top.map(([x, y]): Point => [x, y + lip]).reverse()];
    brush.wash(shapeOf([flat(cap)], true), { id: "frost-cap", pigment: "snow", strength: 1, key: key + 120 + i });
    pen.line(flat(top.map(([x, y]): Point => [x, y + lip])), false, { id: "frost-lee", weight: 0, rgb: shade, alpha: 0.5, key: key + 124 + i });
    pen.edges(flat(top), false, { id: "frost-cap", weight: thick as 1 | 2, rgb: snowOf(mood), alpha: 0.95, key: key + 128 + i });
  }
  // The drift: a bumpy rise across the front, deep enough to fill the room, deeper still in winter.
  const rise = frame.wh * (0.78 + 0.25 * (deep - 1));
  const mound: Point[] = [];
  const steps = 9;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const ends = 1 - (2 * f - 1) * (2 * f - 1) * 0.55;
    mound.push(frame.at(lerp(-frame.fw * 0.78, frame.fw * 0.78, f), -rise * ends * (0.55 + 0.45 * rand01(seed, SNOW, key, 100 + i))));
  }
  const foot = [frame.at(frame.fw * 0.78, frame.wh * 0.06), frame.at(-frame.fw * 0.78, frame.wh * 0.06)];
  brush.wash(shapeOf([flat([...mound, ...foot])], true), { id: "frost-drift", pigment: "snow", strength: 1, key });
  pen.line(flat(mound), false, { id: "frost-drift", weight: 0, alpha: 0.65, rgb: shade, key: key + 90 });
  for (let i = 0; i < 2 + Math.round(deep); i++) {
    const f = 0.15 + 0.7 * rand01(seed, SNOW, key, 140 + i);
    pen.tick(...frame.at(frame.fw * (f - 0.55), -rise * 0.25 * (i % 2)), ...frame.at(frame.fw * (f - 0.2), -rise * 0.25 * (i % 2) + frame.wh * 0.03), { id: "frost-lee", weight: 0, alpha: 0.5, rgb: shade, key: key + 150 + i });
  }
}

/** A mended roof in elevation under a heavy cap of snow: the upper slope white, a lip hanging over the eave. */
export function frostCapElevation(kit: Kit, spec: HouseSpec, roof: readonly Point[]): void {
  const { pen, brush, mood } = kit;
  const at = (a: Point, b: Point, f: number): Point => [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
  const onRoof = (u: number, v: number): Point => at(at(roof[0], roof[1], v), at(roof[3], roof[2], v), u);
  const cap = [onRoof(0, 0.02), onRoof(0, 0.98), onRoof(0.7, 0.98), onRoof(0.7, 0.02)];
  brush.wash(shapeOf([flat(cap)], true), { id: "frost-cap", pigment: "snow", strength: 1, key: spec.key });
  pen.line(flat([cap[3], cap[2]]), false, { id: "frost-lee", weight: 0, rgb: shadeOf(mood), alpha: 0.55, key: spec.key + 70 });
}
