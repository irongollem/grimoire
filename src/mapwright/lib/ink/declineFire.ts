/*
 * What fire looks like (#1456 M3b): ash and charcoal on the ground, roofless houses with black walls, a chimney
 * stack and charred rafters, scorched roofs, gutted landmarks, bare black trees and, while the fire is fresh, a
 * little smoke. Drawn with the hand's own pen, so it reads with no wash at all. Which things burned is `hurtOf`
 * (decline.ts); this file only draws. Every entry point is free when nothing burned.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { frameAt, ringFrame } from "@/mapwright/lib/ink/cultureBuildings";
import { blobPath, frostOf } from "@/mapwright/lib/ink/declineFrost";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { mix } from "@/mapwright/lib/ink/palette";
import { flat, frameOf, strokeOf, type HouseSpec, type Kit, type Standing } from "@/mapwright/lib/ink/standingFrame";
import type { PlanShell } from "@/mapwright/lib/ink/declineBuildings";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import type { Roofing } from "@/mapwright/lib/ink/inkRoofs";
import type { DrawInput, Pen, Rgb, Weight } from "@/mapwright/lib/ink/types";
import { lerp } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import type { Point, Seed } from "@/mapwright/public/types";

const FIXED: Seed = 0x0f19e;
const BEAM = stage("ink.fire.beam");
const TREE = stage("ink.fire.tree");

/** What a town's draw knows beyond `DrawInput`: whether the paint lays no colour, so the pen must say more. */
export interface FireInput extends DrawInput {
  inkOnly?: boolean;
}

/** Burnt wood and soot: the hand's ink taken toward black; less so by night, when black would not show. */
export const charInk = (mood: MoodSpec): Rgb => mix(mood.hand.ink, [20, 16, 14], mood.mood.light === "night" ? 0.35 : 0.6);

/** Whether the fire burned (not merely scorched) this place. */
export const burntAt = (input: Pick<DrawInput, "harm">, x: number, y: number): boolean => !!input.harm?.fire && input.harm.burn(x, y) >= 0.5;

/** A tree here is a bare black one. */
export const charredAt = (input: Pick<DrawInput, "harm">, x: number, y: number): boolean => !!input.harm?.fire && input.harm.burn(x, y) >= 0.3;

/** A solid block of ink: the stack of a chimney seen from above. Strokes laid side by side, as a pen fills. */
function block(pen: Pen, x: number, y: number, side: number, rgb: Rgb, key: number): void {
  const rows = Math.max(3, Math.ceil(side / 1.1));
  for (let i = 0; i < rows; i++) {
    const at = y - side / 2 + (side * i) / (rows - 1);
    pen.tick(x - side / 2, at, x + side / 2, at, { id: "burnt-chimney", weight: 3, rgb, key: key + i });
  }
}

/** A burned house in plan: a black ring of wall with gaps, the floor in ash, rafters fallen across it, the chimney standing. */
export function burntShellPlan(roofing: Roofing, shell: PlanShell, skip: boolean[] | undefined): void {
  const { pen, sheet, mood } = roofing.input;
  const { path, key, ring, long, city } = shell;
  const soot = charInk(mood);
  const wall = Math.min(3, shell.weight + 1) as Weight;
  pen.edges(path, true, { id: "building", weight: wall, rgb: soot, key }, skip);
  const snowed = frostOf(roofing.input);
  if (snowed) roofing.wash(path, "snow", 0.9);
  else roofing.brush.wash(shapeOf([path], true), { id: "char-floor", pigment: "shadow", strength: 0.35, key });
  const g = ringFrame(ring);
  const at = (along: number, across: number): Point => {
    const [mx, my] = frameAt(g, along * g.hl, across * g.hs);
    return [sheet.x(mx), sheet.y(my)];
  };
  const [cx, cy] = at(0, 0);
  if (city || long < 5) {
    const [x1, y1] = at(0.5, 0.2);
    pen.tick(cx, cy, x1, y1, { id: "burnt-rafter", weight: 2, rgb: soot, key: key + 1 });
    return;
  }
  const count = long >= 14 ? 4 : long >= 8 ? 3 : 2;
  for (let i = 0; i < count; i++) {
    const roll = (extra: number) => rand01(FIXED, BEAM, key, i, extra);
    const e = -0.75 + (1.5 * (i + 0.3 + 0.4 * roll(0))) / count;
    // One in the middle has swung right round as it fell.
    const lean = (roll(1) - 0.5) * (i === 1 ? 1.3 : 0.45);
    // Most rafters still span the room; some have broken short.
    const from = roll(2) < 0.3 ? -0.2 : -0.92;
    const to = roll(3) < 0.3 ? 0.25 : 0.92;
    pen.tick(...at(e - lean, from), ...at(e + lean, to), { id: "burnt-rafter", weight: long >= 14 ? 2 : 1, rgb: soot, alpha: 0.9, key: key + 10 + i });
  }
  for (let i = 0; i < (long >= 10 ? 14 : 4); i++) {
    const roll = (extra: number) => rand01(FIXED, BEAM, key, 20 + i, extra);
    const [x, y] = at((roll(0) - 0.5) * 1.6, (roll(1) - 0.5) * 1.6);
    const [dx, dy] = direction(roll(2) * 2 * Math.PI);
    const run = 0.6 + long * 0.04;
    pen.tick(x, y, x + dx * run, y + dy * run, { id: "burnt-rubble", weight: 1, rgb: soot, alpha: 0.8, key: key + 40 + i });
  }
  const corner = Math.floor(rand01(FIXED, BEAM, key, 99) * 4);
  const [sx, sy] = at(corner < 2 ? 0.68 : -0.68, corner % 2 ? 0.6 : -0.6);
  block(pen, sx, sy, Math.max(1.4, Math.min(7, long * 0.13)), soot, key + 60);
}

