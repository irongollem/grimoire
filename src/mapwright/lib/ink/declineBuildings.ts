/*
 * Fallen buildings (#1456, decision 12 "decline and ruins"), the drawing half for houses, landmarks, yards and lights.
 * Which building has fallen is `decline.ts`'s one answer (`falls` on the building's id), so a shell in the roofs is
 * a shell in its lights and its yard, in plan and in elevation. A fallen house is a roofless shell: its wall ring or
 * wall box with a broken top and gaps, the ground showing inside and a little rubble; in a waning town it is a roof
 * patched in another colour with its ridge gone. A fallen landmark keeps its parts (a temple stays a cross of nave
 * and transept) and loses roof, ridge and bits of wall. Every function here is called only for a decline other than
 * `none`, so the plain drawing is untouched, op for op.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { cultureHouse, cultureOwns } from "@/mapwright/lib/ink/cultureStanding";
import { frameOf, strokeOf, type HouseSpec, type Kit, type Standing } from "@/mapwright/lib/ink/standingFrame";
import { frostCapElevation, frostCapPlan, frostOf, frostShellElevation, frostShellPlan, driftAt } from "@/mapwright/lib/ink/declineFrost";
import { falls, fallsAt, GAP_HOLDS, hurtOf, type FallContext, type FallWhere, type Hurt, isIntact, RESISTANCE } from "@/mapwright/lib/ink/decline";
import { burntShellElevation, burntShellPlan, charInk, guttedElevation, scorchElevation } from "@/mapwright/lib/ink/declineFire";
import { floodedShellPlan, waterAtFoot } from "@/mapwright/lib/ink/declineFlood";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import type { Pen, PenStroke, Pigment, Weight } from "@/mapwright/lib/ink/types";
import { lerp, quantise } from "@/mapwright/lib/town/params";
import type { Decline } from "@/mapwright/public/ink";
import type { Building } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";
import { ringCentroid } from "@/mapwright/lib/town/geom";

const RUBBLE = stage("ink.decline.rubble");
const JAG = stage("ink.decline.jag");
const SCRUB = stage("ink.decline.scrub");

/** Whole, a roof patched in another colour, or a roofless shell. */
export type HouseState = "whole" | "patched" | "shell";

/** Whether the decline is the plain drawing; also true for a fixture that has none. */
export const plain = (decline: Decline | undefined): boolean => !decline || isIntact(decline);

/**
 * What has become of this house. A ruined or abandoned town's fallen houses are shells; a waning town's are patched,
 * and a few of those (the same `falls` asked once more, by another name) are shells already.
 */
export function houseState(decline: Decline | undefined, id: string, where?: FallWhere): HouseState {
  // Fire and flood first: a painted scar harms a town that has not declined at all.
  switch (where && hurtOf(where.harm, id, where.at)) {
    case "burned":
      return "shell";
    case "scorched":
      return "patched";
    case "drowned":
      // While the town is only waning, or has not declined, the house stands whole in the water.
      return decline === "ruined" || decline === "abandoned" ? "shell" : "whole";
    case "awash":
      return "whole";
  }
  if (!decline || isIntact(decline)) return "whole";
  const fell = (key: string) => (where ? fallsAt(decline, where, key, RESISTANCE.house, where.at[0], where.at[1]) : falls(decline, key, RESISTANCE.house));
  if (!fell(id)) return "whole";
  if (decline !== "waning") return "shell";
  return fell(`${id}:gone`) ? "shell" : "patched";
}

/** A house's `where`: the draw input's cause, core and harm at the footprint's centroid; undefined without either, so the plain path is untouched. */
export function houseWhere(ctx: FallContext, building: Building): FallWhere | undefined {
  if (!ctx.cause && !ctx.harm) return undefined;
  return { cause: ctx.cause, core: ctx.core, harm: ctx.harm, at: ringCentroid(building.parts[0].ring) };
}

