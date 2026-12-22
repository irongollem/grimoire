/*
 * The monk's standing town (#1456): houses, landmarks, wall towers, gatehouses and trees, all in one painter's
 * pass sorted by the foot. Each thing lifts its footprint off the ink before it is drawn, so what stands in
 * front hides what stands behind. In a big town only the elders of each neighbourhood stand (monkSelect),
 * drawn large enough to crowd one another: their walls keep off the streets, their roofs may lean over, and
 * lanes run between them. Every house is either standing or in the wash under them, never neither.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { frostOf } from "@/mapwright/lib/ink/declineFrost";
import { fallenStanding, houseHurt, houseState, houseWhere } from "@/mapwright/lib/ink/declineBuildings";
import { burntAt, charStanding, charredAt } from "@/mapwright/lib/ink/declineFire";
import { wetAt } from "@/mapwright/lib/ink/declineFlood";
import { awashStanding } from "@/mapwright/lib/ink/declineFloodHouses";
import { type FallContext, landmarkFalls, landmarkLit, stillLit, towerFalls } from "@/mapwright/lib/ink/decline";
import { keyAt } from "@/mapwright/lib/ink/inkNoise";
import { HEAVY_BELOW, KEPT_CLEAR, streetsOf, type Streets } from "@/mapwright/lib/ink/inkStreets";
import { yardStandings } from "@/mapwright/lib/ink/cultureYard";
import { crownScale } from "@/mapwright/lib/ink/cultureBuildings";
import { inkWall } from "@/mapwright/lib/ink/inkWalls";
import { TREE_STRIDE } from "@/mapwright/lib/ink/townIndex";
import { byAge, houseCentre, monkCrowd, monkLevel, monkRadius, selectElders, thin, type MonkLevel } from "@/mapwright/lib/ink/monkSelect";
import { lightGlow } from "@/mapwright/lib/ink/inkLights";
import type { MoodSpec } from "@/mapwright/lib/ink/moods";
import { shapeOf } from "@/mapwright/lib/ink/opList";
import type { Box, DrawInput, OpSink, PenStroke, Sheet, Weight } from "@/mapwright/lib/ink/types";
import {
  gatehouseStanding,
  houseBox,
  houseStanding,
  towerStanding,
  treeStanding,
  type HouseKind,
  type HouseSpec,
  type Kit,
  type Standing,
  type TreeMode,
} from "@/mapwright/lib/ink/standing";
import { pointInRing, ringArea, ringCentroid } from "@/mapwright/lib/town/geom";
import { clamp, quantise } from "@/mapwright/lib/town/params";
import { direction } from "@/mapwright/lib/trig";
import { TREE_KINDS, type Building, type Landmark, type Lot, type Wall } from "@/mapwright/public/town";
import type { Culture, Decline } from "@/mapwright/public/ink";
import type { Point } from "@/mapwright/public/types";

const HOUSE = stage("ink.monk.house");

const SLIDE_STEP = 0.75;
/** How a glyph that will not clear the street is made smaller, one step at a time. */
const SHRINKS = [0.85, 0.9];
/** Probes across a glyph's box for a street under it. */
const PROBES_X = 7;
const PROBES_Y = 5;
/** Below this many units a tree has no crown to speak of. */
const CROWN = 1.6;
/** A standing town's glyph, in sheet units: this many times its neighbourhood's radius, within these ends. */
const CROWD = 1.3;
const CROWD_SIZE = [20, 28] as const;
const AVENUE = 3;

/** Metres of a sheet position. */
function inverse(sheet: Sheet, x: number, y: number): Point {
  return [(x - sheet.width / 2) / sheet.k + sheet.view.cx, (y - sheet.height / 2) / sheet.k + sheet.view.cy];
}

