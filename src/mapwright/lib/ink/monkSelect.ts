/*
 * Which houses the monk stands up (#1456). A town seen from far has more houses than a page has room for, so
 * from a big town only the elders are drawn: the oldest house of every neighbourhood. The choice reads
 * metres, never pixels or the view, and depends on nothing but the houses and their ages, so a town grown by a slider
 * keeps the elders it already had and only adds new ones.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { clamp, quantise } from "@/mapwright/lib/town/params";
import type { Building } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

const ELDER = stage("ink.monk.elder");

/**
 * How far apart the elders of a town stand follows the TOWN, never the view: a slider that grows the town may
 * only thin it, and the view width jumps whenever the frame is re-chosen (a house that stood would vanish with
 * it and come back a step later). The radius is a function of how many houses the town holds, which only grows;
 * it is cut into fine steps (`RATIO` apart) and each step thins the survivors of the one before, so across
 * the slider a house that is dropped never returns and a step costs only the few houses its small radius
 * change takes. Level 0 keeps every house.
 */
export type MonkLevel = number;

/** Metres of the first thinning step: below this, houses of a town do not crowd one another. */
const FIRST_RADIUS = 6;
/** Each step's radius over the one before. */
const RATIO = 1.012;
/**
 * The radius a small town's elders keep apart, the extra radius a huge town adds, and the size (houses) at which
 * half of that extra is reached. Measured (seeds 1456, 7, 99): the older curve (33 m * n / (n + 535)) rose so
 * fast between 424 and 1,090 houses that a city of 7,200 souls stood fewer houses than a town of 2,800 and its
 * outer blocks read as bare street grid beside the packed canvas; this one rises gently and still levels off.
 */
const BASE_RADIUS = 5.4;
const EXTRA_RADIUS = 17.5;
const HALF_AT = 1500;
/** The radius from which glyphs are drawn at the crowd's size. */
const CROWDED = 12;

/** The elder radius a town of `count` houses asks for: it rises steeply while a town is small and levels off in a city. */
function wantedRadius(count: number): number {
  return BASE_RADIUS + (EXTRA_RADIUS * count) / (count + HALF_AT);
}

/** Metres of a level's radius; 0 for level 0. */
export function monkRadius(level: MonkLevel): number {
  let r = 0;
  for (let step = 1; step <= level; step++) r = step === 1 ? FIRST_RADIUS : r * RATIO;
  return r;
}

/** How much of a crowd a town of `count` houses is: 0 while it keeps every house at its own size, 1 from a radius of `CROWDED` metres. */
export function monkCrowd(count: number): number {
  return clamp((wantedRadius(count) - FIRST_RADIUS) / (CROWDED - FIRST_RADIUS), 0, 1);
}

/** The level of a town of `count` houses: it never falls as the town grows. */
export function monkLevel(count: number): MonkLevel {
  const want = wantedRadius(count);
  let level = 0;
  while (monkRadius(level + 1) <= want) level++;
  return level;
}

/** Where the house stands: the centre of its first part. */
export function houseCentre(building: Building): Point {
  return ringCentroid(building.parts[0].ring);
}

/** Greedy in the given order: an item stays when no kept item is within `spacing` of it. */
export function thin<T>(items: readonly T[], at: (item: T) => Point, spacing: number): T[] {
  if (spacing <= 0) return [...items];
  const cells = new Map<string, Point[]>();
  const cell = (v: number) => Math.floor(v / spacing);
  const kept: T[] = [];
  for (const item of items) {
    const [x, y] = at(item);
    let crowded = false;
    for (let cx = cell(x) - 1; cx <= cell(x) + 1 && !crowded; cx++) {
      for (let cy = cell(y) - 1; cy <= cell(y) + 1 && !crowded; cy++) {
        crowded = (cells.get(`${cx},${cy}`) ?? []).some(([px, py]) => (px - x) * (px - x) + (py - y) * (py - y) < spacing * spacing);
      }
    }
    if (crowded) continue;
    kept.push(item);
    const key = `${cell(x)},${cell(y)}`;
    const cellList = cells.get(key);
    if (cellList) cellList.push([x, y]);
    else cells.set(key, [[x, y]]);
  }
  return kept;
}

/**
 * Houses oldest first, ties broken by a roll keyed by place and then by id, so the order does not depend on how
 * the houses were listed.
 */
export function byAge(buildings: readonly Building[], seed: Seed): { building: Building; at: Point }[] {
  return buildings
    .map((building) => {
      const at = houseCentre(building);
      return { building, at, roll: rand01(seed, ELDER, quantise(at[0]), quantise(at[1])) };
    })
    .sort((a, b) => a.building.born - b.building.born || a.roll - b.roll || (a.building.id < b.building.id ? -1 : a.building.id > b.building.id ? 1 : 0));
}

/**
 * The ids of the houses that stand, or null when all do (level 0). Oldest first (`byAge`). Each level thins the
 * survivors of the one before, so a wider view only ever drops houses.
 */
export function selectElders(buildings: readonly Building[], level: MonkLevel, seed: Seed): Set<string> | null {
  if (level === 0) return null;
  let survivors = byAge(buildings, seed).map(({ building, at }) => ({ id: building.id, at }));
  for (let step = 1; step <= level; step++) survivors = thin(survivors, (house) => house.at, monkRadius(step));
  return new Set(survivors.map((house) => house.id));
}