/** A scorched roof in plan: a black stain eating one end, a ragged hole in it and the soot running off. */
export function scorchPlan(roofing: Roofing, ring: readonly Point[], key: number): void {
  const { pen, sheet, mood } = roofing.input;
  const soot = charInk(mood);
  const g = ringFrame(ring);
  const side = rand01(FIXED, BEAM, key, 1) < 0.5 ? -1 : 1;
  const [mx, my] = frameAt(g, side * g.hl * 0.4, (rand01(FIXED, BEAM, key, 2) - 0.5) * g.hs * 0.6);
  const [x, y] = [sheet.x(mx), sheet.y(my)];
  const r = Math.max(1.2, sheet.len(Math.min(g.hl, g.hs)) * 0.85);
  const stain = blobPath(FIXED, key + 3, x, y, r * 1.2, r, 11);
  roofing.brush.wash(shapeOf([stain], true), { id: "char-scorch", pigment: "shadow", strength: 0.45, key });
  if (r < 2.5) {
    pen.tick(x - r * 0.6, y, x + r * 0.6, y, { id: "scorch", weight: 2, rgb: soot, alpha: 0.8, key: key + 4 });
    return;
  }
  const hole = blobPath(FIXED, key + 5, x, y, r * 0.45, r * 0.38, 8);
  pen.line(hole, true, { id: "scorch-hole", weight: 1, rgb: soot, alpha: 0.95, key: key + 5 });
  for (let i = -1; i <= 1; i++) pen.tick(x - r * 0.25 + i * r * 0.2, y + r * 0.2, x + r * 0.1 + i * r * 0.2, y - r * 0.2, { id: "scorch-hole", weight: 1, rgb: soot, alpha: 0.9, key: key + 7 + i });
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = direction(2 * Math.PI * rand01(FIXED, BEAM, key, 30 + i));
    pen.tick(x + dx * r * 0.65, y + dy * r * 0.55, x + dx * r * 1.15, y + dy * r, { id: "scorch", weight: 0, rgb: soot, alpha: 0.7, key: key + 12 + i });
  }
}

/** The gutted inside of a great building in plan: walls whole, no roof, the floor in ash and the roof timbers across it. */
export function guttedPlan(roofing: Roofing, ring: readonly Point[], path: number[], key: number): void {
  const { pen, sheet, mood } = roofing.input;
  const soot = charInk(mood);
  // Bare stone within the walls, or the meadow under the building would show through.
  roofing.wash([...path], "stone", 0.8);
  roofing.brush.wash(shapeOf([path], true), { id: "char-gutted", pigment: "shadow", strength: 0.3, key });
  const g = ringFrame(ring);
  const long = sheet.len(Math.max(g.hl, g.hs) * 2);
  const count = Math.max(2, Math.min(7, Math.round(long / 9)));
  for (let i = 0; i < count; i++) {
    const e = (-0.8 + (1.6 * (i + 0.5)) / count) * g.hl;
    const lean = (rand01(FIXED, BEAM, key, i) - 0.5) * 0.3 * g.hs;
    const [ax, ay] = frameAt(g, e - lean, -g.hs * 0.8);
    const [bx, by] = frameAt(g, e + lean, g.hs * (rand01(FIXED, BEAM, key, 50 + i) < 0.3 ? 0.1 : 0.8));
    pen.tick(sheet.x(ax), sheet.y(ay), sheet.x(bx), sheet.y(by), { id: "burnt-rafter", weight: 1, rgb: soot, alpha: 0.85, key: key + 70 + i });
  }
}

