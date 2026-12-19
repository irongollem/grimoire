/*
 * The shape of a stored lock (#1456). A lock is machine-written and deep, and the generator walks all of it, so one
 * that is not whole is dropped rather than handed on. Lengths are metres from the town's centre.
 */
import type { TownLock } from "@/mapwright/public/town";
import type { Point } from "@/mapwright/public/types";

/** Far beyond any town's sheet, near enough that nothing the generator sizes from a position can run away. */
export const MAX_COORD = 20_000;
const MAX_ITEMS = 5_000;
const MAX_POINTS = 2_000;
const MAX_TREE_NUMBERS = 60_000;
export const MAX_TEXT = 200;

export type Guard = (v: unknown) => boolean;

export const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const isCoord = (v: unknown): v is number => isNumber(v) && v >= -MAX_COORD && v <= MAX_COORD;
export const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && isCoord(v[0]) && isCoord(v[1]);
export const isText = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_TEXT;

const list =
  (item: Guard, min = 0, max = MAX_ITEMS): Guard =>
  (v) =>
    Array.isArray(v) && v.length >= min && v.length <= max && v.every(item);

const shape =
  (fields: Record<string, Guard>): Guard =>
  (v) =>
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.entries(fields).every(([key, guard]) => guard((v as Record<string, unknown>)[key]));

const orNull =
  (guard: Guard): Guard =>
  (v) =>
    v === null || guard(v);

const optional =
  (guard: Guard): Guard =>
  (v) =>
    v === undefined || guard(v);

const ring = list(isPoint, 3, MAX_POINTS);
const line = list(isPoint, 1, MAX_POINTS);
const segment = list(isPoint, 2, 2);

const part = shape({ born: isNumber, ring, ridge: segment, role: isText });

const lot = shape({
  id: isText,
  born: isNumber,
  ring,
  frontage: segment,
  road: isText,
  block: orNull(isText),
  ward: orNull(isText),
  garden: orNull(shape({ born: isNumber, ring })),
});

const building = shape({
  id: isText,
  born: isNumber,
  lot: isText,
  use: isText,
  zone: isText,
  parts: list(part, 1),
  shade: isNumber,
});

const landmark = shape({
  id: isText,
  kind: isText,
  at: isPoint,
  angle: isNumber,
  radius: isCoord,
  pin: orNull(isText),
  stages: list(
    shape({
      born: isNumber,
      form: isText,
      parts: list(part),
      enclosure: optional(shape({ ring, kind: isText, towers: list(isPoint) })),
      mound: optional(isCoord),
    }),
    1,
  ),
});

const square = shape({ id: isText, stages: list(shape({ born: isNumber, kind: isText, ring }), 1) });

const road = shape({
  id: isText,
  way: isText,
  kind: isText,
  points: list(isPoint, 2, MAX_POINTS),
  since: list(list(isNumber, 0, MAX_POINTS), 4, 4),
});

const gate = shape({ at: isPoint, angle: isNumber, road: isText, pin: orNull(isText) });

const wall = shape({
  ring: isNumber,
  kind: isText,
  born: isNumber,
  runs: list(line),
  gates: list(gate),
  towers: list(isPoint),
});

const names: Guard = (v) =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every(list(shape({ born: isNumber, text: isText })));

const lock = shape({
  id: isText,
  ring,
  roads: list(road),
  lots: list(lot),
  buildings: list(building),
  landmarks: list(landmark),
  squares: list(square),
  trees: list(isNumber, 0, MAX_TREE_NUMBERS),
  walls: list(wall),
  names,
});

export function isLock(v: unknown): v is TownLock {
  return lock(v);
}
