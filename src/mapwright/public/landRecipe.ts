/*
 * What a place keeps of a generated land (#1456, story 10): the land beside `TownMapRecipe`, read field by field so
 * a recipe from a file or an import cannot hang or exhaust the generator. A new field on `LandRecipe` must be read
 * here or a reopened map loses it.
 */
import { clamp } from "@/mapwright/lib/town/params";
import {
  CULTURES,
  DECLINES,
  DECLINE_CAUSES,
  DEFAULT_DECLINE,
  DEFAULT_CULTURE,
  DEFAULT_MOOD,
  DEFAULT_HAND,
  PICKED_HANDS,
  LIGHTS,
  PAINTS,
  SEASONS,
  WATER_KINDS,
  type Culture,
  type Decline,
  type DeclineCause,
  type PickedHand,
  type Mood,
  type Paint,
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
  LAND_PIN_KINDS,
  LAND_SHEET,
  MAX_HOLD_CORNERS,
  MAX_HOLDS,
  MAX_REALMS,
  MIN_REALMS,
  ZONINGS,
  type LandEdit,
  type LandHold,
  type LandRecipe,
  type Zoning,
} from "@/mapwright/public/land";
import { isNumber, isText } from "@/mapwright/public/lockShape";
import { parsePrinted } from "@/mapwright/public/nameKey";
import { parsePainted, type Painted } from "@/mapwright/public/paintedShape";
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_RECIPE_STROKE_POINTS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
} from "@/mapwright/public/strokeLimits";
import { LAND_STROKES, type Pin, type Point, type Stroke, type View } from "@/mapwright/public/types";

export interface LandMapRecipe {
  maker: "land";
  hand: PickedHand;
  paint: Paint;
  mood: Mood;
  culture: Culture;
  /** How realms are drawn: a way to draw, never part of the model. */
  zoning: Zoning;
  /** How far gone the places are: a finish, never part of the model. */
  decline: Decline;
  /** Why it fell (`DECLINE_CAUSES`): absent is the plain decline. Kept with decline none, where it draws nothing. */
  declineCause?: DeclineCause;
  land: LandRecipe;
  /** A snapshot: the names lettered on the kept picture, as on a town. */
  printed?: string[];
  /** A snapshot: the view the kept picture was drawn with, as on a town. */
  keptView?: View;
  /** A snapshot: the AI painting on the kept picture, as on a town. */
  painted?: Painted;
}

const MAX_SEED = 4_294_967_295;
const MAX_PINS = 500;
const MAX_EDITS = 500;
const MAX_EDIT_NAME = 80;
/** A generated id: s (settlement), p (pass) or r (ruin), then its lattice node. */
const EDIT_ID = /^([spr])-(-?\d{1,4})-(-?\d{1,4})$/;
/** Metres: a little beyond the sheet, so a stroke may run off its edge and a stray point cannot size a grid. */
const MAX_LAND_COORD = 1.25 * LAND_SHEET.x1;
/** Metres: a brush the width of a continent. */
const MAX_LAND_STROKE_RADIUS = 200_000;

/**
 * What a brush costs to compile is its points times the area one point covers, so a recipe's cost is the sum of
 * points x (radius in km)^2. Measured: 500 strokes of 40 points at radius 200 km (8e8) took 13.4 s, and every slider
 * step pays it again; this budget (2.5e7) keeps a hostile recipe under about a second (6e7 measured 1.8 s under load). A drawing by hand is far below it
 * (a hundred points of 20 km is 4e4); strokes past the budget are dropped, as past the point limit.
 */
export const LAND_STROKE_COST_BUDGET = 25_000_000;
const strokeCost = (stroke: { radius: number; paths: readonly (readonly unknown[])[] }): number => {
  const km = Math.max(1, stroke.radius / 1000);
  return stroke.paths.reduce((sum, path) => sum + path.length, 0) * km * km;
};

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isOneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => (list as readonly unknown[]).includes(v);
/** A coordinate on a land's sheet, or near it: lands are hundreds of kilometres, far past a town's bound. */
export const isLandCoord = (v: unknown): v is number => isNumber(v) && Math.abs(v) <= MAX_LAND_COORD;
const isLandPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && isLandCoord(v[0]) && isLandCoord(v[1]);
const listOf = <T>(v: unknown, is: (item: unknown) => item is T, max: number): T[] => (Array.isArray(v) ? v.filter(is).slice(0, max) : []);

