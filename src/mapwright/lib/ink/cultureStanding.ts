/*
 * The builders' cultures in the monk's elevation (#1456): a house, farm or hall as a dwarf, an elf or a halfling
 * builds it. Only ink: the same footprint, size and place as the human house, drawn in another shape. A dwarven house
 * is a block of coursed stone with a flat top (a stepped one when it is large) and a dark arch for a door; an elven
 * one has a swept leaf roof and a lancet door; a halfling's is a turf dome with round windows and a round door.
 * Churches, keeps and mills are great buildings and keep the human drawing, so a town still has its landmarks.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import {
  DIMS,
  direction12,
  flat,
  litWindows,
  strokeOf,
  type HouseSpec,
  type Kit,
} from "@/mapwright/lib/ink/standingFrame";
import type { Weight } from "@/mapwright/lib/ink/types";
import type { Standing } from "@/mapwright/lib/ink/standingFrame";
import { lerp } from "@/mapwright/lib/town/params";
import type { Point } from "@/mapwright/public/types";

const COURSE = stage("ink.monk.course");
const TUFT = stage("ink.monk.tuft");

export interface CultureHouse {
  /** The silhouette lifted off the ink before the house is drawn. */
  hull: Point[];
  draw(kit: Kit): void;
}

/** The ordinary houses take their culture's shape; the great buildings stay as they are. */
export function cultureOwns(spec: HouseSpec): boolean {
  return spec.culture !== "human" && (spec.kind === "house" || spec.kind === "farm" || spec.kind === "hall");
}

/** Cosines and sines of a half turn in sixteenths, from east over the top to west. */
const HALF_COS = [1, 0.9239, 0.7071, 0.3827, 0, -0.3827, -0.7071, -0.9239, -1] as const;
const HALF_SIN = [0, 0.3827, 0.7071, 0.9239, 1, 0.9239, 0.7071, 0.3827, 0] as const;

/** Points of the quadratic curve from `p0` bent toward `p1` and ending at `p2`. */
function bend(p0: Point, p1: Point, p2: Point, steps: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const g = 1 - f;
    out.push([g * g * p0[0] + 2 * g * f * p1[0] + f * f * p2[0], g * g * p0[1] + 2 * g * f * p1[1] + f * f * p2[1]]);
  }
  return out;
}

interface Base {
  at(lx: number, ly: number): Point;
  fw: number;
  wh: number;
  rh: number;
  dx: number;
  dy: number;
  size: number;
  /** Where the door stands across the front wall. */
  doorX: number;
}

function baseOf(spec: HouseSpec, wall: number, roof: number): Base {
  const dims = DIMS[spec.kind];
  const { size } = spec;
  const fw = size * dims.fw;
  return {
    at: (lx, ly): Point => [spec.x + spec.side * lx, spec.y + ly],
    fw,
    wh: size * dims.wh * wall,
    rh: size * dims.rh * roof,
    dx: size * dims.run,
    dy: -0.2 * size,
    size,
    doorX: spec.door * fw * 0.2,
  };
}

const shifted = (points: readonly Point[], dx: number, dy: number): Point[] => points.map(([x, y]) => [x + dx, y + dy]);

/** The weight a house's outline is drawn at, as the human house has it. */
const outlineOf = (spec: HouseSpec): Weight => (spec.heavy || spec.size >= 22 ? 2 : 1);

/** A thin wash and its tone, with the paper under it that lifts what stands behind. */
function ground(kit: Kit, hull: readonly Point[], key: number): void {
  kit.brush.wash(shapeOf([flat(hull)], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key });
}