function lotNormal(lot: Lot): { n: Point; depth: number } {
  const [p, q] = lot.frontage;
  const centre = ringCentroid(lot.ring);
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  if ((centre[0] - p[0]) * nx + (centre[1] - p[1]) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  let depth = 0;
  for (const [x, y] of lot.ring) depth = Math.max(depth, (x - p[0]) * nx + (y - p[1]) * ny);
  return { n: [nx, ny], depth };
}

function longSideOf(building: Building): { long: number; area: number } {
  const part = building.parts[0];
  const [p, q] = part.ridge;
  const ridge = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
  const area = Math.abs(ringArea(part.ring));
  return { long: Math.max(ridge, Math.sqrt(area)), area };
}

interface Placement {
  spec: HouseSpec;
  at: Point;
}

/**
 * The house's own spec, then the glyph slid into its lot when it would stand on its road: first along the
 * lot's inward normal as far as the lot is deep, then smaller, then as it is.
 */
function placeHouse(
  building: Building,
  lot: Lot | undefined,
  streets: Streets,
  never: Streets | null,
  level: MonkLevel,
  crowd: number,
  sheet: Sheet,
  wobble: number,
  culture: Culture,
  decline: Decline,
  fall: FallContext = {},
  /** Of its own size: under 1 only for a stand-in that will not fit whole. */
  scale = 1,
): Placement | null {
  const { seed, k } = sheet;
  const centre = houseCentre(building);
  const qx = quantise(centre[0]);
  const qy = quantise(centre[1]);
  const roll = (extra: number) => rand01(seed, HOUSE, qx, qy, extra);
  const { long, area } = longSideOf(building);
  const kind: HouseKind = building.use === "farm" ? "farm" : "house";
  // The glyph grows from its own size to the crowd's as the town does, so a house is never redrawn at a jump.
  const own = clamp(long * 1.25 * k * (area < 55 ? 0.85 : area > 110 ? 1.12 : 1), 11, 34);
  let size = level === 0 ? own : own + (clamp(CROWD * monkRadius(level) * k, CROWD_SIZE[0], CROWD_SIZE[1]) - own) * crowd;
  size *= scale;
  const { shade } = building;
  const fit = lot ? lotNormal(lot) : null;
  const specAt = (moved: Point, s: number): HouseSpec => {
    const foot = sheet.ring([moved], wobble);
    return {
      kind,
      x: foot[0],
      y: foot[1] + 0.15 * s,
      size: s,
      side: roll(0) < 0.5 ? 1 : -1,
      key: keyAt(centre[0], centre[1], 1),
      tone: shade,
      // Thatch in a crowd goes olive against the tiles, so a town keeps it for its farms.
      roof: kind === "farm" || (k >= HEAVY_BELOW && building.zone === "outer" && roll(1) < 0.4) ? "straw" : shade > 0.72 ? "stone" : "roof",
      door: roll(2) * 2 - 1,
      chimney: roll(3) < 1 / 7,
      heavy: k < HEAVY_BELOW,
      culture,
      ...(decline && !stillLit(decline, building.id, houseWhere(fall, building)) && { dark: true }),
    };
  };
  const slid = (shift: number): Point => (fit ? [centre[0] + fit.n[0] * shift, centre[1] + fit.n[1] * shift] : centre);

  const crosses = (shift: number): boolean => {
    const box = houseBox(specAt(slid(shift), size));
    for (let i = 0; i <= PROBES_X; i++) {
      for (let j = 0; j <= PROBES_Y; j++) {
        const m = inverse(sheet, box.x0 + ((box.x1 - box.x0) * i) / PROBES_X, box.y0 + ((box.y1 - box.y0) * j) / PROBES_Y);
        if (streets.covers(m[0], m[1])) return true;
      }
    }
    return false;
  };

  const onFirm = (moved: Point, s: number): boolean => {
    const box = houseBox(specAt(moved, s));
    for (let i = 0; i <= PROBES_X; i++) {
      for (let j = 0; j <= PROBES_Y; j++) {
        const m = inverse(sheet, box.x0 + ((box.x1 - box.x0) * i) / PROBES_X, box.y0 + ((box.y1 - box.y0) * j) / PROBES_Y);
        if (never?.covers(m[0], m[1])) return true;
      }
    }
    return false;
  };

  let shift = 0;
  if (fit && crosses(0)) {
    const reach = 0.85 * fit.depth;
    // A crowd shrinks a house once at most: many small ones are the specks this pass is here to avoid.
    const shrinks = level === 0 ? SHRINKS : SHRINKS.slice(0, 1);
    for (let pass = 0; pass < shrinks.length + 1; pass++) {
      shift = 0;
      while (shift <= reach && crosses(shift)) shift += SLIDE_STEP;
      if (shift <= reach) break;
      shift = reach;
      if (pass < shrinks.length) size *= shrinks[pass];
    }
  }
  // Never out of the lot it was built on, whatever the street said.
  while (fit && lot && shift > 0 && !pointInRing(lot.ring, slid(shift)[0], slid(shift)[1])) shift = Math.max(0, shift - SLIDE_STEP);
  // A crowd's house that will not clear a street, an avenue or a wall goes to the wash: they are the lines the blocks hang on.
  if (never && fit && (onFirm(slid(shift), size) || crosses(shift))) return null;
  return { spec: specAt(slid(shift), size), at: slid(shift) };
}

const LANDMARK_KIND: Record<string, HouseKind | undefined> = { temple: "church", keep: "keep", mill: "mill", hall: "hall", guildhall: "hall" };

function landmarkStanding(landmark: Landmark, sheet: Sheet, culture: Culture, decline: Decline, harm: DrawInput["harm"], out: Standing[]): void {
  const stage0 = landmark.stages[0];
  const where = harm && { harm, at: landmark.at };
  const burnt = burntAt({ harm }, landmark.at[0], landmark.at[1]);
  /** The building as fire, flood or its fall has left it: gutted or breached, never a shell, or standing in water. */
  const asLeft = (standing: Standing, spec: HouseSpec): Standing => {
    if (burnt) return fallenStanding(standing, spec, "breached", false, "burned");
    const left = landmarkFalls(decline, landmark.id) ? fallenStanding(standing, spec, "breached") : standing;
    return wetAt({ harm }, landmark.at[0], landmark.at[1]) ? awashStanding(left, spec) : left;
  };
  // The warehouses on a harbour's quay stand like any long building; the rest of the docks lies flat.
  if (landmark.kind === "docks") {
    for (const [i, part] of stage0.parts.filter((p) => p.role === "warehouse").entries()) {
      const at = ringCentroid(part.ring);
      const spec: HouseSpec = {
        kind: "hall",
        x: sheet.x(at[0]),
        y: sheet.y(at[1]),
        size: clamp(24 * sheet.k, 9, 40),
        side: direction(landmark.angle)[0] >= 0 ? 1 : -1,
        key: keyAt(at[0], at[1], 2),
        tone: 0.5,
        roof: "stone",
        door: 0,
        chimney: false,
        heavy: sheet.k < HEAVY_BELOW,
        culture,
        ...(!landmarkLit(decline, landmark.id, where) && { dark: true }),
      };
      const standing = houseStanding(spec, `landmark:${landmark.id}:${i}`, at, true);
      out.push(asLeft(standing, spec));
    }
    return;
  }
  const kind = LANDMARK_KIND[landmark.kind];
  if (!kind) return;
  const main = stage0.parts[0];
  const centre = ringCentroid(main.ring);
  const [p, q] = main.ridge;
  const long = Math.sqrt((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]));
  const heavy = sheet.k < HEAVY_BELOW;
  // Among a crowd of roofs the great buildings have to stand a head above the houses.
  const least = kind === "church" ? (heavy ? 44 : 26) : heavy ? 32 : 18;
  const size = clamp(long * 1.2 * sheet.k, least, 52);
  const [cos] = direction(landmark.angle);
  // A fallen landmark is dark, and in a thinning town the rest are dim like its houses; `dark` is read as the house is drawn.
  const dark = !landmarkLit(decline, landmark.id, where);
  const spec: HouseSpec = {
    kind,
    x: sheet.x(centre[0]),
    y: sheet.y(centre[1]) + 0.15 * size,
    size,
    side: cos >= 0 ? 1 : -1,
    key: keyAt(landmark.at[0], landmark.at[1], 2),
    tone: kind === "keep" ? 0.6 : 0.7,
    roof: kind === "keep" ? "stone" : "rubric",
    door: 0,
    chimney: false,
    heavy,
    culture,
    ...(dark && { dark: true }),
  };
  const standing = houseStanding(spec, `landmark:${landmark.id}`, centre, true);
  // A fallen landmark is the same building with a breach in it, never a shell: a church keeps its tower.
  out.push(asLeft(standing, spec));
}