function isStroke(v: unknown): v is Stroke<LandRecipe["strokes"][number]["kind"]> {
  return (
    isObject(v) &&
    isText(v.id) &&
    isOneOf(v.kind, LAND_STROKES) &&
    isNumber(v.radius) &&
    v.radius > 0 &&
    v.radius <= MAX_LAND_STROKE_RADIUS &&
    Array.isArray(v.paths) &&
    v.paths.length <= MAX_PATHS &&
    v.paths.every((path) => Array.isArray(path) && path.length <= MAX_PATH_POINTS && path.every(isLandPoint)) &&
    v.paths.reduce((sum: number, path: unknown[]) => sum + path.length, 0) <= MAX_STROKE_POINTS
  );
}

function parseStrokes(raw: unknown) {
  let left = MAX_RECIPE_STROKE_POINTS;
  let budget = LAND_STROKE_COST_BUDGET;
  return listOf(raw, isStroke, MAX_STROKES).filter((stroke) => {
    left -= stroke.paths.reduce((sum, path) => sum + path.length, 0);
    budget -= strokeCost(stroke);
    return left >= 0 && budget >= 0;
  });
}

type LandPin = Pin<LandRecipe["pins"][number]["kind"]>;

/**
 * A land's pin is its id, kind, place and the child place it stands for: nothing else is kept (a town's `house` and
 * `angle`, a name, a stray key), and a `locationId` that is not text is dropped with the field, not the pin.
 */
function parsePin(v: unknown): LandPin | null {
  if (!isObject(v) || !isText(v.id) || !isOneOf(v.kind, LAND_PIN_KINDS) || !isLandCoord(v.x) || !isLandCoord(v.y)) return null;
  return { id: v.id, kind: v.kind, x: v.x, y: v.y, ...(isText(v.locationId) && { locationId: v.locationId }) };
}

/**
 * The DM's edits, one per generated id (the first wins). Gone carries nothing else; otherwise a name is required, a
 * settlement's tier is too, and a move must land on the sheet. Anything else drops the entry, never the recipe.
 */
function parseEdits(raw: unknown): LandEdit[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const edits: LandEdit[] = [];
  for (const entry of raw) {
    if (edits.length >= MAX_EDITS) break;
    if (!isObject(entry) || !isText(entry.of)) continue;
    const kind = EDIT_ID.exec(entry.of)?.[1];
    if (!kind || seen.has(entry.of)) continue;
    if (entry.gone === true) {
      seen.add(entry.of);
      edits.push({ of: entry.of, gone: true });
      continue;
    }
    const name = isText(entry.name) ? entry.name.trim() : "";
    if (name.length < 1 || name.length > MAX_EDIT_NAME) continue;
    const tier = entry.tier;
    if (kind === "s" && !(tier === 0 || tier === 1 || tier === 2 || tier === 3)) continue;
    seen.add(entry.of);
    edits.push({
      of: entry.of,
      name,
      ...(kind === "s" && (tier === 0 || tier === 1 || tier === 2 || tier === 3) && { tier }),
      ...(isLandPoint(entry.at) && { at: [entry.at[0], entry.at[1]] as Point }),
    });
  }
  return edits;
}

/** How many entries of `holds` are looked at: past this a list is noise, not a DM's work. */
const MAX_HOLDS_READ = 200;

/** A held stretch worth keeping: a text id and a ring of 3 to `MAX_HOLD_CORNERS` points on or near the sheet. */
export function isLandHold(v: unknown): v is LandHold {
  return (
    isObject(v) &&
    isText(v.id) &&
    Array.isArray(v.ring) &&
    v.ring.length >= 3 &&
    v.ring.length <= MAX_HOLD_CORNERS &&
    v.ring.every(isLandPoint)
  );
}