function dwarven(spec: HouseSpec): CultureHouse {
  // Walls stand a little higher than a human's, for there is no roof above them.
  const g = baseOf(spec, 1, 0);
  g.wh += spec.size * DIMS[spec.kind].rh * 0.5;
  const { at, fw, wh, dx, dy, size } = g;
  const a = at(-fw / 2, 0);
  const b = at(fw / 2, 0);
  const c = at(fw / 2, -wh);
  const d = at(-fw / 2, -wh);
  const s0b = at(fw / 2 + dx, dy);
  const s1b = at(fw / 2 + dx, -wh + dy);
  const s1d = at(-fw / 2 + dx, -wh + dy);
  const stepped = size >= 18;
  // The upper block of a large house: narrower, shorter in the run, risen above the slab.
  const rise = size * 0.15;
  const [u0, u1] = [-fw * 0.3, fw * 0.3];
  const [du, ddy] = [dx * 0.55, dy * 0.55];
  const uf = [at(u0, -wh), at(u1, -wh), at(u1, -wh - rise), at(u0, -wh - rise)];
  const ur = [at(u1, -wh), at(u1 + du, -wh + ddy), at(u1 + du, -wh - rise + ddy), at(u1, -wh - rise)];
  const ut = [at(u0, -wh - rise), at(u1, -wh - rise), at(u1 + du, -wh - rise + ddy), at(u0 + du, -wh - rise + ddy)];
  const hull = stepped ? [a, b, s0b, s1b, ut[2], ut[3], ut[0], d] : [a, b, s0b, s1b, s1d, d];

  const draw = (kit: Kit): void => {
    const { pen, brush } = kit;
    const { key } = spec;
    const outline = outlineOf(spec);
    const breaks = size >= 14;
    ground(kit, hull, key);
    brush.wash(shapeOf([flat([b, s0b, s1b, c])], true), { id: "standing-side", pigment: "stone", strength: spec.heavy ? 0.75 : 0.5, key });
    brush.wash(shapeOf([flat([d, c, s1b, s1d])], true), { id: "standing-roof", pigment: "stone", strength: spec.heavy ? 0.55 : 0.32, key });
    if (spec.heavy) brush.wash(shapeOf([flat([a, b, c, d])], true), { id: "standing-face", pigment: "stone", strength: 0.28, key });
    pen.edges(flat([a, b, c, d]), true, strokeOf(outline, key, 1, { breaks }));
    pen.edges(flat([b, s0b, s1b, s1d, d]), false, strokeOf(outline, key, 2, { breaks }));
    pen.tick(c[0], c[1], s1b[0], s1b[1], strokeOf(1, key, 3));
    // The parapet: the slab's rim, an inner rectangle drawn a hand's breadth in.
    const middle: Point = [(d[0] + s1b[0]) / 2, (d[1] + s1b[1]) / 2];
    const inner = [d, c, s1b, s1d].map(([x, y]): Point => [lerp(x, middle[0], 0.16), lerp(y, middle[1], 0.2)]);
    pen.edges(flat(inner), true, strokeOf(0, key, 4, { alpha: 0.8 }));
    if (stepped) {
      brush.wash(shapeOf([flat(uf), flat(ur)], true), { id: "standing-upper", pigment: "stone", strength: spec.heavy ? 0.5 : 0.3, key });
      pen.edges(flat(uf), true, strokeOf(outline, key, 5, { breaks }));
      pen.edges(flat([ur[0], ur[1], ur[2], ur[3]]), false, strokeOf(outline, key, 6, { breaks }));
      pen.edges(flat(ut), true, strokeOf(0, key, 7, { alpha: 0.85 }));
    }
    // Coursed stone: a line for each course, across the front and along the side, with a few joints.
    const rows = Math.max(2, Math.round(wh / (size * 0.1)));
    for (let i = 1; i < rows; i++) {
      const y = (-wh * i) / rows;
      if (rand01(kit.seed, COURSE, key, i, 0) < 0.1) continue;
      const alpha = spec.heavy ? 0.6 : 0.5;
      pen.tick(...at(-fw / 2, y), ...at(fw / 2, y), strokeOf(0, key, 10 + i, { alpha }));
      pen.tick(...at(fw / 2, y), ...at(fw / 2 + dx, y + dy), strokeOf(0, key, 20 + i, { alpha }));
      if (size < 14) continue;
      const jx = lerp(-fw / 2, fw / 2, 0.15 + 0.7 * rand01(kit.seed, COURSE, key, i, 1));
      pen.tick(...at(jx, y), ...at(jx, y - wh / rows), strokeOf(0, key, 30 + i, { alpha: 0.45 }));
      const sx = lerp(0, dx, 0.15 + 0.7 * rand01(kit.seed, COURSE, key, i, 2));
      pen.tick(...at(fw / 2 + sx, y + dy * (sx / dx)), ...at(fw / 2 + sx, y + dy * (sx / dx) - wh / rows), strokeOf(0, key, 40 + i, { alpha: 0.45 }));
    }
    // A dark arch for a door: flat shoulders, ruled, with its dark filled by strokes so ink alone shows it.
    const dw = Math.max(1.1, fw * 0.13);
    const dh = wh * 0.58;
    const arch = [at(g.doorX - dw, 0), at(g.doorX - dw, -dh * 0.7), at(g.doorX - dw * 0.55, -dh), at(g.doorX + dw * 0.55, -dh), at(g.doorX + dw, -dh * 0.7), at(g.doorX + dw, 0)];
    brush.wash(shapeOf([flat(arch)], true), { id: "standing-door", pigment: "shadow", strength: 0.75, key });
    pen.edges(flat(arch), false, strokeOf(2, key, 50));
    for (let i = 1; i < 4; i++) {
      const x = lerp(g.doorX - dw, g.doorX + dw, i / 4);
      pen.tick(...at(x, -0.04 * dh), ...at(x, -dh * 0.7), strokeOf(0, key, 51 + i, { alpha: 0.7 }));
    }
    if (size >= 18) {
      const wx = -g.doorX - Math.sign(g.doorX || 1) * fw * 0.16;
      const half = fw * 0.05;
      pen.edges(flat([at(wx - half, -wh * 0.7 - half * 1.6), at(wx + half, -wh * 0.7 - half * 1.6), at(wx + half, -wh * 0.7 + half * 1.6), at(wx - half, -wh * 0.7 + half * 1.6)]), true, strokeOf(0, key, 60));
    }
    litWindows(kit, spec, g);
  };
  return { hull, draw };
}

