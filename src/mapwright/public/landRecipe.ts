/*
 * What a place keeps of a generated land (#1456, story 10): the land beside `TownMapRecipe`, read field by field so
 * a recipe from a file or an import cannot hang or exhaust the generator. A new field on `LandRecipe` must be read
 * here or a reopened map loses it.
 */
import { clamp } from "@/mapwright/lib/town/params";
import {
  CULTURES,
  DEFAULT_CULTURE,
  DEFAULT_MOOD,
  HANDS,
  LIGHTS,
  PAINTS,
  SEASONS,
  WATER_KINDS,
  type Culture,
  type Hand,
  type Mood,
  type Paint,
} from "@/mapwright/public/ink";
import {
  DEFAULT_BROKEN,
  DEFAULT_GROWTH,
  DEFAULT_LAND_CLIMATE,
  DEFAULT_LANDMASS,
  DEFAULT_ZONING,
  LAND_PIN_KINDS,
  LAND_SHEET,
  ZONINGS,
  type LandRecipe,
  type Zoning,
} from "@/mapwright/public/land";
import { isNumber, isText } from "@/mapwright/public/lockShape";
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
  hand: Hand;
  paint: Paint;
  mood: Mood;
  culture: Culture;
  /** How realms are drawn: a way to draw, never part of the model. */
  zoning: Zoning;
  land: LandRecipe;
  /** A snapshot: the view the kept picture was drawn with, as on a town. */
  keptView?: View;
}

const MAX_SEED = 4_294_967_295;
const MAX_PINS = 500;
/** Metres: a little beyond the sheet, so a stroke may run off its edge and a stray point cannot size a grid. */
const MAX_LAND_COORD = 1.25 * LAND_SHEET.x1;
/** Metres: a brush the width of a continent. */
const MAX_LAND_STROKE_RADIUS = 200_000;

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const isOneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => (list as readonly unknown[]).includes(v);
const isLandCoord = (v: unknown): v is number => isNumber(v) && Math.abs(v) <= MAX_LAND_COORD;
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
  return listOf(raw, isStroke, MAX_STROKES).filter((stroke) => {
    left -= stroke.paths.reduce((sum, path) => sum + path.length, 0);
    return left >= 0;
  });
}

function isPin(v: unknown): v is Pin<LandRecipe["pins"][number]["kind"]> {
  return isObject(v) && isText(v.id) && isOneOf(v.kind, LAND_PIN_KINDS) && isLandCoord(v.x) && isLandCoord(v.y);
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
  return {
    maker: "land",
    ...(keptView && { keptView }),
    hand: isOneOf(raw.hand, HANDS) ? raw.hand : "surveyor",
    paint: isOneOf(raw.paint, PAINTS) ? raw.paint : "watercolour",
    mood: parseMood(raw.mood),
    culture: isOneOf(raw.culture, CULTURES) ? raw.culture : DEFAULT_CULTURE,
    zoning: isOneOf(raw.zoning, ZONINGS) ? raw.zoning : DEFAULT_ZONING,
    land: {
      seed: clamp(Math.trunc(land.seed), 0, MAX_SEED),
      strokes: parseStrokes(land.strokes),
      pins: listOf(land.pins, isPin, MAX_PINS),
      landmass: unit(land.landmass, DEFAULT_LANDMASS),
      broken: unit(land.broken, DEFAULT_BROKEN),
      climate: {
        north: unit(climate.north, DEFAULT_LAND_CLIMATE.north),
        south: unit(climate.south, DEFAULT_LAND_CLIMATE.south),
      },
      growth: unit(land.growth, DEFAULT_GROWTH),
    },
  };
}
