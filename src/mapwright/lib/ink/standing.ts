/*
 * The standing things of the monk's town (#1456): a house as an old manuscript shows it (gabled front, a side
 * run going back, hatched roof, door and window), the church with its spire, towers and gatehouses, trees.
 * Each is built as a `Standing`: where it stands, the box it fills, the silhouette to lift off the ink, and a
 * `draw` through the pen and brush. All sizes are sheet units; nothing here reads the model.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import { cultureHouse, cultureOwns } from "@/mapwright/lib/ink/cultureStanding";
import {
  boxOf,
  direction12,
  flat,
  frameOf,
  houseBox,
  litWindows,
  silhouette,
  strokeOf,
  type Frame,
  type HouseSpec,
  type Kit,
  type Standing,
} from "@/mapwright/lib/ink/standingFrame";
import type { Weight } from "@/mapwright/lib/ink/types";
import { lerp } from "@/mapwright/lib/town/params";
import type { Point } from "@/mapwright/public/types";

export { houseBox } from "@/mapwright/lib/ink/standingFrame";
export type { HouseKind, HouseSpec, Kit, Standing } from "@/mapwright/lib/ink/standingFrame";

const HATCH = stage("ink.monk.hatch");
/** The least roof tone of a heavy house: the upper part of the paint's range. */
const HEAVY_TONE = 0.7;
function drawWheel(kit: Kit, spec: HouseSpec, frame: Frame): void {
  const [cx, cy] = frame.at(-frame.fw / 2 - spec.size * 0.08, -frame.wh * 0.45);
  const r = spec.size * 0.16;
  const ring: number[] = [];
  for (let i = 0; i < 12; i++) {
    const [cos, sin] = direction12[i];
    ring.push(cx + cos * r, cy + sin * r);
  }
  kit.pen.line(ring, true, strokeOf(1, spec.key, 21));
  for (let i = 0; i < 4; i++) {
    const [cos, sin] = direction12[i * 3];
    kit.pen.tick(cx - cos * r, cy - sin * r, cx + cos * r, cy + sin * r, strokeOf(0, spec.key, 22 + i, { alpha: 0.7 }));
  }
}


