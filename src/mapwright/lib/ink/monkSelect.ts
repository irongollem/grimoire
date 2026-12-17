/*
 * Which houses the monk stands up (#1456). A town seen from far has more houses than a page has room for, so
 * from a wide view only the elders are drawn: the oldest house of every neighbourhood. The choice reads
 * metres, never pixels, and depends on nothing but the houses and their ages, so a town grown by a slider
 * keeps the elders it already had and only adds new ones.
 */
import { rand01, stage } from "@/mapwright/lib/hash";
import { ringCentroid } from "@/mapwright/lib/town/geom";
import { quantise } from "@/mapwright/lib/town/params";
import type { Building } from "@/mapwright/public/town";
import type { Point, Seed } from "@/mapwright/public/types";

const ELDER = stage("ink.monk.elder");

export type MonkLevel = 0 | 1 | 2 | 3 | 4 | 5;

/** Metres within which a younger house gives way to an elder, by level. Level 0 keeps every house. */
export const MONK_RADIUS: Readonly<Record<MonkLevel, number>> = { 0: 0, 1: 12, 2: 16, 3: 22, 4: 30, 5: 42 };

/** The widest view in metres each level serves. Each radius is about 17 sheet units at the middle of its range, less than a glyph is wide, so the roofs crowd. */
const MONK_WIDEST = [760, 1100, 1600, 2400, 3800] as const;

export function monkLevel(viewWidthMetres: number): MonkLevel {
  const level = MONK_WIDEST.findIndex((widest) => viewWidthMetres <= widest);
  return (level < 0 ? 5 : level) as MonkLevel;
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

interface Ranked {
  id: string;
  born: number;
  roll: number;
  at: Point;
}

/**
 * The ids of the houses that stand, or null when all do (level 0). Oldest first, ties broken by a roll keyed
 * by place and then by id, so the order does not depend on how the houses were listed. Each level thins the
 * survivors of the one before, so a wider view only ever drops houses.
 */
export function selectElders(buildings: readonly Building[], level: MonkLevel, seed: Seed): Set<string> | null {
  if (level === 0) return null;
  let survivors: Ranked[] = buildings.map((building) => {
    const at = houseCentre(building);
    return { id: building.id, born: building.born, roll: rand01(seed, ELDER, quantise(at[0]), quantise(at[1])), at };
  });
  survivors.sort((a, b) => a.born - b.born || a.roll - b.roll || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const step of [1, 2, 3, 4, 5] as const) {
    if (step > level) break;
    survivors = thin(survivors, (house) => house.at, MONK_RADIUS[step]);
  }
  return new Set(survivors.map((house) => house.id));
}
