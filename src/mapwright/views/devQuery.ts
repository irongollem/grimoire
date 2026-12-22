/*
 * The dev page's address (#1456): every control is a query parameter, so a headless browser can ask for any
 * town in any hand. A value that cannot be read falls back to its default.
 */
import { MAX_SOULS, MIN_SOULS, clamp } from "@/mapwright/lib/town/params";
import {
  CULTURES,
  DECLINES,
  DECLINE_CAUSES,
  type DeclineCause,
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
import {
  DEFAULT_BROKEN,
  DEFAULT_CONTESTED,
  DEFAULT_GROWTH,
  DEFAULT_LAND_CLIMATE,
  DEFAULT_LANDMASS,
  DEFAULT_REALMS,
  DEFAULT_RUGGED,
  DEFAULT_SETTLED,
  DEFAULT_WET,
  DEFAULT_WOODED,
  DEFAULT_ZONING,
  MAX_REALMS,
  MIN_REALMS,
  LAND_CLIMATES,
  ZONINGS,
  type LandClimate,
  type LandPinKind,
  type Zoning,
} from "@/mapwright/public/land";
import { parseLandMapRecipe } from "@/mapwright/public/landRecipe";
import { parsePlaceRecipe } from "@/mapwright/public/placeRecipe";
import type { LandStrokeKind, Pin, Scar, Stroke, View } from "@/mapwright/public/types";

export const GRIDS = ["hands", "sizes"] as const;
export type Grid = (typeof GRIDS)[number];

export const UNITS: readonly MapUnits[] = ["feet", "metres"];

export const MAKERS = ["town", "land"] as const;
export type Maker = (typeof MAKERS)[number];

export interface DevState {
  /** Which generator the bench draws. The land's own settings follow `view`; the town's are the ones above them. */
  maker: Maker;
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
  cause?: DeclineCause;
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
  landmass: number;
  broken: number;
  climate: LandClimate;
  /** The year, 0..1. */
  growth: number;
  zoning: Zoning;
  /** How built up, how rugged, how wet, how wooded the land is: 0..1, the panel's four dials. */
  settled: number;
  rugged: number;
  wet: number;
  wooded: number;
  /** How many realms at most, MIN_REALMS..MAX_REALMS. */
  realms: number;
  /** How fought over the borders were, 0..1; 0 (the default here) is no history. */
  contested: number;
  strokes: Stroke<LandStrokeKind>[];
  pins: Pin<LandPinKind>[];
  /** The town's painted burns and floods. */
  scars: Scar[];
}

/** What only the town reads: left out of a land's address, as the land's settings are left out of a town's. */
const TOWN_ONLY: readonly (keyof DevState)[] = ["pop", "order", "sprawl", "fort", "green", "grid", "scars"];
const LAND_ONLY: readonly (keyof DevState)[] = ["landmass", "broken", "climate", "growth", "zoning", "settled", "rugged", "wet", "wooded", "realms", "contested", "strokes", "pins"];

export const DEFAULT_STATE: DevState = {
  maker: "town",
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
  landmass: DEFAULT_LANDMASS,
  broken: DEFAULT_BROKEN,
  climate: DEFAULT_LAND_CLIMATE,
  growth: DEFAULT_GROWTH,
  zoning: DEFAULT_ZONING,
  settled: DEFAULT_SETTLED,
  rugged: DEFAULT_RUGGED,
  wet: DEFAULT_WET,
  wooded: DEFAULT_WOODED,
  realms: DEFAULT_REALMS,
  contested: DEFAULT_CONTESTED,
  strokes: [],
  pins: [],
  scars: [],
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

/** A whole number of realms; one that cannot be read is the default, one out of range is the nearest end. */
function realmsOf(value: QueryValue, fallback: number): number {
  const n = number(value);
  return n === null ? fallback : clamp(Math.round(n), MIN_REALMS, MAX_REALMS);
}

function flag(value: QueryValue, fallback: boolean): boolean {
  const raw = text(value);
  if (raw === "1") return true;
  return raw === "0" ? false : fallback;
}

/** A preset's name, or "north,south". */
function climateOf(value: QueryValue): LandClimate {
  const raw = text(value);
  const named = (Object.keys(LAND_CLIMATES) as (keyof typeof LAND_CLIMATES)[]).find((name) => name === raw);
  if (named) return { ...LAND_CLIMATES[named] };
  const [north, south, ...more] = raw?.split(",").map(Number) ?? [];
  return more.length === 0 && Number.isFinite(north) && Number.isFinite(south)
    ? { north: clamp(north, 0, 1), south: clamp(south, 0, 1) }
    : { ...DEFAULT_LAND_CLIMATE };
}

function climateText(climate: LandClimate): string | null {
  const same = (a: LandClimate, b: LandClimate) => a.north === b.north && a.south === b.south;
  if (same(climate, DEFAULT_LAND_CLIMATE)) return null;
  const named = (Object.keys(LAND_CLIMATES) as (keyof typeof LAND_CLIMATES)[]).find((name) => same(climate, LAND_CLIMATES[name]));
  return named ?? `${climate.north},${climate.south}`;
}

/** The land recipe's own reader checks every shape and limit; the bench only gives the parts ids. */
function landPartsOf(strokes: unknown, pins: unknown) {
  const kept = parseLandMapRecipe({ maker: "land", land: { seed: 0, strokes, pins } })?.land;
  return { strokes: kept?.strokes ?? [], pins: kept?.pins ?? [] };
}

/** The town recipe's own reader checks every shape and limit, as the land's does for its strokes. */
function scarsOf(strokes: unknown[]): Scar[] {
  return parsePlaceRecipe({ maker: "town", town: { seed: 0 }, scars: strokes })?.scars ?? [];
}

/** A JSON list of { kind, radius, paths }. */
function strokesOf(value: QueryValue): unknown[] {
  try {
    const parsed: unknown = JSON.parse(text(value) ?? "[]");
    return Array.isArray(parsed) ? parsed.map((stroke, i) => ({ ...(stroke as object), id: `s${i}` })) : [];
  } catch {
    return [];
  }
}

/** "capital:x:y;ruin:x:y". */
function pinsOf(value: QueryValue): unknown[] {
  return (text(value)?.split(";") ?? []).map((part, i) => {
    const [kind, x, y] = part.split(":");
    return { id: `p${i}`, kind, x: Number(x), y: Number(y) };
  });
}

export function parseDevQuery(query: Record<string, QueryValue>): DevState {
  const d = DEFAULT_STATE;
  const seed = number(query.seed);
  const pop = number(query.pop);
  const order = number(query.order);
  const ratio = number(query.ratio);
  const parts = landPartsOf(strokesOf(query.strokes), pinsOf(query.pins));
  return {
    maker: oneOf(query.maker, MAKERS) ?? d.maker,
    landmass: unit(query.landmass, d.landmass),
    broken: unit(query.broken, d.broken),
    climate: climateOf(query.climate),
    growth: unit(query.growth, d.growth),
    zoning: oneOf(query.zoning, ZONINGS) ?? d.zoning,
    settled: unit(query.settled, d.settled),
    rugged: unit(query.rugged, d.rugged),
    wet: unit(query.wet, d.wet),
    wooded: unit(query.wooded, d.wooded),
    realms: realmsOf(query.realms, d.realms),
    contested: unit(query.contested, d.contested),
    strokes: parts.strokes,
    pins: parts.pins,
    scars: scarsOf(strokesOf(query.scars)),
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
    cause: oneOf(query.cause, DECLINE_CAUSES) ?? undefined,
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
  const skipped = state.maker === "land" ? TOWN_ONLY : LAND_ONLY;
  for (const key of Object.keys(DEFAULT_STATE) as (keyof DevState)[]) {
    const value = state[key];
    if (value === null || value === DEFAULT_STATE[key] || skipped.includes(key)) continue;
    if (key === "climate" || key === "strokes" || key === "pins" || key === "scars") continue;
    if (key === "view") {
      if (state.view) out.view = [state.view.cx, state.view.cy, state.view.width].join(",");
    } else out[key] = typeof value === "boolean" ? (value ? "1" : "0") : String(value);
  }
  // `cause` is absent from the defaults, so the walk above never meets it.
  if (state.cause) out.cause = state.cause;
  const painted = (list: Stroke<LandStrokeKind>[] | Scar[]) => JSON.stringify(list.map(({ kind, radius, paths }) => ({ kind, radius, paths })));
  if (state.maker === "town" && state.scars.length) out.scars = painted(state.scars);
  if (state.maker === "land") {
    const climate = climateText(state.climate);
    if (climate) out.climate = climate;
    if (state.strokes.length) {
      out.strokes = painted(state.strokes);
    }
    if (state.pins.length) out.pins = state.pins.map((pin) => `${pin.kind}:${pin.x}:${pin.y}`).join(";");
  }
  return out;
}