function elven(spec: HouseSpec): CultureHouse {
  const g = baseOf(spec, 0.95, 1.2);
  const { at, fw, wh, rh, dx, dy, size } = g;
  const a = at(-fw / 2, 0);
  const b = at(fw / 2, 0);
  const c = at(fw / 2, -wh);
  const d = at(-fw / 2, -wh);
  const s0b = at(fw / 2 + dx, dy);
  const s1b = at(fw / 2 + dx, -wh + dy);
  // The eaves sweep out and up; the roof rises from them in one concave curve to the ridge.
  const eave = fw * 0.2;
  const tipY = -wh - size * 0.03;
  const apex = at(0, -wh - rh);
  const steps = 5;
  const right = bend(at(fw / 2 + eave, tipY), at(fw * 0.16, -wh - rh * 0.1), apex, steps);
  const left = bend(at(-fw / 2 - eave, tipY), at(-fw * 0.16, -wh - rh * 0.1), apex, steps);
  const rightBack = shifted(right, spec.side * dx, dy);
  const hull = [a, b, s0b, ...rightBack, ...left.slice().reverse(), d];

  const draw = (kit: Kit): void => {
    const { pen, brush } = kit;
    const { key } = spec;
    const outline = outlineOf(spec);
    const breaks = size >= 14;
    const tone = spec.heavy ? lerp(0.7, 1, spec.tone) : spec.tone;
    ground(kit, hull, key);
    brush.wash(shapeOf([flat([b, s0b, s1b, c])], true), { id: "standing-side", pigment: "earth", strength: spec.heavy ? 0.7 : 0.4, key });
    const slope = [...right, ...rightBack.slice().reverse()];
    brush.wash(shapeOf([flat(slope)], true), { id: "standing-roof", pigment: kit.mood.roof(spec.roof), strength: Math.max(0.3, tone * 0.75), key });
    if (spec.heavy) brush.wash(shapeOf([flat([...left, ...right.slice().reverse()])], true), { id: "standing-face", pigment: "earth", strength: 0.28, key });
    pen.edges(flat([a, b, c, d]), true, strokeOf(outline, key, 1, { breaks }));
    pen.edges(flat([...left, ...right.slice().reverse().slice(1)]), true, strokeOf(outline, key, 2, { breaks }));
    pen.edges(flat([right[0], rightBack[0], ...rightBack.slice(1), apex]), false, strokeOf(outline, key, 3, { breaks }));
    pen.edges(flat([b, s0b, s1b, c]), false, strokeOf(1, key, 4, { breaks }));
    for (let i = 1; i < steps; i++) {
      if (rand01(kit.seed, COURSE, key, i, 0) < 0.08) continue;
      pen.tick(right[i][0], right[i][1], rightBack[i][0], rightBack[i][1], strokeOf(spec.heavy ? 1 : 0, key, 10 + i, { alpha: spec.heavy ? 0.85 : 0.7 }));
    }
    // A lancet door: pointed, with one plank line, and a narrow lancet window beside it.
    const dw = Math.max(1, fw * 0.11);
    const dh = wh * 0.7;
    const door = [at(g.doorX - dw, 0), at(g.doorX - dw, -dh * 0.62), at(g.doorX, -dh), at(g.doorX + dw, -dh * 0.62), at(g.doorX + dw, 0)];
    pen.edges(flat(door), false, strokeOf(size >= 22 ? 2 : 1, key, 20));
    pen.tick(...at(g.doorX, 0), ...at(g.doorX, -dh * 0.9), strokeOf(0, key, 21, { alpha: 0.6 }));
    if (size >= 14) {
      const wx = -g.doorX - Math.sign(g.doorX || 1) * fw * 0.17;
      const win = [at(wx - fw * 0.04, -wh * 0.45), at(wx - fw * 0.04, -wh * 0.7), at(wx, -wh * 0.86), at(wx + fw * 0.04, -wh * 0.7), at(wx + fw * 0.04, -wh * 0.45)];
      pen.edges(flat(win), true, strokeOf(0, key, 22));
    }
    litWindows(kit, spec, g);
  };
  return { hull, draw };
}

