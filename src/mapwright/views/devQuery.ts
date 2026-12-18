/*
 * The dev page's address (#1456): every control is a query parameter, so a headless browser can ask for any
 * town in any hand. A value that cannot be read falls back to its default.
 */
import { MAX_SOULS, MIN_SOULS, clamp } from "@/mapwright/lib/town/params";
import {
  CULTURES,
  DECLINES,
  DEFAULT_CULTURE,
  DEFAULT_DECLINE,
  DEFAULT_MOOD,
  HANDS,
  LIGHTS,
  PAINTS,
  SEASONS,
  WATER_KINDS,
  type Culture,
  type Decline,
  type Hand,
  type Light,
  type MapUnits,
  type Paint,
  type Season,
  type WaterKind,
} from "@/mapwright/public/ink";
import type { View } from "@/mapwright/public/types";

export const GRIDS = ["hands", "sizes"] as const;
export type Grid = (typeof GRIDS)[number];

export const UNITS: readonly MapUnits[] = ["feet", "metres"];

export interface DevState {
  seed: number;
  pop: number;
  /** null lets the generator choose. */
  order: number | null;
  sprawl: number;
  fort: number;
  green: number;
  hand: Hand;
  paint: Paint;
  /** The builders' culture. */
  culture: Culture;
  /** How far the place has fallen. */
  decline: Decline;
  /** The mood, as three fields so each is one address parameter. */
  light: Light;
  season: Season;
  water: WaterKind;
  units: MapUnits;
  /** null is the screen's own pixel ratio. */
  ratio: number | null;
  labels: boolean;
  furniture: boolean;
  bare: boolean;
  grid: Grid | null;
  /** The part of the map on the sheet, in metres; null is the generator's own framing. */
  view: View | null;
}

export const DEFAULT_STATE: DevState = {
  seed: 1456,
  pop: 2800,
  order: null,
  sprawl: 0.5,
  fort: 0.5,
  green: 0.5,
  hand: "surveyor",
  paint: "watercolour",
  culture: DEFAULT_CULTURE,
  decline: DEFAULT_DECLINE,
  light: DEFAULT_MOOD.light,
  season: DEFAULT_MOOD.season,
  water: DEFAULT_MOOD.water,
  units: "feet",
  ratio: null,
  labels: true,
  furniture: true,
  bare: false,
  grid: null,
  view: null,
};

export const POPULATION_PRESETS: readonly number[] = [90, 600, 2800, 7200, 20000, MAX_SOULS].filter(
  (souls, i, all) => souls <= MAX_SOULS && all.indexOf(souls) === i,
);

type QueryValue = string | null | (string | null)[] | undefined;

function text(value: QueryValue): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first === undefined || first === "" ? null : first;
}

function number(value: QueryValue): number | null {
  const raw = text(value);
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function oneOf<T extends string>(value: QueryValue, allowed: readonly T[]): T | null {
  const raw = text(value);
  return allowed.find((a) => a === raw) ?? null;
}

/** "cx,cy,width". */
function viewOf(value: QueryValue): View | null {
  const parts = text(value)?.split(",").map(Number) ?? [];
  const [cx, cy, width] = parts;
  return parts.length === 3 && parts.every(Number.isFinite) && width > 0 ? { cx, cy, width } : null;
}

function unit(value: QueryValue, fallback: number): number {
  const n = number(value);
  return n === null ? fallback : clamp(n, 0, 1);
}

function flag(value: QueryValue, fallback: boolean): boolean {
  const raw = text(value);
  if (raw === "1") return true;
  return raw === "0" ? false : fallback;
}

export function parseDevQuery(query: Record<string, QueryValue>): DevState {
  const d = DEFAULT_STATE;
  const seed = number(query.seed);
  const pop = number(query.pop);
  const order = number(query.order);
  const ratio = number(query.ratio);
  return {
    seed: seed !== null && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? seed : d.seed,
    pop: pop === null ? d.pop : Math.round(clamp(pop, MIN_SOULS, MAX_SOULS)),
    order: order === null ? null : clamp(order, 0, 1),
    sprawl: unit(query.sprawl, d.sprawl),
    fort: unit(query.fort, d.fort),
    green: unit(query.green, d.green),
    hand: oneOf(query.hand, HANDS) ?? d.hand,
    paint: oneOf(query.paint, PAINTS) ?? d.paint,
    culture: oneOf(query.culture, CULTURES) ?? d.culture,
    decline: oneOf(query.decline, DECLINES) ?? d.decline,
    light: oneOf(query.light, LIGHTS) ?? d.light,
    season: oneOf(query.season, SEASONS) ?? d.season,
    water: oneOf(query.water, WATER_KINDS) ?? d.water,
    units: oneOf(query.units, UNITS) ?? d.units,
    ratio: ratio === null || ratio <= 0 ? null : clamp(ratio, 0.5, 4),
    labels: flag(query.labels, d.labels),
    furniture: flag(query.furniture, d.furniture),
    bare: flag(query.bare, d.bare),
    grid: oneOf(query.grid, GRIDS),
    view: viewOf(query.view),
  };
}

/** Only what differs from the default, so an address says what is special about it. */
export function serialiseDevQuery(state: DevState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(DEFAULT_STATE) as (keyof DevState)[]) {
    const value = state[key];
    if (value === null || value === DEFAULT_STATE[key]) continue;
    if (typeof value === "object") out[key] = [value.cx, value.cy, value.width].join(",");
    else out[key] = typeof value === "boolean" ? (value ? "1" : "0") : String(value);
  }
  return out;
}