/** Towers stand thinned by the elder rule along their wall, so a wide view does not make a picket fence. */
function towerStandings(owner: string, centres: readonly Point[], level: MonkLevel, sheet: Sheet, decline: Decline | undefined, out: Standing[]): void {
  const width = clamp(8 * sheet.k, sheet.k < HEAVY_BELOW ? 11 : 5, 14);
  // Heavy towers are drawn wide, so they also keep five widths apart or a wall seen from far is all towers.
  const apart = Math.max(monkRadius(level) * 0.6, sheet.k < HEAVY_BELOW ? (5 * width) / sheet.k : 0);
  for (const [mx, my] of thin(centres, (at) => at, apart)) {
    if (!sheet.visible(mx, my, 20)) continue;
    // A fallen tower is not drawn: the wall's own broken run is what the eye reads, and a missing tower is a gap in it.
    if (towerFalls(decline, mx, my)) continue;
    out.push(towerStanding(`tower:${owner}:${quantise(mx)}_${quantise(my)}`, [mx, my], sheet.x(mx), sheet.y(my), width, keyAt(mx, my, 3), sheet.k < HEAVY_BELOW));
  }
}

/** A palisade has neither towers nor gatehouses: its stakes and posts are the ground pass's. */
function wallStandings(wall: Wall, level: MonkLevel, sheet: Sheet, decline: Decline | undefined, out: Standing[]): void {
  if (wall.kind !== "stone") return;
  towerStandings(wall.id, wall.towers, level, sheet, decline, out);
  const gate = clamp(23 * sheet.k, sheet.k < HEAVY_BELOW ? 34 : 15, 44);
  for (const gateAt of wall.gates) {
    const [mx, my] = gateAt.at;
    if (!sheet.visible(mx, my, 30)) continue;
    out.push(gatehouseStanding(`gate:${wall.id}:${quantise(mx)}_${quantise(my)}`, gateAt.at, sheet.x(mx), sheet.y(my), gate, keyAt(mx, my, 4), sheet.k < HEAVY_BELOW));
  }
}