function drawHouse(kit: Kit, spec: HouseSpec): void {
  const { pen, brush } = kit;
  const frame = frameOf(spec);
  const { size, key } = spec;
  const [a, b, c, p, d] = frame.front;
  const [s0, s0b, s1b] = [frame.side[0], frame.side[1], frame.side[2]];
  const pb = frame.roof[2];
  const great = spec.kind === "church" || spec.kind === "keep";
  const outline: Weight = great ? 3 : spec.heavy || size >= 22 ? 2 : 1;
  const tone = spec.heavy ? lerp(HEAVY_TONE, 1, spec.tone) : spec.tone;
  const small = size < 14;
  const breaks = !small;

  brush.wash(shapeOf(silhouette(frame), true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key });
  brush.wash(shapeOf([flat(frame.side)], true), { id: "standing-side", pigment: spec.kind === "keep" ? "stone" : "earth", strength: spec.heavy ? 0.75 : 0.45, key });
  if (spec.kind === "keep") {
    brush.wash(shapeOf([flat(frame.front.slice(0, 3).concat([d]))], true), { id: "standing-front", pigment: "stone", strength: 0.3, key });
  }
  if (spec.heavy && spec.kind !== "keep") {
    brush.wash(shapeOf([flat(frame.front)], true), { id: "standing-face", pigment: "earth", strength: 0.3, key });
  }
  brush.wash(shapeOf([flat(frame.roof)], true), { id: "standing-roof", pigment: kit.mood.roof(spec.roof), strength: tone, key });
  if (spec.heavy) {
    // A second pass over the roof, red on tile and grey on stone: the paint's own range stops short of the
    // colour a crowd needs, and a stone roof is all but white on its own.
    brush.wash(shapeOf([flat(frame.roof)], true), { id: "standing-roof-shade", pigment: spec.roof === "stone" || kit.mood.bare ? "shadow" : "rubric", strength: spec.roof === "stone" ? 0.3 : kit.mood.bare ? 0.1 : 0.2, key });
  }
  if (frame.tower.length) {
    const spire = [frame.tower[3], frame.tower[4], frame.tower[5]];
    brush.wash(shapeOf([flat(spire)], true), { id: "standing-spire", pigment: kit.mood.roof(spec.roof), strength: tone, key });
  }

  pen.edges(flat([a, b, c, p, d]), true, strokeOf(outline, key, 1, { breaks }));
  pen.edges(flat([s0, s0b, s1b, pb, p]), false, strokeOf(outline, key, 2, { breaks }));
  pen.tick(c[0], c[1], s1b[0], s1b[1], strokeOf(1, key, 3));

  if (spec.kind === "keep") {
    const teeth = Math.max(3, Math.round(frame.fw / (size * 0.1)));
    const zig: number[] = [];
    for (let i = 0; i <= teeth; i++) {
      const lx = lerp(-frame.fw / 2, frame.fw / 2, i / teeth);
      const [x, y] = frame.at(lx, -frame.wh - (i % 2 ? 0 : size * 0.07));
      zig.push(x, y);
    }
    pen.edges(zig, false, strokeOf(2, key, 4));
  } else {
    const rows = Math.max(2, Math.round(Math.abs(frame.dx) / (spec.heavy ? 2.8 : 3.4)));
    for (let i = 1; i < rows; i++) {
      const f = i / rows + (rand01(kit.seed, HATCH, key, i, 0) - 0.5) * 0.08;
      if (rand01(kit.seed, HATCH, key, i, 1) < 0.1) continue;
      const lift = frame.rh * 0.12 * rand01(kit.seed, HATCH, key, i, 2);
      pen.tick(lerp(p[0], pb[0], f), lerp(p[1], pb[1], f), lerp(c[0], s1b[0], f), lerp(c[1], s1b[1], f) - lift, strokeOf(spec.heavy ? 1 : 0, key, 5 + i, { alpha: spec.heavy ? 0.85 : 0.7 }));
    }
  }
  for (let i = 1; i < 3 && !small; i++) {
    const f = i / 3;
    const x = lerp(s0[0], s0b[0], f);
    const y = lerp(s0[1], s0b[1], f);
    pen.tick(x, y - frame.wh * 0.15, x + spec.side * 1.5, y - frame.wh * 0.8, strokeOf(0, key, 40 + i, { alpha: 0.55 }));
  }

  const doorX = spec.door * frame.fw * 0.2;
  pen.tick(...frame.at(doorX, 0), ...frame.at(doorX, -frame.wh * 0.55), strokeOf(spec.kind === "church" || size >= 22 ? 2 : 1, key, 50));
  if (size >= 18 && spec.kind !== "church") {
    const wx = -doorX - Math.sign(doorX || 1) * frame.fw * 0.12;
    const wy = -frame.wh * 0.72;
    const half = frame.fw * 0.07;
    pen.edges(flat([frame.at(wx - half, wy - half), frame.at(wx + half, wy - half), frame.at(wx + half, wy + half), frame.at(wx - half, wy + half)]), true, strokeOf(0, key, 51));
  } else if (!small) {
    pen.tick(...frame.at(-doorX * 0.9 - frame.fw * 0.1, -frame.wh * 0.7), ...frame.at(-doorX * 0.9 - frame.fw * 0.1, -frame.wh * 0.5), strokeOf(1, key, 51));
  }

  litWindows(kit, spec, frame);
  if (frame.chimney.length) {
    const [c0, c1, c2, c3] = frame.chimney;
    pen.edges(flat([c0, c3, c2, c1]), false, strokeOf(1, key, 52));
  }
  if (frame.tower.length) {
    const t = frame.tower;
    pen.edges(flat([t[0], t[6], t[5], t[4], t[3], t[2], t[1]]), false, strokeOf(outline, key, 53, { breaks }));
    pen.tick(t[5][0], t[5][1], t[3][0], t[3][1], strokeOf(1, key, 54));
    const cross = frame.at(-frame.fw * 0.5, -(frame.wh + frame.rh * 1.5) - frame.rh * 2.1);
    pen.tick(t[4][0], t[4][1], cross[0], cross[1], strokeOf(1, key, 55));
    pen.tick(cross[0] - frame.rh * 0.22, cross[1] + frame.rh * 0.25, cross[0] + frame.rh * 0.22, cross[1] + frame.rh * 0.25, strokeOf(1, key, 56));
    const slit = frame.at(-frame.fw * 0.5, -(frame.wh + frame.rh * 1.5) * 0.8);
    pen.tick(slit[0], slit[1], slit[0], slit[1] + frame.wh * 0.28, strokeOf(2, key, 57));
  }
  if (spec.kind === "mill") drawWheel(kit, spec, frame);
}

export function houseStanding(spec: HouseSpec, id: string, at: Point, landmark = false): Standing {
  const kind = landmark ? "landmark" : "house";
  if (cultureOwns(spec)) {
    const own = cultureHouse(spec);
    return { id, kind, x: spec.x, y: spec.y, at, box: boxOf([flat(own.hull)]), erase: [flat(own.hull)], draw: own.draw };
  }
  const frame = frameOf(spec);
  return { id, kind, x: spec.x, y: spec.y, at, box: houseBox(spec), erase: silhouette(frame), draw: (kit) => drawHouse(kit, spec) };
}

/** A tower of a wall, `w` wide: a drum with a cap. */
function towerPath(x: number, y: number, w: number): number[] {
  return [x - w / 2, y, x + w / 2, y, x + w / 2, y - 1.5 * w, x + 0.62 * w, y - 1.5 * w, x, y - 2.4 * w, x - 0.62 * w, y - 1.5 * w, x - w / 2, y - 1.5 * w];
}

