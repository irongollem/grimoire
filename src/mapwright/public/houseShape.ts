/*
 * The shape of a pinned house (#1456, "Make this a place"). A house that is not whole is dropped, never repaired, and
 * the pin keeps its place and its link: the generator only meets sound houses, and a bad house cannot take the pin's
 * child place with it. Sizes are capped so a hand-edited file cannot blanket the sheet in one "house".
 */
import { isNumber, isPoint, isText } from "@/mapwright/public/lockShape";
import type { PinnedHouse, Point } from "@/mapwright/public/types";

/** A house with its wings. */
export const MAX_HOUSE_PARTS = 8;
/** Corners of a footprint or lot; a rectangle has four. */
export const MAX_HOUSE_RING = 24;
/** The widest a house, its lot and its croft may lie together: a manor with its grounds, no more. */
export const MAX_HOUSE_SPAN = 150;
/** The latest a house may be dated on the born clock; past 1 is a city beyond 20,000. */
export const MAX_HOUSE_BORN = 1.5;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);

/** A ring of corners that encloses some ground. */
function isRing(v: unknown): v is Point[] {
  if (!Array.isArray(v) || v.length < 3 || v.length > MAX_HOUSE_RING || !v.every(isPoint)) return false;
  let twice = 0;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) twice += v[j][0] * v[i][1] - v[i][0] * v[j][1];
  return twice !== 0;
}

const isPair = (v: unknown): v is [Point, Point] => Array.isArray(v) && v.length === 2 && isPoint(v[0]) && isPoint(v[1]);
const isOneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => (list as readonly unknown[]).includes(v);

/** The house as it is kept, or undefined when it is absent or not whole. */
export function parseHouse(raw: unknown): PinnedHouse | undefined {
  if (!isObject(raw) || !isObject(raw.lot)) return undefined;
  const { parts, lot } = raw;
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_HOUSE_PARTS) return undefined;
  if (!parts.every((p) => isObject(p) && isRing(p.ring) && isPair(p.ridge) && isText(p.role))) return undefined;
  if (!isRing(lot.ring) || !isPair(lot.frontage) || (lot.garden !== undefined && !isRing(lot.garden))) return undefined;
  if (!isOneOf(raw.use, ["house", "farm"] as const) || !isOneOf(raw.zone, ["core", "mid", "outer", "farm"] as const)) return undefined;
  if (!isNumber(raw.shade) || raw.shade < 0 || raw.shade > 1) return undefined;
  if (raw.born !== undefined && !(isNumber(raw.born) && raw.born >= 0 && raw.born <= MAX_HOUSE_BORN)) return undefined;
  const every = [...(parts as { ring: Point[] }[]).flatMap((p) => p.ring), ...(lot.ring as Point[]), ...((lot.garden as Point[] | undefined) ?? [])];
  const xs = every.map((p) => p[0]);
  const ys = every.map((p) => p[1]);
  if (Math.max(...xs) - Math.min(...xs) > MAX_HOUSE_SPAN || Math.max(...ys) - Math.min(...ys) > MAX_HOUSE_SPAN) return undefined;
  return {
    parts: (parts as { ring: Point[]; ridge: [Point, Point]; role: string }[]).map(({ ring, ridge, role }) => ({ ring, ridge, role })),
    lot: { ring: lot.ring as Point[], frontage: lot.frontage as [Point, Point], ...(lot.garden !== undefined && { garden: lot.garden as Point[] }) },
    use: raw.use as PinnedHouse["use"],
    zone: raw.zone as PinnedHouse["zone"],
    shade: raw.shade,
    ...(raw.born !== undefined && { born: raw.born as number }),
  };
}