/** The trees that stand alone; the woods are massed with the ground, in every hand (`inkWoods`). */
function treeStandings(input: DrawInput, out: Standing[]): void {
  const { town, sheet, culture } = input;
  const { trees } = town.outskirts;
  for (let i = 0; i < trees.length; i += TREE_STRIDE) {
    const [x, y] = [trees[i], trees[i + 1]];
    const kind = TREE_KINDS[trees[i + 5]];
    if (kind === "wood" || !sheet.visible(x, y, 12)) continue;
    const rs = trees[i + 2] * sheet.k * crownScale(culture, sheet.seed, x, y);
    const mode: TreeMode = rs < CROWN && kind === "lone" ? "speck" : "whole";
    const id = `tree:${quantise(x)}_${quantise(y)}`;
    if (input.harm) {
      if (input.decline === "abandoned" && wetAt(input, x, y)) continue;
      if (charredAt(input, x, y)) {
        out.push(charStanding(id, [x, y], sheet.x(x), sheet.y(y), Math.max(1.4, rs), keyAt(x, y, 5)));
        continue;
      }
    }
    out.push(treeStanding(id, [x, y], sheet.x(x), sheet.y(y), rs, keyAt(x, y, 5), mode));
  }
}

function byFoot(a: Standing, b: Standing): number {
  return a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** How many elder distances of ground without a standing house are bare enough to take a stand-in. */
const BARE = 1.75;
/**
 * The same inside the walls, where the old core is built closest and its narrow streets refuse the most elders: at the
 * open country's measure a walled city read half as built as its own suburbs.
 */
const WALLED_BARE = 1;
/** The sizes a stand-in is tried at, of a crowd's house. */
const STAND_IN_SCALES = [1, 0.75, 0.55, 0.4] as const;

/**
 * An elder that cannot clear a street leaves its neighbourhood to the next oldest house there that can, or an old
 * core of wide streets is left bare.
 */
function standIns(
  houses: readonly { building: Building; at: Point }[],
  failed: readonly Point[],
  apart: number,
  place: (building: Building, scale: number) => Placement | null,
  standing: Map<string, Placement>,
  walled: (at: Point) => boolean,
): void {
  const cell = (v: number) => Math.floor(v / (BARE * apart));
  const file = <T>(cells: Map<string, T[]>, at: Point, item: T) => {
    const key = `${cell(at[0])},${cell(at[1])}`;
    const list = cells.get(key);
    if (list) list.push(item);
    else cells.set(key, [item]);
  };
  const near = <T>(cells: Map<string, T[]>, [x, y]: Point): T[] => {
    const out: T[] = [];
    for (let cx = cell(x) - 1; cx <= cell(x) + 1; cx++) {
      for (let cy = cell(y) - 1; cy <= cell(y) + 1; cy++) out.push(...(cells.get(`${cx},${cy}`) ?? []));
    }
    return out;
  };
  const within = ([ax, ay]: Point, [bx, by]: Point, times = 1) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by) < times * times * apart * apart;

  const open = new Map<string, Point[]>();
  for (const at of failed) file(open, at, at);
  const taken = new Map<string, Point[]>();
  for (const { building, at } of houses) if (standing.has(building.id)) file(taken, at, at);
  const inGap = houses.filter(({ at }) => near(open, at).some((gap) => within(gap, at)));
  // Whole houses first; a neighbourhood whose streets leave room for none gets a smaller one.
  for (const scale of STAND_IN_SCALES) {
    for (const { building, at } of inGap) {
      // Only where the ground is bare, not wherever one more house would fit: the elders' density is the hand's.
      if (standing.has(building.id) || near(taken, at).some((other) => within(other, at, walled(at) ? WALLED_BARE : BARE))) continue;
      const placed = place(building, scale);
      if (!placed) continue;
      standing.set(building.id, placed);
      file(taken, at, at);
    }
  }
}