/** A burned house in elevation, over its broken walls: the chimney standing above them, rafters leaning, soot at the foot. */
export function burntShellElevation(kit: Kit, spec: HouseSpec): void {
  const { pen, brush, mood } = kit;
  const frame = frameOf(spec);
  const { key, size } = spec;
  const soot = charInk(mood);
  const roll = (i: number) => rand01(FIXED, BEAM, key, i);
  // The roof's frame still stands where the roof was: a gable, the ridge sagging back from it, a rafter or two.
  const [, , c, p, d] = frame.front;
  const [, , pb, s1b] = frame.roof;
  const toward = (from: Point, to: Point, t: number): Point => [lerp(from[0], to[0], t), lerp(from[1], to[1], t)];
  const peak: Point = [p[0], Math.min(p[1], c[1] - frame.wh * 0.7)];
  const mid = toward(peak, pb, 0.5);
  const sag: Point = [mid[0], mid[1] + size * (0.05 + 0.04 * roll(0))];
  const beam = (from: Point, to: Point, i: number, weight: 1 | 2 | 3) => pen.tick(from[0], from[1], to[0], to[1], strokeOf(weight, key, 160 + i, { rgb: soot }));
  beam(d, peak, 0, 3);
  beam(c, toward(c, peak, 0.55 + 0.3 * roll(1)), 1, 3);
  beam(peak, sag, 2, 3);
  beam(sag, toward(sag, pb, 0.6 + 0.3 * roll(2)), 3, 2);
  beam(sag, toward(c, s1b, 0.45), 4, 2);
  beam(toward(peak, sag, 0.5), toward(c, s1b, 0.15), 5, 1);
  // One beam has come down across the room.
  pen.tick(...frame.at(-frame.fw * 0.45, -frame.wh * 1.05), ...frame.at(frame.fw * 0.4, -frame.wh * (0.55 + 0.2 * roll(4))), strokeOf(2, key, 166, { rgb: soot }));
  const lx = -frame.fw * (0.3 - 0.1 * roll(5));
  const w = frame.fw * 0.11;
  const h = frame.wh * 2.2;
  const stack = [frame.at(lx - w, 0), frame.at(lx - w, -h), frame.at(lx - w * 0.3, -h - size * 0.025), frame.at(lx + w, -h + size * 0.015), frame.at(lx + w, 0)];
  brush.wash(shapeOf([flat(stack)], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key: key + 7 });
  brush.wash(shapeOf([flat(stack)], true), { id: "standing-chimney", pigment: "stone", strength: 0.9, key: key + 8 });
  pen.edges(flat(stack), false, strokeOf(2, key, 170, { rgb: soot }));
  for (let i = 0; i < 3; i++) pen.tick(...frame.at(lx - w * 0.8, -h * (0.9 - 0.09 * i)), ...frame.at(lx + w * 0.5, -h * (0.96 - 0.09 * i)), strokeOf(0, key, 175 + i, { rgb: soot, alpha: 0.85 }));
  for (let i = 0; i < 7; i++) {
    const [fx, fy] = frame.at(frame.fw * (-0.55 + 1.15 * roll(10 + i)), frame.wh * (0.04 + 0.1 * roll(20 + i)));
    pen.tick(fx, fy, fx + size * 0.06, fy - size * 0.02 * roll(30 + i), strokeOf(1, key, 180 + i, { rgb: soot, alpha: 0.85 }));
  }
}

/** A scorched house in elevation, over its roof: a black stain, a hole through it with a rafter across, soot down the wall. */
export function scorchElevation(kit: Kit, spec: HouseSpec): void {
  const { pen, brush, mood } = kit;
  const frame = frameOf(spec);
  const { key, size } = spec;
  const soot = charInk(mood);
  const [a, b, c, d] = frame.roof;
  const at = (u: number, v: number): Point => [lerp(lerp(a[0], b[0], v), lerp(d[0], c[0], v), u), lerp(lerp(a[1], b[1], v), lerp(d[1], c[1], v), u)];
  const u = 0.25 + 0.4 * rand01(FIXED, BEAM, key, 1);
  const [x, y] = at(u + 0.1, 0.5);
  brush.wash(shapeOf([blobPath(FIXED, key + 3, x, y, size * 0.2, size * 0.13, 11)], true), { id: "standing-scorch", pigment: "shadow", strength: 0.45, key });
  const hole = blobPath(FIXED, key + 5, x, y, size * 0.09, size * 0.065, 8);
  brush.wash(shapeOf([hole], true), { id: "standing-scorch", pigment: "shadow", strength: 0.8, key: key + 1 });
  pen.line(hole, true, strokeOf(1, key, 190, { rgb: soot }));
  pen.tick(x - size * 0.08, y + size * 0.03, x + size * 0.07, y - size * 0.04, strokeOf(1, key, 191, { rgb: soot }));
  for (let i = 0; i < 4; i++) {
    const [px, py] = at(u - 0.05 + 0.1 * i, 0.12 + 0.05 * (i % 2));
    pen.tick(px, py, px + size * 0.01, py + size * 0.07, strokeOf(0, key, 192 + i, { rgb: soot, alpha: 0.75 }));
  }
}