/** What fire or flood has done to this house; undefined, and nothing worked out, where neither was asked. */
export function houseHurt(ctx: FallContext, building: Building): Hurt | undefined {
  if (!ctx.harm) return undefined;
  return hurtOf(ctx.harm, building.id, ringCentroid(building.parts[0].ring));
}

/**
 * Which edges of a ring have fallen out of the wall, by the id of the thing and the edge: some of them, never all, so
 * a shell is still a ring with gaps in it. Undefined when none is lost.
 */
export function gapSkips(decline: Decline, id: string, count: number, holds = GAP_HOLDS[decline]): boolean[] | undefined {
  const skip = Array.from({ length: count }, (_, i) => falls(decline, `${id}:gap${i}`, holds));
  if (skip.every(Boolean)) skip[0] = false;
  return skip.some(Boolean) ? skip : undefined;
}

/** A quarter of the ring's own size about its middle, moved toward its first corner: a patch laid on the roof. */
export function patchRing(ring: readonly Point[]): Point[] {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of ring) {
    cx += x;
    cy += y;
  }
  cx /= ring.length;
  cy /= ring.length;
  const [fx, fy] = ring[0];
  const mx = cx + (fx - cx) * 0.28;
  const my = cy + (fy - cy) * 0.28;
  return ring.map(([x, y]): Point => [mx + (x - cx) * 0.52, my + (y - cy) * 0.52]);
}

/** The pigment of a patch: a mossy green, or straw on a green roof: never the colour of the roof it mends. */
export const patchPigment = (roof: Pigment): Pigment => (roof === "green" ? "straw" : "green");

/** Short strokes of fallen stone inside a ring: more on a big shell, none on a speck. */
export function rubbleIn(pen: Pen, seed: Seed, ring: readonly Point[], x: (m: number) => number, y: (m: number) => number, count: number, key: number): void {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [mx, my] of ring) {
    x0 = Math.min(x0, mx);
    x1 = Math.max(x1, mx);
    y0 = Math.min(y0, my);
    y1 = Math.max(y1, my);
  }
  const [qx, qy] = [quantise((x0 + x1) / 2), quantise((y0 + y1) / 2)];
  for (let i = 0; i < count; i++) {
    const px = x(lerp(x0, x1, 0.2 + 0.6 * rand01(seed, RUBBLE, qx, qy, 2 * i)));
    const py = y(lerp(y0, y1, 0.2 + 0.6 * rand01(seed, RUBBLE, qx, qy, 2 * i + 1)));
    const run = 0.7 + 0.8 * rand01(seed, RUBBLE, qx, qy, 40 + i);
    pen.tick(px - run / 2, py, px + run / 2, py - 0.3 * run, { id: "rubble", weight: 0, alpha: 0.7, key: key + 90 + i });
  }
}

/** A few dry marks where a garden was: scrub, in the plain ink. `r` is sheet units. */
export function scrubAt(pen: Pen, seed: Seed, cx: number, cy: number, r: number, key: number): void {
  for (let i = 0; i < 5; i++) {
    const ax = cx + (rand01(seed, SCRUB, key, i) - 0.5) * 1.8 * r;
    const ay = cy + (rand01(seed, SCRUB, key, i + 8) - 0.5) * 0.9 * r;
    const lean = (rand01(seed, SCRUB, key, i + 16) - 0.5) * 0.9;
    const h = 0.5 * r * (0.5 + rand01(seed, SCRUB, key, i + 24));
    pen.tick(ax, ay, ax + lean * h, ay - h, { id: "scrub", weight: 0, alpha: 0.6, key: key + i });
  }
}

/** A garden gone to scrub, standing in the monk's pass. */
export function scrubStanding(id: string, at: Point, x: number, y: number, r: number, key: number, frost = false): Standing {
  const box = { x0: x - 1.1 * r, y0: y - 0.9 * r, x1: x + 1.1 * r, y1: y + 0.3 * r };
  // Under frost the garden is a drift, not scrub.
  const draw = ({ pen, seed, brush, mood }: Kit) => (frost ? driftAt(pen, brush, seed, mood, x, y, r, key) : scrubAt(pen, seed, x, y, r, key));
  return { id, kind: "tree", x, y: y + 0.3 * r, at, box, erase: [], draw };
}