/** What the monk stands and what it washes: every house in view is exactly one of the two. */
export interface MonkPlan {
  level: MonkLevel;
  /** Everything that stands, in the order it is drawn. */
  things: Standing[];
  /** The houses in view that do not stand: the elders' neighbours and any elder that could not clear an avenue or a wall. */
  washed: Building[];
}

/** Everything that stands, and the houses that are only washed, in view. */
export function planTown(input: DrawInput): MonkPlan {
  const { town, sheet, t } = input;
  const level = monkLevel(town.dwellingBorn.length);
  const crowd = monkCrowd(town.dwellingBorn.length);
  const elders = selectElders(town.buildings, level, sheet.seed);
  const lots = new Map(town.lots.map((lot) => [lot.id, lot]));
  const streets = streetsOf(town, t, level > 0, sheet.k, KEPT_CLEAR, false);
  const never = level > 0 ? streetsOf(town, t, true, sheet.k, AVENUE, true) : null;
  const out: Standing[] = [];
  const washed: Building[] = [];
  const housed: { building: Building; size: number }[] = [];

  const place = (building: Building, scale = 1): Placement | null =>
    placeHouse(building, lots.get(building.lot), streets, never, level, crowd, sheet, input.hand.wobble, input.culture, input.decline, input, scale);
  const inView = ({ parts }: Building, at: Point) => sheet.visible(at[0], at[1], 25) || sheet.visible(parts[0].ring[0][0], parts[0].ring[0][1], 40);
  const standing = new Map<string, Placement>();
  const failed: Point[] = [];
  for (const building of town.buildings) {
    const at = houseCentre(building);
    if (!sheet.visible(at[0], at[1], 25) || (elders && !elders.has(building.id))) continue;
    const placed = place(building);
    if (placed) standing.set(building.id, placed);
    else failed.push(at);
  }
  const rings = town.walls.map((wall) => wall.runs.flat());
  const walled = ([x, y]: Point) => rings.some((ring) => pointInRing(ring, x, y));
  if (failed.length) standIns(byAge(town.buildings, sheet.seed), failed, monkRadius(level), place, standing, walled);

  for (const building of town.buildings) {
    const placed = standing.get(building.id);
    if (placed) {
      const house = houseStanding(placed.spec, `house:${building.id}`, placed.at);
      const state = input.decline ? houseState(input.decline, building.id, houseWhere(input, building)) : "whole";
      const hurt = houseHurt(input, building);
      const flooded = hurt === "awash" || (hurt === "drowned" && state === "whole");
      out.push(state !== "whole" ? fallenStanding(house, placed.spec, state, frostOf(input), hurt) : flooded ? awashStanding(house, placed.spec) : house);
      housed.push({ building, size: placed.spec.size });
    }
    // An elder that will not clear an avenue or a wall joins the wash: left out of both, its frontage read as empty ground.
    else if (inView(building, houseCentre(building))) washed.push(building);
  }
  for (const landmark of town.landmarks) {
    if (!sheet.visible(landmark.at[0], landmark.at[1], landmark.radius + 20)) continue;
    landmarkStanding(landmark, sheet, input.culture, input.decline, input.harm, out);
    const fence = landmark.stages[0].enclosure;
    if (fence?.kind === "curtain") towerStandings(landmark.id, fence.towers, level, sheet, undefined, out);
  }
  // Under the fire cause stone towers stand, in the burn and out of it.
  for (const wall of town.walls) wallStandings(wall, level, sheet, input.harm?.cause === "fire" ? undefined : input.decline, out);
  treeStandings(input, out);
  yardStandings(input, housed, out);
  return { level, things: out.sort(byFoot), washed };
}