const circle = (centre: Point, r: number): number[] =>
  direction12.flatMap(([cos, sin]) => [centre[0] + cos * r, centre[1] + sin * r]);

function halfling(spec: HouseSpec): CultureHouse {
  const g = baseOf(spec, 0.8, 1.05);
  const { at, fw, wh, rh, dx, dy, size } = g;
  const a = at(-fw / 2, 0);
  const b = at(fw / 2, 0);
  const c = at(fw / 2, -wh);
  const d = at(-fw / 2, -wh);
  const s0b = at(fw / 2 + dx, dy);
  const s1b = at(fw / 2 + dx, -wh + dy);
  const rx = (fw / 2) * 1.12;
  const dome = HALF_COS.map((cos, i): Point => at(rx * cos, -wh - rh * HALF_SIN[i]));
  const back = shifted(dome, spec.side * dx, dy);
  const hull = [a, b, s0b, ...back.slice(0, 5), ...dome.slice(4), d];

  const draw = (kit: Kit): void => {
    const { pen, brush } = kit;
    const { key } = spec;
    const outline = outlineOf(spec);
    const breaks = size >= 14;
    const tone = spec.heavy ? lerp(0.7, 1, spec.tone) : spec.tone;
    ground(kit, hull, key);
    brush.wash(shapeOf([flat([b, s0b, s1b, c])], true), { id: "standing-side", pigment: "earth", strength: spec.heavy ? 0.7 : 0.4, key });
    const slope = [...dome.slice(0, 5), ...back.slice(0, 5).reverse()];
    brush.wash(shapeOf([flat(slope)], true), { id: "standing-roof", pigment: kit.mood.roof("straw"), strength: Math.max(0.4, tone * 0.9), key });
    brush.wash(shapeOf([flat(dome)], true), { id: "standing-face", pigment: "earth", strength: spec.heavy ? 0.3 : 0.18, key });
    pen.edges(flat([a, b, c, d]), true, strokeOf(outline, key, 1, { breaks }));
    pen.edges(flat(dome), true, strokeOf(outline, key, 2, { breaks }));
    pen.edges(flat([dome[0], ...back.slice(0, 5)]), false, strokeOf(outline, key, 3, { breaks }));
    pen.edges(flat([b, s0b, s1b, c]), false, strokeOf(1, key, 4, { breaks }));
    for (let i = 1; i < 4; i++) {
      if (rand01(kit.seed, COURSE, key, i, 0) < 0.08) continue;
      pen.tick(dome[i][0], dome[i][1], back[i][0], back[i][1], strokeOf(spec.heavy ? 1 : 0, key, 10 + i, { alpha: spec.heavy ? 0.85 : 0.7 }));
    }
    // Turf on the dome's crown: a few short upward tufts.
    const tufts = size >= 14 ? 4 : 2;
    for (let i = 0; i < tufts; i++) {
      const f = (i + 0.5 + 0.4 * (rand01(kit.seed, TUFT, key, i) - 0.5)) / tufts;
      const [x, y] = [lerp(dome[3][0], dome[5][0], f), lerp(dome[3][1], dome[5][1], f)];
      pen.tick(x, y, x + spec.side * 0.5, y - size * 0.08, strokeOf(0, key, 30 + i, { alpha: 0.7, rgb: kit.mood.greenInk }));
    }
    // A round door with its knob, and a round window across the front.
    const dr = Math.max(1.4, Math.min(fw * 0.2, wh * 0.4));
    const centre = at(g.doorX, -dr);
    pen.edges(circle(centre, dr), true, strokeOf(size >= 22 ? 2 : 1, key, 40));
    pen.tick(...at(g.doorX + dr * 0.45, -dr), ...at(g.doorX + dr * 0.5, -dr + 0.1), strokeOf(1, key, 41));
    if (size >= 14) {
      const wx = -g.doorX - Math.sign(g.doorX || 1) * fw * 0.2;
      pen.edges(circle(at(wx, -wh * 0.62), Math.max(0.9, fw * 0.07)), true, strokeOf(0, key, 42));
    }
    litWindows(kit, spec, g);
  };
  return { hull, draw };
}