/** A zigzag from `from` to `to`, its middle points raised by up to `rise` by hash: a wall broken along its top. */
function broken(seed: Seed, key: number, from: Point, to: Point, steps: number, rise: number): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    out.push([lerp(from[0], to[0], f), lerp(from[1], to[1], f) - rise * (0.15 + 0.85 * rand01(seed, JAG, key, i))]);
  }
  return [from, ...out, to];
}

const flatten = (points: readonly Point[]): number[] => points.flatMap(([x, y]) => [x, y]);
const at2 = (a: Point, b: Point, f: number): Point => [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
/** A point of the quad c, p, pb, s1b (the roof's slope) by bilinear (u along the ridge, v up the slope). */
const onRoof = (roof: readonly Point[], u: number, v: number): Point => at2(at2(roof[0], roof[1], v), at2(roof[3], roof[2], v), u);

/** The shell of a house in elevation: the same silhouette lifted, the walls with a broken top, a hole and rubble at the foot. */
function drawShell(kit: Kit, spec: HouseSpec, frost = false, hurt?: Hurt): void {
  const { pen, brush, seed } = kit;
  const burned = hurt === "burned";
  const frame = frameOf(spec);
  const { key, size } = spec;
  const [a, b, c, , d] = frame.front;
  const [s0b, s1b] = [frame.side[1], frame.side[2]];
  const weight: Weight = spec.heavy || size >= 22 ? 2 : 1;
  const stone = spec.culture === "dwarven" || spec.kind === "keep";
  const rise = size * 0.1;
  const frontTop = broken(seed, key, c, d, 4, rise);
  const sideTop = broken(seed, key + 1, s1b, c, 3, rise);
  const front = [a, b, c, ...frontTop.slice(1), a];
  const side = [b, s0b, s1b, ...sideTop.slice(1)];
  brush.wash(shapeOf([flatten(front.slice(0, -1)), flatten(side)], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key });
  const wallPigment: Pigment = burned ? "shadow" : stone ? "stone" : "earth";
  brush.wash(shapeOf([flatten(side)], true), { id: "standing-side", pigment: wallPigment, strength: burned ? 0.55 : spec.heavy ? 0.6 : 0.4, key });
  brush.wash(shapeOf([flatten(front.slice(0, -1))], true), { id: "standing-face", pigment: wallPigment, strength: burned ? 0.4 : spec.heavy ? 0.4 : 0.25, key });
  const soot = burned ? { rgb: charInk(kit.mood) } : {};
  pen.edges(flatten(front), false, strokeOf(weight, key, 1, { breaks: size >= 14, ...soot }));
  pen.edges(flatten(side), false, strokeOf(weight, key, 2, { breaks: size >= 14, ...soot }));
  if (size >= 14) {
    // A hole where a window or the door was, and the courses of what is left.
    const hole = (lx: number, ly: number, w: number, h: number) => flatten([frame.at(lx - w, ly), frame.at(lx - w, ly - h), frame.at(lx + w, ly - h), frame.at(lx + w, ly)]);
    const lx = (rand01(seed, JAG, key, 20) - 0.5) * frame.fw * 0.5;
    const path = hole(lx, -frame.wh * 0.1, frame.fw * 0.12, frame.wh * 0.5);
    brush.wash(shapeOf([path], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key: key + 3 });
    pen.edges(path, false, strokeOf(0, key, 3, { alpha: 0.8 }));
    for (const f of stone ? [0.35, 0.6] : [0.5]) {
      pen.tick(...frame.at(-frame.fw * 0.5, -frame.wh * f), ...frame.at(frame.fw * 0.5, -frame.wh * f), strokeOf(0, key, 4, { alpha: 0.4 }));
    }
  }
  if (burned) {
    burntShellElevation(kit, spec, [frontTop, sideTop]);
    // Under frost a burned house has snow on its floor and keeps its black walls.
    if (frost) driftAt(pen, brush, seed, kit.mood, frame.at(0, 0)[0], frame.at(0, -frame.wh * 0.12)[1], size * 0.16, key);
    return;
  }
  if (hurt === "drowned") return waterAtFoot(kit, spec);
  if (frost) return frostShellElevation(kit, spec, [frontTop, sideTop]);
  const foot = [a, b, s0b];
  for (let i = 0; i < (size >= 14 ? 4 : 2); i++) {
    const [fx, fy] = at2(foot[i % 3], foot[(i + 1) % 3], 0.2 + 0.6 * rand01(seed, RUBBLE, key, i));
    pen.tick(fx, fy + size * 0.03, fx + size * 0.07, fy + size * 0.015, strokeOf(0, key, 60 + i, { alpha: 0.7 }));
  }
}

/** A mended roof: another colour laid over a corner of the slope, with the boards that hold it. */
function drawPatch(kit: Kit, spec: HouseSpec): void {
  const { pen, brush } = kit;
  const { roof } = frameOf(spec);
  const { key } = spec;
  const patch = [onRoof(roof, 0.12, 0.2), onRoof(roof, 0.5, 0.2), onRoof(roof, 0.5, 0.8), onRoof(roof, 0.12, 0.8)];
  brush.wash(shapeOf([flatten(patch)], true), { id: "standing-patch", pigment: patchPigment(spec.roof), strength: 0.8, key });
  pen.edges(flatten(patch), true, strokeOf(0, key, 70, { alpha: 0.85 }));
  pen.tick(...patch[0], ...patch[2], strokeOf(0, key, 71, { alpha: 0.6 }));
}

/** A landmark roof with its far end fallen in: the rest of it, and the tower, stand as they were. */
function drawBreach(kit: Kit, spec: HouseSpec): void {
  const { pen, brush, seed } = kit;
  const frame = frameOf(spec);
  const { key, size } = spec;
  const lower: Point[] = spec.kind === "keep" ? [frame.at(frame.fw * 0.1, -frame.wh * 0.55), frame.at(frame.fw * 0.5, -frame.wh * 0.55), frame.at(frame.fw * 0.5, -frame.wh), frame.at(frame.fw * 0.1, -frame.wh)] : [];
  const gap = lower.length ? lower : [onRoof(frame.roof, 0.55, 0.05), onRoof(frame.roof, 1, 0.05), onRoof(frame.roof, 1, 0.95), onRoof(frame.roof, 0.55, 0.95)];
  brush.wash(shapeOf([flatten(gap)], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key: key + 5 });
  const edge = broken(seed, key + 6, gap[0], gap[3], 4, size * 0.05);
  pen.edges(flatten(edge), false, strokeOf(2, key, 80));
  for (let i = 0; i < 3; i++) {
    const [fx, fy] = at2(frame.side[0], frame.side[1], 0.2 + 0.3 * i);
    pen.tick(fx, fy + size * 0.03, fx + size * 0.08, fy + size * 0.02, strokeOf(0, key, 85 + i, { alpha: 0.7 }));
  }
}

/** A house as its decline has left it, in the monk's elevation: the same footprint and place, drawn fallen. */
export function fallenStanding(base: Standing, spec: HouseSpec, state: Exclude<HouseState, "whole"> | "breached", frost = false, hurt?: Hurt): Standing {
  const draw = (kit: Kit) => {
    if (state === "shell") return drawShell(kit, spec, frost, hurt);
    base.draw(kit);
    if (state === "breached") {
      drawBreach(kit, spec);
      return hurt === "burned" ? guttedElevation(kit, spec) : undefined;
    }
    if (hurt === "scorched") return scorchElevation(kit, spec);
    return frost ? frostCapElevation(kit, spec, frameOf(spec).roof) : drawPatch(kit, spec);
  };
  // The shell lifts what the whole house did; the culture's own hull is the safe silhouette to lift.
  const erase = state === "shell" && cultureOwns(spec) ? [cultureHouse(spec).hull.flatMap(([x, y]) => [x, y])] : base.erase;
  return { ...base, erase, draw };
}

/** What a plan shell is drawn from: the ring in metres (the culture's form), its sheet outline and its look. */
export interface PlanShell {
  id: string;
  ring: readonly Point[];
  /** The outline in sheet units, wobble and all, as the whole house would be drawn. */
  path: number[];
  weight: Weight;
  key: number;
  /** Cheap: from a city's height, the outline alone. */
  city: boolean;
  /** Footprint's long side in units: a speck has no rubble and no inner wall. */
  long: number;
  /** What fire or flood did to it: a burned shell and a drowned one are drawn apart from a plain ruin. */
  hurt?: Hurt;
}

/** A roofless shell in plan: its ring of wall with gaps, an inner face, and rubble on the ground it stands round. */
export function drawPlanShell(roofing: Roofing, shell: PlanShell): void {
  const { pen, sheet, decline } = roofing.input;
  if (!decline) return;
  // A painted burn in a town that has not declined still has its walls broken.
  if (shell.hurt === "burned") return burntShellPlan(roofing, shell, gapSkips(roofing.input.decline === "abandoned" ? "abandoned" : "ruined", shell.id, shell.ring.length, 0.6));
  const { path, key, ring } = shell;
  const wall: Weight = shell.weight < 2 ? ((shell.weight + 1) as Weight) : shell.weight;
  const stroke: PenStroke = { id: "building", weight: wall, key, ...(roofing.hue && { rgb: roofing.hue }) };
  const skip = gapSkips(decline, shell.id, ring.length);
  pen.edges(path, true, stroke, skip);
  const frost = frostOf(roofing.input);
  if (frost) frostShellPlan(roofing.input, roofing.wash, path, key, shell.long, skip);
  if (shell.hurt === "drowned") return floodedShellPlan(roofing, path, key, shell.long);
  if (frost) return;
  if (shell.city || shell.long < 5) return;
  // The wall's thickness: a second, finer line a step inside.
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < path.length; i += 2) {
    cx += path[i];
    cy += path[i + 1];
  }
  cx /= path.length / 2;
  cy /= path.length / 2;
  const inner = path.map((v, i) => (i % 2 === 0 ? cx + (v - cx) * 0.8 : cy + (v - cy) * 0.8));
  pen.edges(inner, true, { id: "building-inner", weight: 0, alpha: 0.55, key: key + 1, ...(roofing.hue && { rgb: roofing.hue }) });
  rubbleIn(pen, sheet.seed, ring, (m) => sheet.x(m), (m) => sheet.y(m), shell.long >= 8 ? 3 : 1, key);
}

/** The patch on a mended roof in plan, and the boards across it. */
export function drawPlanPatch(roofing: Roofing, ring: readonly Point[], roof: Pigment, key: number): void {
  const { sheet, pen } = roofing.input;
  if (frostOf(roofing.input)) return frostCapPlan(roofing.input, roofing.wash, flatten(ring).map((v, i) => (i % 2 === 0 ? sheet.x(v) : sheet.y(v))), key);
  const patch = patchRing(ring);
  const path = flatten(patch).map((v, i) => (i % 2 === 0 ? sheet.x(v) : sheet.y(v)));
  roofing.wash(path, patchPigment(roof), 0.75);
  pen.edges(path, true, { id: "building-patch", weight: 1, alpha: 0.9, key: key + 2 });
  pen.tick(path[0], path[1], path[4], path[5], { id: "building-patch", weight: 0, alpha: 0.55, key: key + 3 });
}