/** Everything that stands, in the order it is drawn: by its foot, back to front. */
export function standingLayout(input: DrawInput): Standing[] {
  return planTown(input).things;
}

/** The plan of every house that does not stand, as one wash: the mass of a block under the few drawn standing. */
function washUnstanding(input: DrawInput, washed: readonly Building[]): void {
  const { sheet, hand, brush } = input;
  const rings: Float32Array[] = [];
  const burnt: Float32Array[] = [];
  const wet: Float32Array[] = [];
  for (const building of washed) {
    const hurt = houseHurt(input, building);
    // A scorched house is still a house from here; a burned one is black, a flooded one is under the water's colour.
    (hurt === "burned" ? burnt : hurt === "drowned" || hurt === "awash" ? wet : rings).push(sheet.ring(building.parts[0].ring, hand.wobble));
  }
  if (rings.length) brush.wash(shapeOf(rings, true), { id: "standing-plan", pigment: "earth", strength: 0.55, key: keyAt(0, 0, 8) });
  if (burnt.length) brush.wash(shapeOf(burnt, true), { id: "standing-plan:char", pigment: "shadow", strength: 0.45, key: keyAt(0, 0, 9) });
  if (wet.length) brush.wash(shapeOf(wet, true), { id: "standing-plan:wet", pigment: "water", strength: 0.75, key: keyAt(0, 0, 10) });
}

/** What lies flat under the standing pass: mounds, enclosures, quays and wells. */
function groundOf(input: DrawInput, sink: OpSink, plan: MonkPlan): void {
  const { town, sheet, hand, pen, brush } = input;
  const weight = (w: Weight, key: number, extra: number, more: Partial<PenStroke> = {}): PenStroke => ({
    id: "standing-ground",
    weight: w,
    key: key ^ extra,
    ...more,
  });
  if (plan.level >= 1) {
    for (const block of town.blocks) {
      const [cx, cy] = ringCentroid(block.ring);
      if (!sheet.visible(cx, cy, 40)) continue;
      // The mass of a block would lie over the ash or the water.
      if (burntAt(input, cx, cy) || wetAt(input, cx, cy)) continue;
      brush.wash(shapeOf([sheet.ring(block.ring, hand.wobble)], true), { id: "standing-block", pigment: "earth", strength: 0.35, key: keyAt(cx, cy, 6) });
    }
    washUnstanding(input, plan.washed);
  }
  for (const landmark of town.landmarks) {
    const stage0 = landmark.stages[0];
    const [mx, my] = landmark.at;
    if (!sheet.visible(mx, my, landmark.radius + 60)) continue;
    const key = keyAt(mx, my, 7);
    if (stage0.mound) {
      const [x, y] = [sheet.x(mx), sheet.y(my)];
      const r = stage0.mound * sheet.k;
      for (let i = 0; i < 52; i++) {
        const [cos, sin] = direction((i * 2 * Math.PI) / 52);
        pen.tick(x + cos * r * 0.55, y + sin * r * 0.55, x + cos * r * 0.98, y + sin * r * 0.98, weight(0, key, 10 + i, { alpha: 0.55 }));
      }
    }
    const fence = stage0.enclosure;
    if (fence) {
      const style = fence.kind === "curtain" ? "stone" : fence.kind;
      inkWall(input, sink, { id: `enclosure:${landmark.id}`, runs: [fence.ring], closed: true, centre: landmark.at }, style);
    }
    if (landmark.kind === "docks" || landmark.kind === "well") {
      for (const part of stage0.parts.filter((p) => p.role !== "warehouse")) {
        const ring = sheet.ring(part.ring, hand.wobble);
        brush.wash(shapeOf([ring], true), { id: "standing-flat", pigment: "stone", strength: 0.4, key });
        pen.edges(ring, true, weight(2, key, 3));
      }
    }
  }
}