/** A gutted great building in elevation, over its breached silhouette: soot streaked up from the openings, the roof dark. */
export function guttedElevation(kit: Kit, spec: HouseSpec): void {
  const { pen, brush, mood } = kit;
  const frame = frameOf(spec);
  const { key, size } = spec;
  const soot = charInk(mood);
  brush.wash(shapeOf([flat(frame.roof)], true), { id: "standing-scorch", pigment: "shadow", strength: 0.5, key });
  for (let i = 0; i < 4; i++) {
    const lx = frame.fw * (-0.36 + 0.24 * i);
    for (let j = -1; j <= 1; j++) pen.tick(...frame.at(lx + j * size * 0.015, -frame.wh * 0.55), ...frame.at(lx + j * size * 0.03, -frame.wh * (0.85 + 0.1 * (j + 1))), strokeOf(0, key, 200 + 3 * i + j, { rgb: soot, alpha: 0.8 }));
  }
  const [a, b, c, d] = frame.roof;
  for (let i = 1; i < 6; i++) pen.tick(lerp(a[0], d[0], i / 6), lerp(a[1], d[1], i / 6), lerp(b[0], c[0], i / 6), lerp(b[1], c[1], i / 6), strokeOf(1, key, 220 + i, { rgb: soot, alpha: 0.75 }));
}

/** A bare black tree: from above a star of forked boughs, from the side (the monk) a trunk and three bare forks. */
export function charTree(pen: Pen, x: number, y: number, r: number, style: "disc" | "cloud" | "standing", key: number, ink: Rgb): void {
  const stroke = (extra: number, weight: Weight) => ({ id: "burnt-tree", weight, rgb: ink, alpha: 0.92, key: key + extra });
  const heavy: Weight = r > 6 ? 2 : r > 3.2 ? 1 : 0;
  if (style !== "standing") {
    for (let i = 0; i < 5; i++) {
      const turn = (2 * Math.PI * (i + 0.6 * rand01(FIXED, TREE, key, i))) / 5;
      const [dx, dy] = direction(turn);
      const reach = r * (0.75 + 0.45 * rand01(FIXED, TREE, key, 10 + i));
      pen.tick(x, y, x + dx * reach, y + dy * reach, stroke(i, heavy));
      if (r < 3.5) continue;
      const [fx, fy] = direction(turn + 0.8);
      pen.tick(x + dx * reach * 0.6, y + dy * reach * 0.6, x + dx * reach * 0.6 + fx * reach * 0.35, y + dy * reach * 0.6 + fy * reach * 0.35, stroke(10 + i, 0));
    }
    return;
  }
  pen.tick(x, y + r * 1.5, x + r * 0.08, y - r * 0.9, stroke(0, r > 6 ? 3 : r > 3.2 ? 2 : 1));
  for (const [i, [from, side, up]] of ([[0.3, -0.85, 0.75], [-0.2, 0.9, 0.7], [-0.7, -0.45, 0.75]] as const).entries()) {
    const [bx, by] = [x + r * 0.05, y + r * from];
    pen.tick(bx, by, bx + r * side, by - r * up, stroke(1 + i, heavy));
    if (r >= 3.5) pen.tick(bx + r * side * 0.55, by - r * up * 0.55, bx + r * side * 0.6, by - r * (up + 0.25), stroke(5 + i, 0));
  }
}

/** A burned tree standing in the monk's pass. */
export function charStanding(id: string, at: Point, x: number, y: number, r: number, key: number): Standing {
  const box = { x0: x - 1.1 * r, y0: y - 1.4 * r, x1: x + 1.1 * r, y1: y + 1.55 * r };
  const erase = r >= 2 ? [[x - 0.3 * r, y - 0.9 * r, x + 0.3 * r, y - 0.9 * r, x + 0.3 * r, y + 1.5 * r, x - 0.3 * r, y + 1.5 * r]] : [];
  return { id, kind: "tree", x, y: y + 1.55 * r, at, box, erase, draw: (kit) => charTree(kit.pen, x, y, r, "standing", key, charInk(kit.mood)) };
}