/** The first of each id, at most `MAX_HOLDS`, copied field by field. Anything else drops the entry, never the recipe. */
function parseHolds(raw: unknown): LandHold[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const holds: LandHold[] = [];
  for (const entry of raw.slice(0, MAX_HOLDS_READ)) {
    if (holds.length >= MAX_HOLDS) break;
    if (!isLandHold(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    holds.push({ id: entry.id, ring: entry.ring.map(([x, y]): Point => [x, y]) });
  }
  return holds;
}

function parseMood(raw: unknown): Mood {
  const m = isObject(raw) ? raw : {};
  return {
    light: isOneOf(m.light, LIGHTS) ? m.light : DEFAULT_MOOD.light,
    season: isOneOf(m.season, SEASONS) ? m.season : DEFAULT_MOOD.season,
    water: isOneOf(m.water, WATER_KINDS) ? m.water : DEFAULT_MOOD.water,
  };
}

function parseView(raw: unknown): View | undefined {
  if (!isObject(raw) || !isLandCoord(raw.cx) || !isLandCoord(raw.cy) || !isNumber(raw.width) || raw.width <= 0) return undefined;
  return { cx: raw.cx, cy: raw.cy, width: raw.width };
}

/** A `locations.map_recipe` value that is a land, or null when it is not one this app can draw again. */
export function parseLandMapRecipe(raw: unknown): LandMapRecipe | null {
  if (!isObject(raw) || raw.maker !== "land" || !isObject(raw.land)) return null;
  // A copy: the row may be a reactive proxy, which the drawing worker cannot be sent.
  const land = JSON.parse(JSON.stringify(raw.land)) as Fields;
  if (!isNumber(land.seed)) return null;
  const unit = (v: unknown, fallback: number) => (isNumber(v) ? clamp(v, 0, 1) : fallback);
  const climate = isObject(land.climate) ? land.climate : {};
  const keptView = parseView(raw.keptView);
  const printed = parsePrinted(raw.printed);
  const painted = parsePainted(raw.painted);
  return {
    maker: "land",
    ...(printed && { printed }),
    ...(keptView && { keptView }),
    ...(painted && { painted }),
    hand: isOneOf(raw.hand, PICKED_HANDS) ? raw.hand : DEFAULT_HAND,
    paint: isOneOf(raw.paint, PAINTS) ? raw.paint : "watercolour",
    mood: parseMood(raw.mood),
    culture: isOneOf(raw.culture, CULTURES) ? raw.culture : DEFAULT_CULTURE,
    zoning: isOneOf(raw.zoning, ZONINGS) ? raw.zoning : DEFAULT_ZONING,
    decline: isOneOf(raw.decline, DECLINES) ? raw.decline : DEFAULT_DECLINE,
    ...(isOneOf(raw.declineCause, DECLINE_CAUSES) && { declineCause: raw.declineCause }),
    land: {
      seed: clamp(Math.trunc(land.seed), 0, MAX_SEED),
      strokes: parseStrokes(land.strokes),
      pins: (Array.isArray(land.pins) ? land.pins : []).flatMap((pin) => parsePin(pin) ?? []).slice(0, MAX_PINS),
      landmass: unit(land.landmass, DEFAULT_LANDMASS),
      broken: unit(land.broken, DEFAULT_BROKEN),
      climate: {
        north: unit(climate.north, DEFAULT_LAND_CLIMATE.north),
        south: unit(climate.south, DEFAULT_LAND_CLIMATE.south),
      },
      growth: unit(land.growth, DEFAULT_GROWTH),
      settled: unit(land.settled, DEFAULT_SETTLED),
      rugged: unit(land.rugged, DEFAULT_RUGGED),
      wet: unit(land.wet, DEFAULT_WET),
      wooded: unit(land.wooded, DEFAULT_WOODED),
      realms: isNumber(land.realms) ? clamp(Math.round(land.realms), MIN_REALMS, MAX_REALMS) : DEFAULT_REALMS,
      contested: unit(land.contested, DEFAULT_CONTESTED),
      holds: parseHolds(land.holds),
      edits: parseEdits(land.edits),
    },
  };
}