function pendingGrid(): { overlaps(box: Box): boolean; add(box: Box): void; clear(): void } {
  const cells = new Map<number, Box[]>();
  const span = (lo: number, hi: number): number[] => {
    const out: number[] = [];
    for (let c = Math.floor(lo / 16); c <= Math.floor(hi / 16); c++) out.push(c);
    return out;
  };
  const key = (cx: number, cy: number) => cx * 100003 + cy;
  return {
    overlaps: (box) =>
      span(box.x0, box.x1).some((cx) =>
        span(box.y0, box.y1).some((cy) =>
          (cells.get(key(cx, cy)) ?? []).some((o) => o.x0 < box.x1 && o.x1 > box.x0 && o.y0 < box.y1 && o.y1 > box.y0),
        ),
      ),
    add: (box) => {
      for (const cx of span(box.x0, box.x1)) {
        for (const cy of span(box.y0, box.y1)) {
          const list = cells.get(key(cx, cy));
          if (list) list.push(box);
          else cells.set(key(cx, cy), [box]);
        }
      }
    },
    clear: () => cells.clear(),
  };
}

/** Each lit window as a warm rectangle with a soft glow about it. */
function litMarks(sink: OpSink, rects: readonly number[], mood: MoodSpec): void {
  if (!rects.length) return;
  const paths: number[][] = [];
  const glow: number[] = [];
  for (let i = 0; i < rects.length; i += 8) {
    paths.push(rects.slice(i, i + 8));
    glow.push((rects[i] + rects[i + 2]) / 2, (rects[i + 1] + rects[i + 5]) / 2, rects[i + 2] - rects[i]);
  }
  lightGlow(sink, glow, mood);
  sink.push("ink", { t: "fill", shape: shapeOf(paths, true), rgb: mood.lit.window, alpha: 0.95 });
}

/**
 * Draws the standing town: back to front, each footprint lifted off the ink first. Things whose boxes do
 * not touch share one batch of ink, so a city of thousands is a few hundred ops, not thousands.
 */
export function inkStanding(input: DrawInput, sink: OpSink): { standing: number } {
  const { sheet, hand, pen, brush, furniture, mood } = input;
  const plan = planTown(input);
  const windows: number[] = [];
  const kit: Kit = {
    pen,
    brush,
    furniture,
    hand,
    mood,
    seed: sheet.seed,
    lit: (x0, y0, x1, y1) => {
      windows.push(x0, y0, x1, y0, x1, y1, x0, y1);
    },
  };
  groundOf(input, sink, plan);
  pen.flush(sink, "ink");

  const { things } = plan;
  const pending = pendingGrid();
  const lift: number[][] = [];
  const flush = () => {
    if (lift.length) sink.push("ink", { t: "fill", shape: shapeOf(lift, true), rgb: hand.paperRgb, alpha: 1, erase: true });
    lift.length = 0;
    pen.flush(sink, "ink");
    // The windows go over the walls they light, and under what stands in front: the next batch lifts them.
    litMarks(sink, windows, mood);
    windows.length = 0;
    pending.clear();
  };
  for (const thing of things) {
    if (pending.overlaps(thing.box)) flush();
    pending.add(thing.box);
    lift.push(...thing.erase);
    thing.draw(kit);
  }
  flush();
  brush.flush(sink);
  return { standing: things.length };
}