/** A heavy tower is grey stone against the pale walls of the houses, so a wall ring is found among them. */
function drawTowerAt(kit: Kit, x: number, y: number, w: number, key: number, heavy: boolean): void {
  const { pen, brush } = kit;
  const all = towerPath(x, y, w);
  brush.wash(shapeOf([all], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key });
  brush.wash(shapeOf([[x, y, x + w / 2, y, x + w / 2, y - 1.5 * w, x, y - 1.5 * w]], true), { id: "standing-shade", pigment: "stone", strength: 0.4, key });
  brush.wash(shapeOf([[x + 0.62 * w, y - 1.5 * w, x, y - 2.4 * w, x - 0.62 * w, y - 1.5 * w]], true), { id: "standing-cap", pigment: kit.mood.roof("roof"), strength: 0.55, key });
  if (heavy) brush.wash(shapeOf([all], true), { id: "standing-drum", pigment: "shadow", strength: 0.22, key });
  pen.edges(all, true, strokeOf(heavy ? 3 : 2, key, 1, { breaks: w > 8 }));
  pen.tick(x, y - 0.8 * w, x, y - 1.15 * w, strokeOf(1, key, 2));
  pen.tick(x - 0.2 * w, y - 1.5 * w, x - 0.05 * w, y - 2.1 * w, strokeOf(0, key, 3, { alpha: 0.6 }));
}

export function towerStanding(id: string, at: Point, x: number, y: number, w: number, key: number, heavy = false): Standing {
  const all = towerPath(x, y, w);
  return { id, kind: "tower", x, y, at, box: boxOf([all]), erase: [all], draw: (kit) => drawTowerAt(kit, x, y, w, key, heavy) };
}

/** Width of a gatehouse: the gate and its twin towers. */
function gatePaths(x: number, y: number, w: number): { body: number[]; left: number[]; right: number[]; tw: number } {
  const tw = 0.34 * w;
  const body = [x - w / 2, y, x + w / 2, y, x + w / 2, y - 1.15 * tw, x - w / 2, y - 1.15 * tw];
  const left = towerPath(x - w / 2 + tw / 2, y, tw);
  const right = towerPath(x + w / 2 - tw / 2, y, tw);
  return { body, left, right, tw };
}

export function gatehouseStanding(id: string, at: Point, x: number, y: number, w: number, key: number, heavy = false): Standing {
  const { body, left, right, tw } = gatePaths(x, y, w);
  return {
    id,
    kind: "gatehouse",
    x,
    y,
    at,
    box: boxOf([body, left, right]),
    erase: [body, left, right],
    draw: (kit) => {
      const { pen, brush } = kit;
      brush.wash(shapeOf([body, left, right], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key });
      brush.wash(shapeOf([body], true), { id: "standing-gate", pigment: "stone", strength: 0.3, key });
      if (heavy) brush.wash(shapeOf([body, left, right], true), { id: "standing-drum", pigment: "shadow", strength: 0.22, key });
      const lx = x - w / 2 + tw / 2;
      const rx = x + w / 2 - tw / 2;
      for (const [cx, extra] of [[lx, 0], [rx, 1]] as const) {
        brush.wash(shapeOf([[cx + 0.62 * tw, y - 1.5 * tw, cx, y - 2.4 * tw, cx - 0.62 * tw, y - 1.5 * tw]], true), { id: "standing-cap", pigment: kit.mood.roof("roof"), strength: 0.55, key: key + extra });
      }
      pen.edges(body, true, strokeOf(3, key, 1, { breaks: false }));
      pen.edges(left, true, strokeOf(3, key, 2, { breaks: false }));
      pen.edges(right, true, strokeOf(3, key, 3, { breaks: false }));
      const arch = 0.3 * tw;
      pen.edges([x - arch, y, x - arch, y - 0.55 * tw, x, y - 0.85 * tw, x + arch, y - 0.55 * tw, x + arch, y], false, strokeOf(2, key, 4, { breaks: false }));
      pen.tick(x, y - 0.1 * tw, x, y - 0.55 * tw, strokeOf(2, key, 5));
    },
  };
}

/** How a tree is drawn: whole, or as a speck where its crown is too small to show. */
export type TreeMode = "whole" | "speck";

export function treeStanding(id: string, at: Point, x: number, y: number, r: number, key: number, mode: TreeMode): Standing {
  const foot = y + 1.55 * r;
  const box = { x0: x - 1.15 * r, y0: y - 1.4 * r, x1: x + 1.15 * r, y1: foot };
  const erase = mode === "whole" && r >= 2 ? [[box.x0, box.y0, box.x1, box.y0, box.x1, box.y1, box.x0, box.y1]] : [];
  return {
    id,
    kind: "tree",
    x,
    y: foot,
    at,
    box,
    erase,
    draw: (kit) => {
      if (mode === "speck") {
        kit.pen.line([x, y, x + 0.01, y], false, { id: "tree", weight: 1, rgb: kit.mood.greenInk, alpha: 0.8, dash: "dots", key });
        return;
      }
      kit.furniture.tree(kit.pen, kit.brush, x, y, r, "standing", key, kit.mood);
    },
  };
}