/** The house drawn as its builders' culture has it; call only for a spec `cultureOwns`. */
export function cultureHouse(spec: HouseSpec): CultureHouse {
  if (spec.culture === "dwarven") return dwarven(spec);
  if (spec.culture === "elven") return elven(spec);
  return halfling(spec);
}

/** A halfling's garden in elevation: a few round shrubs in a row, with tufts between and a green wash under. */
export function shrubStanding(id: string, at: Point, x: number, y: number, r: number, key: number): Standing {
  const box = { x0: x - 1.9 * r, y0: y - 1.2 * r, x1: x + 1.9 * r, y1: y + 0.4 * r };
  const bushes: [number, number, number][] = [
    [-1.1 * r, -0.1 * r, 0.8 * r],
    [0.1 * r, -0.4 * r, 0.95 * r],
    [1.2 * r, 0, 0.75 * r],
  ];
  return {
    id,
    kind: "tree",
    x,
    y: y + 0.4 * r,
    at,
    box,
    erase: [[box.x0, box.y0, box.x1, box.y0, box.x1, box.y1, box.x0, box.y1]],
    draw: ({ pen, brush, mood, seed }) => {
      brush.wash(shapeOf([[box.x0, box.y0, box.x1, box.y0, box.x1, box.y1, box.x0, box.y1]], true), { id: "standing-ground", pigment: "paper", strength: 1, knockout: true, key });
      bushes.forEach(([dx, dy, br], i) => {
        const ring = circle([x + dx, y + dy - br * 0.6], br);
        brush.wash(shapeOf([ring], true), { id: "standing-shrub", pigment: "green", strength: 0.55, key: key + i });
        pen.edges(ring, true, { id: "shrub", weight: 1, rgb: mood.greenInk, key: key + i });
        if (rand01(seed, TUFT, key, i) < 0.8) pen.tick(x + dx, y + dy - br * 0.7, x + dx + br * 0.3, y + dy - br * 1.1, { id: "shrub", weight: 0, rgb: mood.greenInk, alpha: 0.7, key: key + 9 + i });
      });
      pen.tick(box.x0 + 0.2 * r, y + 0.3 * r, box.x1 - 0.2 * r, y + 0.3 * r, { id: "shrub", weight: 0, rgb: mood.greenInk, alpha: 0.5, key: key + 20 });
    },
  };
}
